import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile,readdir } from 'node:fs/promises';
import { handleRequest } from '../server/api.mjs';
import { getContent,getProducts,seedCatalog,saveProduct } from '../server/catalog.mjs';
import { contentExport } from '../server/content-export.mjs';
import { passwordHash,digest,randomToken } from '../server/security.mjs';
import { sanitizeDetailHtml } from '../server/detail-html.mjs';
import { migrateContent,migrateContentBackup,parseContentBackup } from '../tools/migrate-content.mjs';

class D1Adapter{
  constructor(){this.sqlite=new DatabaseSync(':memory:');this.sqlite.exec('PRAGMA foreign_keys=ON');this.tail=Promise.resolve();}
  prepare(sql){const db=this;return {args:[],bind(...args){this.args=args;return this;},async first(){return db.sqlite.prepare(sql).get(...this.args)||null;},async all(){return {results:db.sqlite.prepare(sql).all(...this.args)};},async run(){const result=db.sqlite.prepare(sql).run(...this.args);return {meta:{changes:Number(result.changes)}};}};}
  async batch(statements){const job=this.tail.then(async()=>{this.sqlite.exec('BEGIN');try{const results=[];for(const statement of statements)results.push(await statement.run());this.sqlite.exec('COMMIT');return results;}catch(error){this.sqlite.exec('ROLLBACK');throw error;}});this.tail=job.catch(()=>{});return job;}
}
const sourceOrigin='https://source-shop.test',targetOrigin='https://target-shop.test',password='migration-test-only-password!',secret='migration-fixture-secret-thirty-two-characters';
const file1='11111111-1111-4111-8111-111111111111.jpg',file2='22222222-2222-4222-8222-222222222222.png';
async function shop(t,name){
  const db=new D1Adapter(),folder=new URL('../drizzle/',import.meta.url),objects=new Map();for(const file of(await readdir(folder)).filter(f=>f.endsWith('.sql')).sort())db.sqlite.exec(await readFile(new URL(file,folder),'utf8'));
  t.after(()=>db.sqlite.close());
  const bucket={async head(key){const item=objects.get(key);return item?{size:item.bytes.length,etag:item.etag,httpMetadata:{contentType:item.type}}:null;},async get(key){const item=objects.get(key);return item?{size:item.bytes.length,etag:item.etag,httpMetadata:{contentType:item.type},body:new Blob([item.bytes]).stream()}:null;},async put(key,bytes,options){objects.set(key,{bytes:new Uint8Array(bytes),etag:crypto.randomUUID(),type:options.httpMetadata.contentType});}};
  const env={DB:db,BUCKET:bucket,AUTH_SECRET:secret};const hash=await passwordHash(password,secret);
  db.sqlite.prepare("INSERT INTO users(id,email,name,password_hash,role,created_at,terms_accepted_at) VALUES (?,?,?,?, 'admin',1,1)").run(name,`${name}@example.test`,'이전 관리자',hash);
  return {db,env,objects};
}
function putProduct(db,id,name,{image,optionImage,html='',price=25000,stock=7,status='active'}={}){
  const data={id,name,brand:'루나앤슬립',storeBrand:'루나앤슬립',category:'blanket',categories:['blanket'],description:'관리자에서 수정한 설명',image,gallery:[{src:image,alt:'대표사진'}],detailImages:[{src:optionImage,alt:'상세사진'}],detailHtml:sanitizeDetailHtml(html).html,collection:'26FW',badge:'추천',materialTags:['microfiber'],seasons:['winter'],channels:['online'],bestRank:null};
  db.sqlite.prepare('INSERT INTO products(id,data,status,created_at,updated_at) VALUES (?,?,?,1,2)').run(id,JSON.stringify(data),status);
  db.sqlite.prepare('INSERT INTO variants(id,product_id,name,image,price,stock,active,sort_order) VALUES (?,?,?,?,?,?,1,0)').run(`${id}-option`,id,'크림',optionImage,price,stock);
}
async function fixture(t){
  const source=await shop(t,'source-admin'),target=await shop(t,'target-admin'),calls=[],flags={};
  source.objects.set(`media/${file1}`,{bytes:new Uint8Array([255,216,255,224,0,16,74,70,73,70,0,1]),etag:'source-jpeg',type:'image/jpeg'});
  source.objects.set(`media/${file2}`,{bytes:new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0]),etag:'source-png',type:'image/png'});
  putProduct(source.db,'migration-one','수정된 담요',{image:`/api/media/${file1}`,optionImage:`/api/media/${file2}`,html:`<p>관리자 상세 설명</p><img src="/api/media/${file2}">`});
  putProduct(source.db,'migration-two','새로 등록한 담요',{image:`/api/media/${file1}`,optionImage:`/api/media/${file2}`,price:39000,stock:4,status:'draft'});
  putProduct(target.db,'migration-one','기존 상품명',{image:'assets/brand-living.webp',optionImage:'assets/brand-living.webp',price:10000,stock:1});
  const content=await getContent(source.db);content.site.hero.slides[0].image=`/api/media/${file1}`;content.settings.theme.accent='#123456';content.settings.terms='관리자가 수정한 이용약관';content.settings.hiddenSections=['series'];
  source.db.sqlite.prepare("INSERT INTO settings(key,value,revision) VALUES ('content',?,5)").run(JSON.stringify({site:content.site,settings:content.settings}));
  const fetchImpl=async(url,options={})=>{
    const parsed=new URL(url),targetRequest=parsed.origin===targetOrigin,current=targetRequest?target:source;assert.ok([sourceOrigin,targetOrigin].includes(parsed.origin));assert.equal(options.redirect,'error');calls.push({target:targetRequest,path:parsed.pathname,method:options.method||'GET'});
    if(parsed.pathname.startsWith('/assets/'))return new Response(flags.assetMismatch&&targetRequest?'different-image':'same-git-asset',{headers:{'content-type':'image/webp'}});
    if(targetRequest&&parsed.pathname==='/api/admin/dashboard'&&flags.targetOrders)return Response.json({orderCount:1});
    if(targetRequest&&parsed.pathname==='/api/admin/products'&&options.method==='POST'&&flags.failCreateOnce){flags.failCreateOnce=false;return Response.json({error:{code:'SERVER_ERROR',message:'fixture failure'}},{status:500});}
    if(targetRequest&&parsed.pathname==='/api/admin/media'&&flags.throttleOnce){flags.throttleOnce=false;return Response.json({error:{code:'RATE_LIMIT',message:'fixture throttle'}},{status:429,headers:{'Retry-After':'1'}});}
    if(targetRequest&&parsed.pathname.startsWith('/api/media/')&&flags.corruptUploadedImage)return new Response(new Uint8Array(12),{headers:{'Content-Type':parsed.pathname.endsWith('.png')?'image/png':'image/jpeg'}});
    const headers=new Headers(options.headers);headers.set('cf-connecting-ip',targetRequest?'192.0.2.2':'192.0.2.1');
    const response=await handleRequest(new Request(url,{...options,headers}),current.env);
    if(targetRequest&&options.method==='PUT'&&parsed.pathname.startsWith('/api/admin/products/')&&flags.oldVariantResponse){const data=await response.json();if(data.product)for(const variant of data.product.variants)delete variant.image;return Response.json(data,{status:response.status});}
    if(targetRequest&&options.method==='PUT'&&parsed.pathname.startsWith('/api/admin/products/')&&flags.lostVariantGallery){const data=await response.json();if(data.product)for(const variant of data.product.variants)delete variant.gallery;return Response.json(data,{status:response.status});}
    if(targetRequest&&options.method==='PUT'&&parsed.pathname.startsWith('/api/admin/products/')&&flags.lostPhotoMetadata){const data=await response.json();if(data.product)data.product.gallery=data.product.gallery.map(image=>({src:image.src,alt:''}));return Response.json(data,{status:response.status});}
    return response;
  };
  const options={sourceOrigin,targetOrigin,sourceEmail:'source-admin@example.test',targetEmail:'target-admin@example.test',sourcePassword:password,targetPassword:password,fetchImpl,wait:async()=>{}};
  return {source,target,calls,flags,options};
}
async function snapshotOptions({source,target,options}){
  const response=await contentExport(new Request(sourceOrigin+'/api/admin/content-export'),source.env),sourceBackupBytes=new Uint8Array(await response.arrayBuffer()),token=randomToken();
  target.db.sqlite.prepare('INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES (?,?,?,?)').run(await digest(token),'target-admin',Date.now()+900000,Date.now());
  return {sourceOrigin,targetOrigin,sourceBackupBytes,targetCookie:`luna_session=${token}`,fetchImpl:options.fetchImpl,wait:options.wait};
}

test('자동 이전의 기본 점검 모드는 기존 관리자 콘텐츠를 쓰지 않는다',async t=>{
  const {target,calls,options}=await fixture(t),before=await getProducts(target.db,true),result=await migrateContent(options);
  assert.equal(result.apply,false);assert.equal(result.completed,false);assert.equal(result.products,2);assert.equal(result.uploads,2);assert.equal(result.create,1);assert.equal(result.update,1);assert.ok(result.assetsVerified>0);
  assert.deepEqual(await getProducts(target.db,true),before);assert.equal(target.objects.size,0);
  assert.equal(calls.filter(call=>call.target&&call.path.startsWith('/api/admin/')&&call.method!=='GET').length,0);
  assert.equal(target.db.sqlite.prepare('SELECT COUNT(*) count FROM sessions').get().count,0);
});

test('실제 관리자 API 왕복으로 HTML·배너·상품·가격·옵션 사진을 대상에 자동 반영한다',async t=>{
  const {source,target,options,flags}=await fixture(t);flags.throttleOnce=true;
  const result=await migrateContent({...options,apply:true});assert.equal(result.completed,true);assert.equal(target.objects.size,2);
  const products=await getProducts(target.db,true),first=products.find(product=>product.id==='migration-one'),second=products.find(product=>product.id==='migration-two');
  assert.equal(first.name,'수정된 담요');assert.equal(first.variants[0].id,'migration-one-option');assert.equal(first.variants[0].price,25000);assert.equal(first.variants[0].stock,7);assert.equal(second.status,'draft');assert.equal(second.variants[0].price,39000);
  assert.notEqual(first.image,`/api/media/${file1}`);assert.notEqual(first.variants[0].image,`/api/media/${file2}`);assert.ok(target.objects.has(first.image.slice(5)));assert.ok(target.objects.has(first.variants[0].image.slice(5)));
  assert.ok(first.detailHtml.includes(first.variants[0].image));assert.ok(first.detailImages[0].src===first.variants[0].image);
  const content=await getContent(target.db);assert.equal(content.site.hero.slides[0].image,first.image);assert.equal(content.settings.theme.accent,'#123456');assert.equal(content.settings.terms,'관리자가 수정한 이용약관');assert.deepEqual(content.settings.hiddenSections,['series']);
  assert.deepEqual(target.objects.get(first.image.slice(5)).bytes,source.objects.get(`media/${file1}`).bytes);
  assert.equal(source.db.sqlite.prepare('SELECT COUNT(*) count FROM sessions').get().count,0);assert.equal(target.db.sqlite.prepare('SELECT COUNT(*) count FROM sessions').get().count,0);
});

test('중간 실패 뒤 다시 실행해도 상품·옵션 코드가 중복되지 않고 이전을 완료한다',async t=>{
  const {target,options,flags}=await fixture(t);flags.failCreateOnce=true;
  await assert.rejects(migrateContent({...options,apply:true}),error=>error.code==='SERVER_ERROR');
  assert.equal((await getProducts(target.db,true))[0].name,'수정된 담요');
  const result=await migrateContent({...options,apply:true});assert.equal(result.completed,true);
  assert.equal(target.db.sqlite.prepare('SELECT COUNT(*) count FROM products').get().count,2);assert.equal(target.db.sqlite.prepare('SELECT COUNT(*) count FROM variants').get().count,2);assert.equal(target.objects.size,4);
});

test('옵션 추가사진은 ZIP 이전 후 순서·설명·원본 바이트를 유지한다',async t=>{
  const data=await fixture(t),product=(await getProducts(data.source.db,true))[0];
  product.variants[0].gallery=[{src:`/api/media/${file2}`,alt:'옵션 상세 컷'},{src:`/api/media/${file1}`,alt:'옵션 전체 샷',width:600,height:500}];
  await saveProduct(data.source.db,{id:'source-admin'},product,product.id,false);
  const snapshot=await snapshotOptions(data);
  const result=await migrateContentBackup({...snapshot,apply:true});
  assert.equal(result.completed,true);
  const saved=(await getProducts(data.target.db,true)).find(p=>p.id===product.id);
  assert.deepEqual(saved.variants[0].gallery,[{src:saved.variants[0].image,alt:'옵션 상세 컷'},{src:saved.image,alt:'옵션 전체 샷',width:600,height:500}]);
  assert.deepEqual(data.target.objects.get(saved.variants[0].gallery[0].src.slice(5)).bytes,data.source.objects.get(`media/${file2}`).bytes);
});

test('이전 대상이 옵션 추가사진을 누락하면 성공으로 처리하지 않는다',async t=>{
  const data=await fixture(t),product=(await getProducts(data.source.db,true))[0];
  product.variants[0].gallery=[{src:`/api/media/${file2}`,alt:'이전해야 할 사진'}];
  await saveProduct(data.source.db,{id:'source-admin'},product,product.id,false);
  data.flags.lostVariantGallery=true;
  await assert.rejects(migrateContent({...data.options,apply:true}),error=>error.code==='TARGET_VALIDATION_FAILED');
});

test('같은 사이트·주문 있는 대상·다른 Git 이미지·비관리자 계정은 적용 전에 거부한다',async t=>{
  const {source,target,options,flags,calls}=await fixture(t);
  await assert.rejects(migrateContent({...options,targetOrigin:sourceOrigin,apply:true}),error=>error.code==='SAME_ORIGIN');assert.equal(calls.length,0);
  flags.targetOrders=true;await assert.rejects(migrateContent({...options,apply:true}),error=>error.code==='TARGET_HAS_ORDERS');flags.targetOrders=false;
  flags.assetMismatch=true;await assert.rejects(migrateContent({...options,apply:true}),error=>error.code==='ASSET_MISMATCH');flags.assetMismatch=false;
  source.db.sqlite.prepare("UPDATE users SET role='customer' WHERE id='source-admin'").run();await assert.rejects(migrateContent({...options,apply:true}),error=>error.code==='ADMIN_REQUIRED');
  assert.equal(target.objects.size,0);assert.equal((await getProducts(target.db,true))[0].name,'기존 상품명');
});

test('ZIP 경로·크기·무결성·원본 주소가 다르면 가져오지 않는다',async t=>{
  const {source}=await fixture(t),response=await contentExport(new Request(sourceOrigin+'/api/admin/content-export'),source.env),bytes=new Uint8Array(await response.arrayBuffer());
  assert.equal(parseContentBackup(bytes,sourceOrigin).content.products.length,2);
  assert.throws(()=>parseContentBackup(bytes,targetOrigin),error=>error.code==='INVALID_BACKUP_SCHEMA');
  const corrupted=bytes.slice();corrupted[100]^=1;assert.throws(()=>parseContentBackup(corrupted,sourceOrigin),error=>error.code==='INVALID_BACKUP');
  const traversal=bytes.slice(),from=new TextEncoder().encode('content.json'),to=new TextEncoder().encode('../evil.json');
  for(let at=0;at<traversal.length-from.length;at++)if(from.every((byte,index)=>traversal[at+index]===byte))traversal.set(to,at);
  assert.throws(()=>parseContentBackup(traversal,sourceOrigin),error=>error.code==='UNSAFE_BACKUP_PATH');
  const oversized=bytes.slice(),view=new DataView(oversized.buffer),central=view.getUint32(oversized.length-22+16,true);view.setUint32(central+20,5*1024*1024,true);view.setUint32(central+24,5*1024*1024,true);
  assert.throws(()=>parseContentBackup(oversized,sourceOrigin),error=>error.code==='BACKUP_TOO_LARGE');
});

test('구버전 대상 API가 옵션 대표사진을 누락하면 성공으로 보고하지 않는다',async t=>{
  const {options,flags}=await fixture(t);flags.oldVariantResponse=true;
  await assert.rejects(migrateContent({...options,apply:true}),error=>error.code==='TARGET_VALIDATION_FAILED');
});

test('원본 도메인이 붙은 상세·대표·배너 이미지 주소를 새 서버 내부 주소로 바꾼다',async t=>{
  const {source,target,options}=await fixture(t);
  const row=source.db.sqlite.prepare("SELECT data FROM products WHERE id='migration-one'").get(),data=JSON.parse(row.data);
  data.image=sourceOrigin+data.image;data.gallery[0]={...data.gallery[0],src:sourceOrigin+data.gallery[0].src,width:600,height:500};
  data.detailHtml=data.detailHtml.replace('src="/api/media/',`src="${sourceOrigin}/api/media/`);
  data.detailImages.push({src:`${sourceOrigin}/assets/new-transfer-only.webp`,alt:'원본 사진',width:800,height:1200});
  source.db.sqlite.prepare("UPDATE products SET data=? WHERE id='migration-one'").run(JSON.stringify(data));
  const content=await getContent(source.db);content.site.hero.slides[0].image=sourceOrigin+content.site.hero.slides[0].image;
  source.db.sqlite.prepare("UPDATE settings SET value=? WHERE key='content'").run(JSON.stringify({site:content.site,settings:content.settings}));
  const result=await migrateContent({...options,apply:true});assert.equal(result.completed,true);
  const saved=(await getProducts(target.db,true)).find(product=>product.id==='migration-one');
  assert.doesNotMatch(JSON.stringify(saved),/source-shop\.test/);assert.equal(saved.gallery[0].width,600);assert.equal(saved.gallery[0].height,500);assert.equal(saved.gallery[0].alt,'대표사진');
  assert.deepEqual(saved.detailImages[1],{src:'/assets/new-transfer-only.webp',alt:'원본 사진',width:800,height:1200});
  assert.equal((await getContent(target.db)).site.hero.slides[0].image,saved.image);
});

test('업로드 후 다시 읽은 사진이 원본과 다르면 상품 링크를 바꾸기 전에 중단한다',async t=>{
  const {target,options,flags}=await fixture(t);flags.corruptUploadedImage=true;
  await assert.rejects(migrateContent({...options,apply:true}),error=>error.code==='MEDIA_VERIFICATION_FAILED');
  assert.equal((await getProducts(target.db,true))[0].name,'기존 상품명');assert.equal(target.objects.size,1);
});

test('사진 설명이나 크기가 대상에서 유실되면 이전 성공으로 보고하지 않는다',async t=>{
  const {options,flags}=await fixture(t);flags.lostPhotoMetadata=true;
  await assert.rejects(migrateContent({...options,apply:true}),error=>error.code==='TARGET_VALIDATION_FAILED');
});

test('원본 상품이 점검 중 바뀌면 대상에 쓰기 전에 중단한다',async t=>{
  const {source,target,options}=await fixture(t);let changed=false;
  await assert.rejects(migrateContent({...options,apply:true,onProgress(step){if(step.phase==='assets'&&!changed){changed=true;source.db.sqlite.prepare("UPDATE products SET updated_at=updated_at+1 WHERE id='migration-one'").run();}}}),error=>error.code==='SOURCE_CHANGED');
  assert.equal(target.objects.size,0);assert.equal((await getProducts(target.db,true))[0].name,'기존 상품명');
});

test('이전 도중 원본 배너가 바뀌면 부분 반영을 완료로 보고하지 않는다',async t=>{
  const {source,options}=await fixture(t);let changed=false;
  await assert.rejects(migrateContent({...options,apply:true,onProgress(step){if(step.phase==='products'&&!changed){changed=true;source.db.sqlite.prepare("UPDATE settings SET revision=revision+1 WHERE key='content'").run();}}}),error=>error.code==='SOURCE_CHANGED');
});

test('대상에만 있는 옵션을 덮어쓰거나 무시하지 않고 적용 전에 확인한다',async t=>{
  const {target,options}=await fixture(t);
  target.db.sqlite.prepare("INSERT INTO variants(id,product_id,name,price,stock,active,sort_order) VALUES ('target-extra','migration-one','대상 전용 옵션',1000,1,1,1)").run();
  await assert.rejects(migrateContent({...options,apply:true}),error=>error.code==='TARGET_VARIANT_CONFLICT');
  assert.equal(target.objects.size,0);assert.equal((await getProducts(target.db,true))[0].name,'기존 상품명');
});

test('저장 ZIP 점검은 비밀번호 없이 대상 세션을 검증하고 상품·설정·사진을 바꾸지 않는다',async t=>{
  const data=await fixture(t),options=await snapshotOptions(data),before=await getProducts(data.target.db,true),contentBefore=await getContent(data.target.db);
  const originalFetch=options.fetchImpl;
  options.fetchImpl=async(url,init)=>{
    if(new URL(url).origin===sourceOrigin){assert.ok(new URL(url).pathname.startsWith('/assets/'));assert.equal(new Headers(init.headers).has('cookie'),false);}
    return originalFetch(url,init);
  };
  const result=await migrateContentBackup(options);
  assert.equal(result.apply,false);assert.equal(result.completed,false);assert.equal(result.sourceMode,'saved-backup');assert.equal(result.sourceFreshnessVerified,false);
  assert.equal(result.sourceBackupSha256,Buffer.from(await crypto.subtle.digest('SHA-256',options.sourceBackupBytes)).toString('hex'));
  assert.match(result.sourceVerificationNotice,/별도로 비교/);assert.equal(result.products,2);assert.equal(result.uploads,2);
  assert.deepEqual(await getProducts(data.target.db,true),before);assert.deepEqual(await getContent(data.target.db),contentBefore);assert.equal(data.target.objects.size,0);
  assert.equal(data.calls.filter(call=>call.path==='/api/auth/login').length,0);
  assert.equal(data.calls.filter(call=>call.target&&call.path.startsWith('/api/admin/')&&call.method!=='GET').length,0);
  assert.equal(data.target.db.sqlite.prepare('SELECT COUNT(*) count FROM sessions').get().count,0);
});

test('저장 ZIP 적용은 당시 상품·HTML·사진·옵션·배너를 보존하고 실시간 원본 검증으로 표시하지 않는다',async t=>{
  const data=await fixture(t),options=await snapshotOptions(data),snapshot=parseContentBackup(options.sourceBackupBytes,sourceOrigin).content;
  const changed=JSON.parse(data.source.db.sqlite.prepare("SELECT data FROM products WHERE id='migration-one'").get().data);changed.name='백업 후 원본에서 수정된 이름';
  data.source.db.sqlite.prepare("UPDATE products SET data=?,updated_at=updated_at+1 WHERE id='migration-one'").run(JSON.stringify(changed));
  const result=await migrateContentBackup({...options,apply:true});
  assert.equal(result.completed,true);assert.equal(result.sourceFreshnessVerified,false);assert.equal(result.sourceExportedAt,snapshot.exportedAt);
  const products=await getProducts(data.target.db,true),product=products.find(item=>item.id==='migration-one');
  assert.equal(product.name,'수정된 담요');assert.equal(product.variants[0].price,25000);assert.equal(product.variants[0].stock,7);
  assert.equal(products.find(item=>item.id==='migration-two').status,'draft');
  assert.ok(product.detailHtml.includes(product.variants[0].image));assert.equal(product.detailImages[0].src,product.variants[0].image);
  assert.deepEqual(data.target.objects.get(product.image.slice(5)).bytes,data.source.objects.get(`media/${file1}`).bytes);
  assert.equal((await getContent(data.target.db)).site.hero.slides[0].image,product.image);
  assert.equal((await getContent(data.target.db)).settings.theme.accent,'#123456');
  assert.equal(data.target.db.sqlite.prepare('SELECT COUNT(*) count FROM sessions').get().count,0);
  assert.equal(data.calls.filter(call=>!call.target&&!call.path.startsWith('/assets/')).length,0);
});

test('손상되거나 잘못된 ZIP은 대상 인증·쓰기 전에 거부하고 전달받은 이전 세션을 종료한다',async t=>{
  const data=await fixture(t),options=await snapshotOptions(data),before=await getProducts(data.target.db,true);
  options.sourceBackupBytes[100]^=1;
  await assert.rejects(migrateContentBackup({...options,apply:true}),error=>error.code==='INVALID_BACKUP');
  assert.deepEqual(data.calls,[{target:true,path:'/api/auth/logout',method:'POST'}]);
  assert.deepEqual(await getProducts(data.target.db,true),before);assert.equal(data.target.objects.size,0);
  assert.equal(data.target.db.sqlite.prepare('SELECT COUNT(*) count FROM sessions').get().count,0);
});

test('저장 ZIP 모드도 관리자·비밀번호 변경·주문·정적 파일·옵션 충돌 검사를 유지한다',async t=>{
  for(const scenario of ['customer','password','orders','assets','variants'])await t.test(scenario,async t=>{
    const data=await fixture(t),options=await snapshotOptions(data);
    if(scenario==='customer')data.target.db.sqlite.prepare("UPDATE users SET role='customer' WHERE id='target-admin'").run();
    if(scenario==='password')data.target.db.sqlite.prepare("UPDATE users SET force_password_change=1 WHERE id='target-admin'").run();
    if(scenario==='orders')data.flags.targetOrders=true;
    if(scenario==='assets')data.flags.assetMismatch=true;
    if(scenario==='variants')data.target.db.sqlite.prepare("INSERT INTO variants(id,product_id,name,price,stock,active,sort_order) VALUES ('target-extra','migration-one','대상 전용 옵션',1000,1,1,1)").run();
    const expected={customer:'ADMIN_REQUIRED',password:'PASSWORD_CHANGE_REQUIRED',orders:'TARGET_HAS_ORDERS',assets:'ASSET_MISMATCH',variants:'TARGET_VARIANT_CONFLICT'}[scenario];
    await assert.rejects(migrateContentBackup({...options,apply:true}),error=>error.code===expected);
    assert.equal(data.target.objects.size,0);assert.equal((await getProducts(data.target.db,true))[0].name,'기존 상품명');
    assert.equal(data.target.db.sqlite.prepare('SELECT COUNT(*) count FROM sessions').get().count,0);
  });
});

test('저장 ZIP의 이미지 원본 검증 실패도 상품 저장 전에 중단하고 세션을 종료한다',async t=>{
  const data=await fixture(t),options=await snapshotOptions(data);data.flags.corruptUploadedImage=true;
  await assert.rejects(migrateContentBackup({...options,apply:true}),error=>error.code==='MEDIA_VERIFICATION_FAILED');
  assert.equal((await getProducts(data.target.db,true))[0].name,'기존 상품명');
  assert.equal(data.target.db.sqlite.prepare('SELECT COUNT(*) count FROM sessions').get().count,0);
});

test('저장 ZIP 모드는 임시 세션 로그아웃 실패를 숨기지 않는다',async t=>{
  const data=await fixture(t),options=await snapshotOptions(data),originalFetch=options.fetchImpl;
  options.fetchImpl=(url,init)=>new URL(url).pathname==='/api/auth/logout'?Promise.resolve(Response.json({error:{code:'SERVER_ERROR'}},{status:503})):originalFetch(url,init);
  await assert.rejects(migrateContentBackup(options),error=>error.code==='SESSION_CLEANUP_FAILED');
  assert.equal(data.target.db.sqlite.prepare('SELECT COUNT(*) count FROM sessions').get().count,1);
  assert.equal(data.target.objects.size,0);assert.equal((await getProducts(data.target.db,true))[0].name,'기존 상품명');
});

test('기본 카탈로그 전체를 관리자 저장 규칙으로 다시 저장해도 사계절 분류를 보존한다',async t=>{
  const {db}=await shop(t,'catalog-admin');await seedCatalog(db);
  const products=await getProducts(db,true);assert.ok(products.length>0);
  assert.ok(products.some(product=>product.seasons.includes('all')));
  for(const product of products){
    const result=await saveProduct(db,{id:'catalog-admin'},structuredClone(product),product.id,false);
    assert.deepEqual(result.seasons,product.seasons,product.id);
  }
});

test('저장 ZIP 이전은 사계절 원본 값을 다른 계절이나 빈 배열로 바꾸지 않는다',async t=>{
  const data=await fixture(t),row=data.source.db.sqlite.prepare("SELECT data FROM products WHERE id='migration-one'").get(),product=JSON.parse(row.data);
  product.seasons=['all'];data.source.db.sqlite.prepare("UPDATE products SET data=? WHERE id='migration-one'").run(JSON.stringify(product));
  const options=await snapshotOptions(data),result=await migrateContentBackup({...options,apply:true});
  assert.equal(result.completed,true);
  assert.deepEqual((await getProducts(data.target.db,true)).find(item=>item.id==='migration-one').seasons,['all']);
});

test('원본 브랜드 null·문자열은 이전과 미입력 수정에서 보존하고 새 상품 기본 브랜드만 설정한다',async t=>{
  const data=await fixture(t);
  for(const [id,brand] of [['migration-one',null],['migration-two','애끌리아']]){
    const product=JSON.parse(data.source.db.sqlite.prepare('SELECT data FROM products WHERE id=?').get(id).data);product.brand=brand;
    data.source.db.sqlite.prepare('UPDATE products SET data=? WHERE id=?').run(JSON.stringify(product),id);
  }
  const result=await migrateContentBackup({...await snapshotOptions(data),apply:true});assert.equal(result.completed,true);
  const products=await getProducts(data.target.db,true),user={id:'target-admin'};
  for(const product of products){
    const expected=product.id==='migration-one'?null:'애끌리아';
    assert.equal(product.brand,expected);assert.equal(product.storeBrand,'루나앤슬립');
    const input=structuredClone(product);delete input.brand;
    const saved=await saveProduct(data.target.db,user,input,product.id,false);assert.equal(saved.brand,expected);
    await assert.rejects(saveProduct(data.target.db,user,{...saved,brand:{}},product.id,false),error=>error.code==='INVALID_INPUT');
  }
  const first=(await getProducts(data.target.db,true))[0],created={...first,id:'brand-default',variants:[{...first.variants[0],id:'brand-default-option'}]};delete created.brand;delete created.updatedAt;
  assert.equal((await saveProduct(data.target.db,user,created,null,true)).brand,'루나앤슬립');
});

test('대상 API가 원본 브랜드를 덮어쓰면 이전 성공으로 보고하지 않는다',async t=>{
  const data=await fixture(t),product=JSON.parse(data.source.db.sqlite.prepare("SELECT data FROM products WHERE id='migration-one'").get().data);product.brand=null;
  data.source.db.sqlite.prepare("UPDATE products SET data=? WHERE id='migration-one'").run(JSON.stringify(product));
  const options=await snapshotOptions(data),originalFetch=options.fetchImpl;
  options.fetchImpl=async(url,init)=>{
    const response=await originalFetch(url,init);
    if(new URL(url).origin===targetOrigin&&new URL(url).pathname.startsWith('/api/admin/products/')&&init.method==='PUT'){
      const value=await response.json();if(value.product)value.product.brand='루나앤슬립';return Response.json(value,{status:response.status});
    }
    return response;
  };
  await assert.rejects(migrateContentBackup({...options,apply:true}),error=>error.code==='TARGET_VALIDATION_FAILED');
});
