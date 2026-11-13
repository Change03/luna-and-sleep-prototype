import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile, readdir } from 'node:fs/promises';
import { handleRequest } from '../server/api.mjs';
import { sanitizeDetailHtml } from '../server/detail-html.mjs';

class D1Adapter {
  constructor(){this.sqlite=new DatabaseSync(':memory:');this.sqlite.exec('PRAGMA foreign_keys=ON');this.tail=Promise.resolve();}
  prepare(sql){const db=this;return {args:[],bind(...args){this.args=args;return this;},async first(){return db.sqlite.prepare(sql).get(...this.args)||null;},async all(){return {results:db.sqlite.prepare(sql).all(...this.args)};},async run(){const result=db.sqlite.prepare(sql).run(...this.args);return {meta:{changes:Number(result.changes)}};}};}
  async batch(statements){const job=this.tail.then(async()=>{this.sqlite.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());this.sqlite.exec('COMMIT');return results;}catch(error){this.sqlite.exec('ROLLBACK');throw error;}});this.tail=job.catch(()=>{});return job;}
}
async function fixture(){
  const db=new D1Adapter(),folder=new URL('../drizzle/',import.meta.url);
  for(const file of (await readdir(folder)).filter(f=>f.endsWith('.sql')).sort())db.sqlite.exec(await readFile(new URL(file,folder),'utf8'));
  const env={DB:db,AUTH_SECRET:'test-detail-auth-secret-at-least-32-characters',ADMIN_BOOTSTRAP_TOKEN:'test-detail-bootstrap-at-least-32-characters'};
  const request=async(path,method='GET',value=null,cookie='')=>{
    const headers={origin:'https://shop.test','x-luna-request':'1','cf-connecting-ip':'127.0.0.7'};
    if(value!==null)headers['content-type']='application/json';if(cookie)headers.cookie=cookie;
    const response=await handleRequest(new Request(`https://shop.test${path}`,{method,headers,body:value===null?undefined:JSON.stringify(value)}),env);
    return {status:response.status,headers:response.headers,cookie:response.headers.get('set-cookie')?.split(';')[0],data:response.headers.get('content-type')?.includes('application/json')?await response.json():await response.text()};
  };
  return {db,request};
}

test('상세 HTML은 HTML5 파서로 정화하고 외부 실행·외부 이미지 요청을 제거한다',()=>{
  const original='<style>body{background:url(https://evil.test)}</style><script>alert(1)</script><svg><foreignObject><iframe src="https://evil.test"></iframe></foreignObject></svg><form action="https://evil.test"><input name="secret"></form><p style="color:#333530;background-image:url(https://evil.test);position:fixed" onclick="alert(1)">따뜻한 <strong>담요</strong></p><img src="./images/사진.jpg" onerror="alert(1)" srcset="https://evil.test/x 2x" width="800" height="1200"><img src="https://evil.test/tracker.png"><a href="javascript:alert(1)">문구</a>';
  const clean=sanitizeDetailHtml(original,{'images/사진.jpg':'/api/media/12345678-1234-1234-1234-123456789abc.jpg'});
  assert.match(clean.html,/<strong>담요<\/strong>/);
  assert.match(clean.html,/src="\/api\/media\//);
  assert.match(clean.html,/width="800" height="1200"/);
  assert.match(clean.html,/color:#333530/);
  assert.doesNotMatch(clean.html,/<(?:script|style|iframe|svg|form|input|a)[ >]|onerror|onclick|srcset|javascript:|evil\.test|position:fixed|background-image/i);
  assert.deepEqual(clean.missingImages,['https://evil.test/tracker.png']);
  assert.ok(clean.warnings.length);
  assert.equal(sanitizeDetailHtml(clean.html).html,clean.html);
  const encoded=sanitizeDetailHtml('<img src="jav&#97;script:alert(1)"><img src="data:image/svg+xml,evil"><img src="/assets/fw26/mink/detail-01.jpg"><p>&lt;script&gt; &amp; 좋은 소재</p>');
  assert.equal(encoded.missingImages.length,2);
  assert.match(encoded.html,/src="\/assets\/fw26\/mink\/detail-01.jpg"/);
  assert.match(encoded.html,/&lt;script&gt; &amp;/);
  assert.throws(()=>sanitizeDetailHtml('<img src="a.jpg">',{'a.jpg':'https://evil.test/a.jpg'}),error=>error.code==='INVALID_DETAIL_ASSETS');
  assert.throws(()=>sanitizeDetailHtml('x'.repeat(500001)),error=>error.code==='INVALID_DETAIL_HTML');
  assert.throws(()=>sanitizeDetailHtml('<div>'.repeat(100)+'x'+'</div>'.repeat(100)),error=>error.code==='DETAIL_HTML_COMPLEX');
});

test('제공된 26FW HTML은 보관된 동일 원본으로 연결하고 알려지지 않은 외부 이미지는 차단한다',async()=>{
  const manifest=JSON.parse(await readFile(new URL('../assets/fw26/detail-manifest.json',import.meta.url),'utf8'));
  for(const product of manifest.products) {
    const raw=await readFile(new URL(`../${product.archivedHtml}`,import.meta.url),'utf8');
    const result=sanitizeDetailHtml(raw);
    assert.deepEqual(result.missingImages,[]);
    assert.equal((result.html.match(/<img /g)||[]).length,product.images.length);
    for(const image of product.images)assert.ok(result.html.includes(`src="/${image.localPath}"`));
    assert.doesNotMatch(result.html,/https?:|cafe24/);
    assert.ok(result.warnings.some(value=>value.includes('연락처·계좌')));
    assert.equal(sanitizeDetailHtml(result.html).html,result.html);
  }
  const unknown=sanitizeDetailHtml('<img src="http://livingroom0414.cafe24.com/product/unknown.jpg"><img src="https://example.test/detail.jpg">');
  assert.equal(unknown.missingImages.length,2);assert.equal(unknown.html,'');
  const known=manifest.products[0].images[1];
  const secure=sanitizeDetailHtml(`<img src="${known.downloadUrl}">`);
  assert.deepEqual(secure.missingImages,[]);assert.ok(secure.html.includes(known.localPath));
});

test('전달받은 실제 HTML 파일이 미리보기·상품 저장·공개 상세까지 이어진다',async()=>{
  const {db,request}=await fixture();
  try {
    const admin=await request('/api/admin/bootstrap','POST',{email:'html-connection@example.test',password:'admin-password-123',name:'상세 연결 관리자',setupToken:'test-detail-bootstrap-at-least-32-characters'});
    const html=await readFile(new URL('../docs/sources/26fw/mink.html',import.meta.url),'utf8');
    const preview=await request('/api/admin/detail-html/preview','POST',{html},admin.cookie);
    assert.equal(preview.status,200);assert.deepEqual(preview.data.missingImages,[]);
    const product=(await request('/api/admin/products','GET',null,admin.cookie)).data.products.find(item=>item.id==='mink');
    const saved=await request('/api/admin/products/mink','PUT',{...product,detailHtml:preview.data.html},admin.cookie);
    assert.equal(saved.status,200);
    const storefront=(await request('/api/storefront')).data.products.find(item=>item.id==='mink');
    assert.match(storefront.detailHtml,/assets\/fw26\/mink\/detail-01.jpg/);
    const detail=await request('/api/products/mink/detail');
    assert.equal(detail.status,200);assert.match(detail.data,/data-luna-detail="1"/);assert.match(detail.data,/assets\/fw26\/mink\/detail-02.jpg/);
    assert.doesNotMatch(detail.data,/cafe24/);assert.match(detail.headers.get('content-security-policy'),/script-src 'none'/);
  } finally {db.sqlite.close();}
});

test('임시 관리자 비밀번호는 변경 전 권한을 제한하고 변경 후 기존 세션을 폐기한다',async()=>{
  const {db,request}=await fixture();
  try {
    const credentials={email:'temporary-admin@example.test',password:'temporary-password!',name:'임시 관리자'};
    const admin=await request('/api/admin/bootstrap','POST',{...credentials,setupToken:'test-detail-bootstrap-at-least-32-characters',forcePasswordChange:true});
    assert.equal(admin.status,200);assert.equal(admin.data.user.mustChangePassword,true);
    assert.equal((await request('/api/session','GET',null,admin.cookie)).data.user.mustChangePassword,true);
    assert.equal((await request('/api/admin/products','GET',null,admin.cookie)).data.error.code,'PASSWORD_CHANGE_REQUIRED');
    assert.equal((await request('/api/cart','GET',null,admin.cookie)).data.error.code,'PASSWORD_CHANGE_REQUIRED');
    assert.equal((await request('/api/admin/detail-html/preview','POST',{html:'<p>미리보기</p>'},admin.cookie)).status,403);
    assert.equal((await request('/api/auth/password','POST',{currentPassword:credentials.password,newPassword:credentials.password},admin.cookie)).data.error.code,'PASSWORD_UNCHANGED');
    const login=await request('/api/auth/login','POST',credentials);
    assert.equal(login.data.user.mustChangePassword,true);
    const changed=await request('/api/auth/password','POST',{currentPassword:credentials.password,newPassword:'new-private-password-456'},admin.cookie);
    assert.equal(changed.status,200);
    assert.equal((await request('/api/session','GET',null,admin.cookie)).data.user,null);
    assert.equal((await request('/api/session','GET',null,login.cookie)).data.user,null);
    assert.equal((await request('/api/auth/login','POST',credentials)).status,401);
    const next=await request('/api/auth/login','POST',{email:credentials.email,password:'new-private-password-456'});
    assert.equal(next.status,200);assert.equal(next.data.user.mustChangePassword,false);
    assert.equal((await request('/api/admin/products','GET',null,next.cookie)).status,200);
    assert.equal((await request('/api/admin/bootstrap','POST',{...credentials,setupToken:'test-detail-bootstrap-at-least-32-characters'})).status,409);
  } finally {db.sqlite.close();}
});

test('관리자 등록과 로그인·비밀번호 변경은 앞뒤 공백을 포함한 비밀번호를 그대로 비교한다',async()=>{
  const {db,request}=await fixture();
  try {
    const credentials={email:'exact-password@example.test',password:'  original-password-123  ',name:'비밀번호 확인 관리자'};
    const admin=await request('/api/admin/bootstrap','POST',{...credentials,setupToken:'test-detail-bootstrap-at-least-32-characters'});
    assert.equal(admin.status,200);
    assert.equal((await request('/api/auth/logout','POST',{},admin.cookie)).status,200);
    assert.equal((await request('/api/auth/login','POST',{...credentials,password:credentials.password.trim()})).status,401);
    const login=await request('/api/auth/login','POST',credentials);
    assert.equal(login.status,200);
    assert.equal((await request('/api/admin/products','GET',null,login.cookie)).status,200);
    const nextPassword='  changed-password-456  ';
    const wrongCurrent=await request('/api/auth/password','POST',{currentPassword:credentials.password.trim(),newPassword:nextPassword},login.cookie);
    assert.equal(wrongCurrent.status,400);assert.equal(wrongCurrent.data.error.code,'BAD_PASSWORD');
    const unchanged=await request('/api/auth/password','POST',{currentPassword:credentials.password,newPassword:credentials.password},login.cookie);
    assert.equal(unchanged.status,400);assert.equal(unchanged.data.error.code,'PASSWORD_UNCHANGED');
    const changed=await request('/api/auth/password','POST',{currentPassword:credentials.password,newPassword:nextPassword},login.cookie);
    assert.equal(changed.status,200);
    assert.equal((await request('/api/session','GET',null,login.cookie)).data.user,null);
    assert.equal((await request('/api/auth/login','POST',credentials)).status,401);
    assert.equal((await request('/api/auth/login','POST',{email:credentials.email,password:nextPassword.trim()})).status,401);
    const next=await request('/api/auth/login','POST',{email:credentials.email,password:nextPassword});
    assert.equal(next.status,200);
    assert.equal((await request('/api/admin/products','GET',null,next.cookie)).status,200);
  } finally {db.sqlite.close();}
});

test('관리자 HTML 미리보기와 상품 저장은 서버 검증을 거치고 공개 상세는 격리한다',async()=>{
  const {db,request}=await fixture();
  try {
    assert.equal((await request('/api/admin/detail-html/preview','POST',{html:'<p>미리보기</p>'})).status,401);
    const admin=await request('/api/admin/bootstrap','POST',{email:'detail-admin@example.test',password:'admin-password-123',name:'상세 관리자',setupToken:'test-detail-bootstrap-at-least-32-characters'});
    const preview=await request('/api/admin/detail-html/preview','POST',{html:'<p onclick="alert(1)">상세 설명</p><img src="photo.jpg">',assets:{'photo.jpg':'/assets/fw26/mink/detail-01.jpg'}},admin.cookie);
    assert.equal(preview.status,200);assert.deepEqual(preview.data.missingImages,[]);assert.doesNotMatch(preview.data.html,/onclick/);
    let product=(await request('/api/admin/products','GET',null,admin.cookie)).data.products.find(p=>p.id==='mink');
    const unsafe={...product,detailHtml:'<img src="https://evil.test/x.jpg">'};
    assert.equal((await request('/api/admin/products/mink','PUT',unsafe,admin.cookie)).data.error.code,'DETAIL_IMAGES_MISSING');
    const saved=await request('/api/admin/products/mink','PUT',{...product,detailHtml:preview.data.html+'<script>bad()</script>'},admin.cookie);
    assert.equal(saved.status,200);assert.doesNotMatch(saved.data.product.detailHtml,/<script/);
    product=saved.data.product;
    const detail=await request('/api/products/mink/detail');
    assert.equal(detail.status,200);assert.match(detail.headers.get('content-security-policy'),/script-src 'none'/);assert.match(detail.headers.get('content-security-policy'),/sandbox allow-same-origin/);assert.match(detail.data,/상세 설명/);
    assert.equal((await request('/api/products/not-found/detail')).status,404);
    const draft=await request('/api/admin/products/mink','PUT',{...product,status:'draft'},admin.cookie);
    assert.equal(draft.status,200);assert.equal((await request('/api/products/mink/detail')).status,404);
    const reverted=await request('/api/admin/products/mink','PUT',{...draft.data.product,status:'active',detailHtml:''},admin.cookie);
    assert.equal(reverted.status,200);assert.equal((await request('/api/products/mink/detail')).status,404);assert.equal(reverted.data.product.detailImages.length,product.detailImages.length);
    const content=(await request('/api/admin/content','GET',null,admin.cookie)).data;
    Object.assign(content.settings,{terms:'이용약관 원문\n두 번째 줄',privacyPolicy:'개인정보 처리방침',refundPolicy:'교환·반품 안내'});
    const policy=await request('/api/admin/content','PUT',content,admin.cookie);assert.equal(policy.status,200);
    const store=(await request('/api/storefront')).data;assert.equal(store.settings.terms,content.settings.terms);assert.equal(store.settings.privacyPolicy,'개인정보 처리방침');assert.equal(store.settings.refundPolicy,'교환·반품 안내');
    assert.equal((await request('/api/admin/content','PUT',{...policy.data,settings:{...policy.data.settings,terms:'가'.repeat(20001)}},admin.cookie)).status,400);
  } finally {db.sqlite.close();}
});
