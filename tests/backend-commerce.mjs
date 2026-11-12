import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile, readdir } from 'node:fs/promises';
import { handleRequest } from '../server/api.mjs';
import { createOrder, changeOrder } from '../server/orders.mjs';
import { digest, randomToken } from '../server/security.mjs';

class D1Adapter {
  constructor() { this.sqlite=new DatabaseSync(':memory:');this.sqlite.exec('PRAGMA foreign_keys=ON');this.tail=Promise.resolve(); }
  prepare(sql) {const db=this;return {args:[],bind(...args){this.args=args;return this;},async first(){return db.sqlite.prepare(sql).get(...this.args)||null;},async all(){return {results:db.sqlite.prepare(sql).all(...this.args)};},async run(){const result=db.sqlite.prepare(sql).run(...this.args);return {meta:{changes:Number(result.changes)}};}};}
  async batch(statements) {const task=this.tail.then(async()=>{this.sqlite.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.run());this.sqlite.exec('COMMIT');return result;}catch(e){this.sqlite.exec('ROLLBACK');throw e;}});this.tail=task.catch(()=>{});return task;}
}
async function fixture() {
  const db=new D1Adapter();const folder=new URL('../drizzle/',import.meta.url);
  for(const file of (await readdir(folder)).filter(f=>f.endsWith('.sql')).sort())db.sqlite.exec(await readFile(new URL(file,folder),'utf8'));
  const objects=new Map();const env={DB:db,AUTH_SECRET:'test-only-secret-with-at-least-32-characters',ADMIN_BOOTSTRAP_TOKEN:'test-bootstrap-setup-token-more-than-32-characters',BUCKET:{async put(key,bytes,opts){objects.set(key,{bytes,opts});},async get(key){const v=objects.get(key);return v?{body:v.bytes,httpMetadata:v.opts.httpMetadata}:null;}}};
  const request=async(path,method='GET',data=null,cookie='',extra={})=>{
    if(path==='/api/auth/register'&&method==='POST'){
      const verificationToken=randomToken();
      db.sqlite.prepare('INSERT INTO email_verifications(token_hash,email,expires_at,created_at) VALUES (?,?,?,?)').run(await digest(verificationToken),data.email,Date.now()+600000,Date.now());
      data={...data,emailVerificationToken:verificationToken};
    }
    const headers={origin:'https://shop.test','x-luna-request':'1','cf-connecting-ip':'127.0.0.1',...extra};if(cookie)headers.cookie=cookie;if(data!==null)headers['content-type']='application/json';
    const result=await handleRequest(new Request('https://shop.test'+path,{method,headers,body:data===null?undefined:JSON.stringify(data)}),env);
    return {status:result.status,data:await result.json(),cookie:result.headers.get('set-cookie')?.split(';')[0],headers:result.headers};
  };
  return {db,env,request};
}
const shipping={name:'테스트 고객',phone:'010-0000-0000',postcode:'12345',address:'테스트 배송지',addressDetail:'실제 배송 없음',memo:''};

test('회원 권한·주문 가격·재고·취소·디자인 동시 편집을 서버에서 검증한다',async()=>{
  const {db,request}=await fixture();
  assert.equal((await request('/api/admin/products')).status,401);
  const customer=await request('/api/auth/register','POST',{email:'customer@example.test',password:'customer-pass-123',name:'테스트 고객',acceptTerms:true,acceptPrivacy:true});
  assert.equal(customer.status,200);assert.equal(customer.data.user.role,'customer');assert.match(customer.headers.get('set-cookie'),/HttpOnly/);assert.match(customer.headers.get('set-cookie'),/Secure/);
  assert.equal((await request('/api/admin/products','GET',null,customer.cookie)).status,403);
  assert.equal((await request('/api/admin/bootstrap','POST',{setupToken:'wrong',email:'admin@example.test',password:'admin-password-123',name:'관리자'})).status,403);
  const admin=await request('/api/admin/bootstrap','POST',{setupToken:'test-bootstrap-setup-token-more-than-32-characters',email:'admin@example.test',password:'admin-password-123',name:'관리자'});
  assert.equal(admin.status,200);assert.equal((await request('/api/admin/status')).data.initialized,true);
  assert.equal((await request('/api/admin/bootstrap','POST',{setupToken:'test-bootstrap-setup-token-more-than-32-characters',email:'other@example.test',password:'admin-password-123',name:'다른 관리자'})).status,409);
  const storefront=(await request('/api/storefront')).data;assert.equal(storefront.products.length,54);assert.equal(storefront.settings.paymentMode,'test');
  let product=(await request('/api/admin/products','GET',null,admin.cookie)).data.products.find(p=>p.id==='mink');
  product.variants[0].price=25000;product.variants[0].stock=2;
  const saved=await request('/api/admin/products/mink','PUT',product,admin.cookie);assert.equal(saved.status,200);product=saved.data.product;
  const orderData={items:[{productId:'mink',variantId:'mink-default',quantity:1}],shipping,idempotencyKey:'first-order',acceptTest:true,total:1};
  assert.equal((await request('/api/orders','POST',{...orderData,expectedTotal:1},customer.cookie)).data.error.code,'PRICE_CHANGED');
  assert.equal((await request('/api/cart','PUT',{items:[{productId:'mink',variantId:'mink-default',quantity:2},{productId:'dual',variantId:'dual-default',quantity:1}]},customer.cookie)).status,200);
  const created=await request('/api/orders','POST',orderData,customer.cookie);assert.equal(created.status,201);assert.equal(created.data.order.total,28000);assert.equal(created.data.order.paymentMode,'test');assert.equal(created.data.order.status,'test_paid');
  const repeat=await request('/api/orders','POST',orderData,customer.cookie);assert.equal(repeat.data.order.id,created.data.order.id);
  assert.equal(db.sqlite.prepare('SELECT stock FROM variants WHERE id=?').get('mink-default').stock,1);
  assert.deepEqual((await request('/api/cart','GET',null,customer.cookie)).data.items,[{productId:'dual',variantId:'dual-default',quantity:1},{productId:'mink',variantId:'mink-default',quantity:1}]);
  assert.equal((await request('/api/admin/products/mink','PUT',product,admin.cookie)).status,409);
  const changed=await request('/api/orders','POST',{...orderData,items:[{...orderData.items[0],quantity:2}]},customer.cookie);assert.equal(changed.status,409);
  const other=await request('/api/auth/register','POST',{email:'other@example.test',password:'other-password-123',name:'다른 고객',acceptTerms:true,acceptPrivacy:true});
  assert.equal((await request('/api/orders/'+created.data.order.id,'GET',null,other.cookie)).status,404);
  assert.equal((await request('/api/orders/'+created.data.order.id+'/cancel','POST',{},other.cookie)).status,404);
  assert.equal((await request('/api/orders','POST',{...orderData,idempotencyKey:'oversell',items:[{...orderData.items[0],quantity:2}]},customer.cookie)).status,409);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM orders').get().n,1);
  assert.equal((await request('/api/orders/'+created.data.order.id+'/cancel','POST',{},customer.cookie)).status,200);
  assert.equal((await request('/api/orders/'+created.data.order.id+'/cancel','POST',{},customer.cookie)).status,200);
  assert.equal(db.sqlite.prepare('SELECT stock FROM variants WHERE id=?').get('mink-default').stock,2);
  const content=(await request('/api/admin/content','GET',null,admin.cookie)).data;content.settings.theme.accent='#334455';
  assert.equal((await request('/api/admin/content','PUT',content,admin.cookie)).status,200);
  assert.equal((await request('/api/admin/content','PUT',content,admin.cookie)).status,409);
  const broken={...(await request('/api/admin/content','GET',null,admin.cookie)).data};broken.site.hero.slides[0].href='javascript:alert(1)';
  assert.equal((await request('/api/admin/content','PUT',broken,admin.cookie)).status,400);
  const newProduct={id:'new-winter-blanket',name:'신규 테스트 담요',description:'테스트용 신규 상품',category:'blanket',status:'draft',image:'assets/fw26/mink/gallery-01.jpg',materialTags:['microfiber'],seasons:['autumn','winter'],channels:['homeshopping'],bestRank:2,collection:'26FW',variants:[{id:'new-winter-blanket-default',name:'기본 구성',price:15000,stock:1,active:true}]};
  const added=await request('/api/admin/products','POST',newProduct,admin.cookie);assert.equal(added.status,201);assert.deepEqual(added.data.product.materialTags,['microfiber']);assert.deepEqual(added.data.product.seasons,['autumn','winter']);assert.deepEqual(added.data.product.channels,['homeshopping']);assert.equal(added.data.product.bestRank,2);
  assert.equal((await request('/api/admin/products/new-winter-blanket','PUT',{...added.data.product,materialTags:['unrecognized-material']},admin.cookie)).status,400);
  assert.equal((await request('/api/admin/products/new-winter-blanket','PUT',{...added.data.product,bestRank:0},admin.cookie)).status,400);
  const onlineSaved=await request('/api/admin/products/new-winter-blanket','PUT',{...added.data.product,bestRank:null,channels:['online','homeshopping']},admin.cookie);
  assert.equal(onlineSaved.status,200);assert.equal(onlineSaved.data.product.bestRank,null);assert.deepEqual(onlineSaved.data.product.channels,['online','homeshopping']);
  assert.equal((await request('/api/cart','PUT',{items:[]},customer.cookie,{origin:'https://evil.test'})).status,403);
  assert.equal((await request('/api/auth/logout','POST',{},customer.cookie)).status,200);
  assert.equal((await request('/api/orders','GET',null,customer.cookie)).status,401);
  db.sqlite.close();
});

test('마지막 재고 동시 주문과 동시 취소가 재고를 중복 반영하지 않는다',async()=>{
  const {db,request}=await fixture();
  const admin=await request('/api/admin/bootstrap','POST',{setupToken:'test-bootstrap-setup-token-more-than-32-characters',email:'stockadmin@example.test',password:'admin-password-123',name:'재고 관리자'});
  let product=(await request('/api/admin/products','GET',null,admin.cookie)).data.products.find(p=>p.id==='mink');product.variants[0].price=10000;product.variants[0].stock=1;
  assert.equal((await request('/api/admin/products/mink','PUT',product,admin.cookie)).status,200);
  const customer=await request('/api/auth/register','POST',{email:'stock@example.test',password:'stock-password-123',name:'재고 고객',acceptTerms:true,acceptPrivacy:true});
  const user=customer.data.user;
  const data={items:[{productId:'mink',variantId:'mink-default',quantity:1}],shipping,acceptTest:true};
  const results=await Promise.allSettled([createOrder(db,user,{...data,idempotencyKey:'race-a'}),createOrder(db,user,{...data,idempotencyKey:'race-b'})]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.filter(r=>r.status==='rejected').length,1);
  assert.equal(db.sqlite.prepare('SELECT stock FROM variants WHERE id=?').get('mink-default').stock,0);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM orders').get().n,1);
  const order=results.find(r=>r.status==='fulfilled').value;
  const cancellations=await Promise.all([changeOrder(db,user,order.id,{status:'cancelled'}),changeOrder(db,user,order.id,{status:'cancelled'})]);
  assert.ok(cancellations.every(o=>o.status==='cancelled'));assert.equal(db.sqlite.prepare('SELECT stock FROM variants WHERE id=?').get('mink-default').stock,1);
  db.sqlite.close();
});

test('이미지 형식을 검사하고 비밀번호 변경 시 기존 세션을 폐기한다',async()=>{
  const {db,env,request}=await fixture();
  const admin=await request('/api/admin/bootstrap','POST',{setupToken:'test-bootstrap-setup-token-more-than-32-characters',email:'mediaadmin@example.test',password:'admin-password-123',name:'이미지 관리자'});
  const upload=async(blob)=>{const form=new FormData();form.set('file',blob,'test.png');return handleRequest(new Request('https://shop.test/api/admin/media',{method:'POST',headers:{origin:'https://shop.test','x-luna-request':'1',cookie:admin.cookie},body:form}),env);};
  assert.equal((await upload(new Blob(['<svg onload="alert(1)"></svg>'],{type:'image/png'}))).status,400);
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7x8AAAAASUVORK5CYII=','base64');
  const result=await upload(new Blob([png],{type:'image/png'}));assert.equal(result.status,201);const {url}=await result.json();assert.match(url,/^\/api\/media\/[a-f0-9-]+\.png$/);
  const fetched=await handleRequest(new Request('https://shop.test'+url),env);assert.equal(fetched.status,200);assert.equal(fetched.headers.get('content-type'),'image/png');
  const changed=await request('/api/auth/password','POST',{currentPassword:'admin-password-123',newPassword:'new-admin-password-456'},admin.cookie);assert.equal(changed.status,200);
  assert.equal((await request('/api/admin/products','GET',null,admin.cookie)).status,401);
  assert.equal((await request('/api/auth/login','POST',{email:'mediaadmin@example.test',password:'admin-password-123'})).status,401);
  assert.equal((await request('/api/auth/login','POST',{email:'mediaadmin@example.test',password:'new-admin-password-456'})).status,200);
  db.sqlite.close();
});

test('로그인 실패 제한과 문의 소유권을 확인한다',async()=>{
  const {db,request}=await fixture();
  const customer=await request('/api/auth/register','POST',{email:'q@example.test',password:'question-pass-123',name:'문의 고객',acceptTerms:true,acceptPrivacy:true});
  const inquiry=await request('/api/inquiries','POST',{subject:'배송 문의',message:'테스트 문의입니다.'},customer.cookie);assert.equal(inquiry.status,201);
  const other=await request('/api/auth/register','POST',{email:'b@example.test',password:'another-pass-123',name:'다른 고객',acceptTerms:true,acceptPrivacy:true});
  assert.equal((await request('/api/inquiries','GET',null,other.cookie)).data.inquiries.length,0);
  for(let i=0;i<10;i++)await request('/api/auth/login','POST',{email:'absent@example.test',password:'wrong-password'});
  assert.equal((await request('/api/auth/login','POST',{email:'absent@example.test',password:'wrong-password'})).status,429);
  db.sqlite.close();
});


test('옵션별 사진 저장·상속·잘못된 주소 차단과 주문 사진 기록을 검증한다',async()=>{
  const {db,request}=await fixture();
  const admin=await request('/api/admin/bootstrap','POST',{setupToken:'test-bootstrap-setup-token-more-than-32-characters',email:'variant-admin@example.test',password:'admin-password-123',name:'옵션 관리자'});
  let product=(await request('/api/admin/products','GET',null,admin.cookie)).data.products.find(p=>p.id==='mink');
  const optionImage='assets/fw26/dual/gallery-01.jpg';
  product.variants[0]={...product.variants[0],price:25000,stock:5,image:optionImage};
  let saved=await request('/api/admin/products/mink','PUT',product,admin.cookie);assert.equal(saved.status,200);product=saved.data.product;
  assert.equal(product.variants[0].image,optionImage);
  assert.equal((await request('/api/storefront')).data.products.find(p=>p.id==='mink').variants[0].image,optionImage);
  let omission=structuredClone(product);delete omission.variants[0].image;
  saved=await request('/api/admin/products/mink','PUT',omission,admin.cookie);assert.equal(saved.status,200);product=saved.data.product;assert.equal(product.variants[0].image,optionImage);
  const invalid=structuredClone(product);invalid.variants[0].image='https://untrusted.example/photo.jpg';
  assert.equal((await request('/api/admin/products/mink','PUT',invalid,admin.cookie)).status,400);
  const customer=await request('/api/auth/register','POST',{email:'variant-customer@example.test',password:'customer-password-123',name:'옵션 고객',acceptTerms:true,acceptPrivacy:true});
  const order=await request('/api/orders','POST',{items:[{productId:'mink',variantId:'mink-default',quantity:1}],shipping,idempotencyKey:'option-image-snapshot',acceptTest:true},customer.cookie);
  assert.equal(order.status,201);assert.equal(order.data.order.items[0].image,optionImage);
  product=(await request('/api/admin/products','GET',null,admin.cookie)).data.products.find(p=>p.id==='mink');product.variants[0].image=null;
  saved=await request('/api/admin/products/mink','PUT',product,admin.cookie);assert.equal(saved.status,200);assert.equal(saved.data.product.variants[0].image,null);
  assert.equal((await request('/api/orders/'+order.data.order.id,'GET',null,customer.cookie)).data.order.items[0].image,optionImage);
  const fallback=await request('/api/orders','POST',{items:[{productId:'mink',variantId:'mink-default',quantity:1}],shipping,idempotencyKey:'option-image-fallback',acceptTest:true},customer.cookie);
  assert.equal(fallback.status,201);assert.equal(fallback.data.order.items[0].image,product.image);
  db.sqlite.close();
});
