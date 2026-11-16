import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile,readdir } from 'node:fs/promises';
import { unzipSync,strFromU8 } from 'fflate';
import { handleRequest } from '../server/api.mjs';
import { digest,randomToken } from '../server/security.mjs';

class D1Adapter{
  constructor(){this.sqlite=new DatabaseSync(':memory:');this.sqlite.exec('PRAGMA foreign_keys=ON');this.tail=Promise.resolve();}
  prepare(sql){const db=this;return {args:[],bind(...args){this.args=args;return this;},async first(){return db.sqlite.prepare(sql).get(...this.args)||null;},async all(){return {results:db.sqlite.prepare(sql).all(...this.args)};},async run(){const result=db.sqlite.prepare(sql).run(...this.args);return {meta:{changes:Number(result.changes)}};}};}
  async batch(statements){const job=this.tail.then(async()=>{this.sqlite.exec('BEGIN');try{const results=[];for(const statement of statements)results.push(await statement.run());this.sqlite.exec('COMMIT');return results;}catch(error){this.sqlite.exec('ROLLBACK');throw error;}});this.tail=job.catch(()=>{});return job;}
}
const image1='11111111-1111-4111-8111-111111111111.jpg',image2='22222222-2222-4222-8222-222222222222.png';
async function fixture(t){
  const db=new D1Adapter(),folder=new URL('../drizzle/',import.meta.url),objects=new Map(),gets=[];
  for(const file of (await readdir(folder)).filter(f=>f.endsWith('.sql')).sort())db.sqlite.exec(await readFile(new URL(file,folder),'utf8'));
  objects.set(`media/${image1}`,{bytes:new TextEncoder().encode('123456789'),etag:'version-one',contentType:'image/jpeg'});
  objects.set(`media/${image2}`,{bytes:new Uint8Array([1,2,3,4,5]),etag:'version-two',contentType:'image/png'});
  objects.set('media/33333333-3333-4333-8333-333333333333.jpg',{bytes:new Uint8Array([99]),etag:'orphan',contentType:'image/jpeg'});
  const env={DB:db,AUTH_SECRET:'export-secret-marker-do-not-export-this-value',TOSS_LIVE_SECRET_KEY:'payment-secret-marker-do-not-export',ADMIN_BOOTSTRAP_TOKEN:'bootstrap-secret-marker-do-not-export',BUCKET:{
    async head(path){const item=objects.get(path);return item?{size:item.reportedSize??item.bytes.byteLength,etag:item.etag,httpMetadata:{contentType:item.contentType}}:null;},
    async get(path){gets.push(path);const item=objects.get(path);if(!item)return null;return {size:item.bytes.byteLength,etag:item.etag,body:new ReadableStream({start(controller){for(let i=0;i<item.bytes.byteLength;i+=3)controller.enqueue(item.bytes.subarray(i,i+3));controller.close();}})};},
  }};
  const product={name:'숨김 상품',description:'따뜻한 소재',image:`/api/media/${image1}`,detailHtml:`<img src="/api/media/${image2}"><img src="/assets/fw26/mink/detail-01.jpg">`,detailImages:[`/api/media/${image1}`]};
  db.sqlite.prepare("INSERT INTO products(id,data,status,created_at,updated_at) VALUES ('export-product',?,'draft',1,2)").run(JSON.stringify(product));
  db.sqlite.prepare("INSERT INTO variants(id,product_id,name,price,stock,active,sort_order) VALUES ('export-variant','export-product','기본',19000,12,1,0)").run();
  db.sqlite.prepare("INSERT INTO settings(key,value,revision) VALUES ('content',?,7)").run(JSON.stringify({site:{logo:`/api/media/${image2}`,hero:{image:`/api/media/${image1}`},banner:'assets/brand-living.webp'},settings:{storeName:'루나앤슬립',theme:{accent:'#626957'},terms:'운영 정책'}}));
  db.sqlite.prepare("INSERT INTO settings(key,value,revision) VALUES ('private-secret',?,1)").run('private-setting-marker-do-not-export');
  async function user(id,role='customer',force=0){const token=randomToken();db.sqlite.prepare('INSERT INTO users(id,email,name,password_hash,role,created_at,terms_accepted_at,force_password_change) VALUES (?,?,?,?,?,1,1,?)').run(id,`${id}@example.test`,'회원 개인 이름','password-hash-marker-do-not-export',role,force);db.sqlite.prepare('INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES (?,?,?,1)').run(await digest(token),id,Date.now()+3600000);return `luna_session=${token}`;}
  const admin=await user('export-admin','admin'),customer=await user('export-customer'),temporary=await user('export-temporary','admin',1);
  t.after(()=>db.sqlite.close());
  const request=(cookie='')=>handleRequest(new Request('https://shop.test/api/admin/content-export',{headers:{cookie,'cf-connecting-ip':'192.0.2.3'}}),env);
  return {db,env,objects,gets,request,admin,customer,temporary};
}

test('콘텐츠 백업 ZIP을 실제 해제하면 상품·디자인·참조 업로드 원본과 한글 안내가 나온다',async t=>{
  const {db,gets,request,admin,objects}=await fixture(t),response=await request(admin);
  assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'application/zip');assert.match(response.headers.get('content-disposition'),/luna-content-backup-\d{8}T\d{6}Z\.zip/);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const bytes=new Uint8Array(await response.arrayBuffer()),files=unzipSync(bytes);
  assert.deepEqual(Object.keys(files).sort(),['content.json',`media/${image1}`,`media/${image2}`,'백업-안내.txt'].sort());
  const content=JSON.parse(strFromU8(files['content.json']));assert.equal(content.format,'luna-store-content');assert.equal(content.formatVersion,1);assert.equal(content.sourceOrigin,'https://shop.test');assert.equal(content.contentRevision,7);assert.equal(content.snapshot.atomic,false);
  assert.equal(content.products.length,1);assert.equal(content.products[0].status,'draft');assert.equal(content.products[0].variants[0].price,19000);assert.equal(content.products[0].variants[0].stock,12);assert.match(content.products[0].detailHtml,/detail-01.jpg/);
  assert.equal(content.settings.theme.accent,'#626957');assert.equal(content.site.logo,`/api/media/${image2}`);
  assert.deepEqual(content.sourceAssets,['assets/brand-living.webp','assets/fw26/mink/detail-01.jpg']);assert.equal(content.media.length,2);
  assert.deepEqual(files[`media/${image1}`],objects.get(`media/${image1}`).bytes);assert.deepEqual(files[`media/${image2}`],objects.get(`media/${image2}`).bytes);assert.equal(gets.length,2);
  assert.match(strFromU8(files['백업-안내.txt']),/tools\/migrate-content\.mjs/);assert.match(strFromU8(files['백업-안내.txt']),/전체 데이터베이스 백업은 아닙니다/);
  const allText=strFromU8(bytes);assert.doesNotMatch(allText,/secret-marker|password-hash-marker|private-setting-marker|회원 개인 이름|export-admin@example|export-customer@example|luna_session/);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM audit WHERE action='content.export'").get().count,1);
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),end=bytes.byteLength-22,centralOffset=view.getUint32(end+16,true);
  assert.equal(view.getUint32(end,true),0x06054b50);assert.equal(view.getUint16(end+10,true),4);
  let at=centralOffset,foundKnownCrc=false;
  for(let i=0;i<4;i++){assert.equal(view.getUint32(at,true),0x02014b50);assert.equal(view.getUint16(at+8,true)&0x808,0x808);const length=view.getUint16(at+28,true),name=strFromU8(bytes.subarray(at+46,at+46+length));if(name===`media/${image1}`){assert.equal(view.getUint32(at+16,true),0xcbf43926);foundKnownCrc=true;}at+=46+length;}
  assert.equal(foundKnownCrc,true);
});

test('백업은 관리자만 가능하고 초기 비밀번호 변경 제한과 요청 한도를 지킨다',async t=>{
  const {request,admin,customer,temporary}=await fixture(t);
  assert.equal((await request()).status,401);assert.equal((await request(customer)).status,403);assert.equal((await request(temporary)).status,403);
  for(let i=0;i<3;i++){const response=await request(admin);assert.equal(response.status,200);await response.body.cancel();}
  const limited=await request(admin);assert.equal(limited.status,429);assert.equal((await limited.json()).error.code,'RATE_LIMIT');
});

test('옵션 추가사진에만 사용된 파일도 콘텐츠 백업에 포함된다',async t=>{
  const {db,request,admin,objects}=await fixture(t);
  const path='media/33333333-3333-4333-8333-333333333333.jpg';
  const data=JSON.parse(db.sqlite.prepare("SELECT data FROM products WHERE id='export-product'").get().data);
  data.variantGalleries={'export-variant':[{src:`/api/${path}`,alt:'옵션 상세 컷'}]};
  db.sqlite.prepare("UPDATE products SET data=? WHERE id='export-product'").run(JSON.stringify(data));
  const files=unzipSync(new Uint8Array(await (await request(admin)).arrayBuffer()));
  const content=JSON.parse(strFromU8(files['content.json']));
  assert.deepEqual(files[path],objects.get(path).bytes);
  assert.deepEqual(content.products[0].variants[0].gallery,data.variantGalleries['export-variant']);
  assert.equal(Object.hasOwn(content.products[0],'variantGalleries'),false);
});

test('참조 이미지 누락·저장소 없음·용량 초과를 ZIP 응답 전에 확인한다',async t=>{
  const {objects,request,admin,env,gets}=await fixture(t);
  const stored=objects.get(`media/${image2}`);objects.delete(`media/${image2}`);
  const missing=await request(admin);assert.equal(missing.status,409);assert.equal((await missing.json()).error.code,'CONTENT_MEDIA_MISSING');assert.equal(gets.length,0);
  objects.set(`media/${image2}`,stored);const bucket=env.BUCKET;delete env.BUCKET;
  const unavailable=await request(admin);assert.equal(unavailable.status,503);assert.equal((await unavailable.json()).error.code,'CONTENT_MEDIA_UNAVAILABLE');env.BUCKET=bucket;
  objects.get(`media/${image1}`).reportedSize=25*1024*1024;
  const tooLarge=await request(admin);assert.equal(tooLarge.status,413);assert.equal((await tooLarge.json()).error.code,'CONTENT_EXPORT_TOO_LARGE');assert.equal(gets.length,0);
});

test('미디어가 백업 도중 바뀌면 완성된 ZIP으로 오인하지 않도록 스트림을 실패시킨다',async t=>{
  const {objects,request,admin}=await fixture(t),response=await request(admin);
  objects.get(`media/${image1}`).etag='different-version';
  await assert.rejects(response.arrayBuffer(),/CONTENT_MEDIA_CHANGED/);
});

test('원본 도메인이 포함된 정적 이미지도 백업의 원본 파일 목록에 기록한다',async t=>{
  const {db,request,admin}=await fixture(t),row=db.sqlite.prepare("SELECT data FROM products WHERE id='export-product'").get(),data=JSON.parse(row.data);
  data.detailHtml='<img src="https://shop.test/assets/fw26/mink/full-url.jpg"><img src="//shop.test/assets/fw26/mink/protocol-relative.jpg">';
  db.sqlite.prepare("UPDATE products SET data=? WHERE id='export-product'").run(JSON.stringify(data));
  const response=await request(admin),files=unzipSync(new Uint8Array(await response.arrayBuffer())),content=JSON.parse(strFromU8(files['content.json']));
  assert.ok(content.sourceAssets.includes('assets/fw26/mink/full-url.jpg'));assert.ok(content.sourceAssets.includes('assets/fw26/mink/protocol-relative.jpg'));
});
