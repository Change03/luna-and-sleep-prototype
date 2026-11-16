import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile,readdir} from 'node:fs/promises';
import {paymentConfiguration,preparePayment,confirmPayment,cancelPayment,reconcilePayment,handlePaymentWebhook,reconcilePendingPayments} from '../server/payments.mjs';
import {getOrder,changeOrder,createOrder} from '../server/orders.mjs';
import {seedCatalog,getProduct} from '../server/catalog.mjs';
import {handleRequest} from '../server/api.mjs';
import {digest} from '../server/security.mjs';

class D1Adapter {
  constructor(){this.sqlite=new DatabaseSync(':memory:');this.sqlite.exec('PRAGMA foreign_keys=ON');this.tail=Promise.resolve();this.failPaid=false;}
  prepare(sql){const db=this;return {sql,args:[],bind(...args){this.args=args;return this;},async first(){return db.sqlite.prepare(sql).get(...this.args)||null;},async all(){return {results:db.sqlite.prepare(sql).all(...this.args)};},async run(){if(db.failPaid&&sql.includes("UPDATE payment_records SET status='paid'")){db.failPaid=false;throw new Error('simulated database unavailable');}const r=db.sqlite.prepare(sql).run(...this.args);return {meta:{changes:Number(r.changes)}};}};}
  async batch(statements){const task=this.tail.then(async()=>{if(this.beforeBatch)await this.beforeBatch(statements);this.sqlite.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.run());this.sqlite.exec('COMMIT');return result;}catch(error){this.sqlite.exec('ROLLBACK');throw error;}});this.tail=task.catch(()=>{});return task;}
}
const folder=new URL('../drizzle/',import.meta.url);
const user={id:'11111111-1111-4111-8111-111111111111',email:'payment@example.test',name:'결제 고객',role:'customer'};
const other={id:'22222222-2222-4222-8222-222222222222',email:'other@example.test',name:'다른 고객',role:'customer'};
const admin={id:'33333333-3333-4333-8333-333333333333',email:'admin@example.test',name:'운영 관리자',role:'admin'};
const shipping={name:'결제 고객',phone:'010-0000-0000',postcode:'12345',address:'테스트 배송지',addressDetail:'실제 배송 없음',memo:''};
function input(key='payment-one',quantity=1){return {items:[{productId:'mink',variantId:'mink-default',quantity}],shipping,idempotencyKey:key,expectedTotal:quantity*25000+(quantity>=2?0:3000),acceptPayment:true};}
function providerMock(){
  const records=new Map(),calls=[];let timeoutConfirm=false,dropConfirm=false,timeoutCancel=false,notFound=false,delay=null;
  const response=data=>new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
  const missing=()=>new Response(JSON.stringify({code:'NOT_FOUND_PAYMENT'}),{status:404});
  return {records,calls,set timeoutConfirm(value){timeoutConfirm=value;},set dropConfirm(value){dropConfirm=value;},set timeoutCancel(value){timeoutCancel=value;},set notFound(value){notFound=value;},set delay(value){delay=value;},
    async fetch(url,options){
      assert.ok(url.startsWith('https://api.tosspayments.com/v1/payments/'));
      assert.match(options.headers.Authorization,/^Basic /);calls.push({url,method:options.method,key:options.headers['Idempotency-Key']});
      if(url.endsWith('/confirm')){
        if(dropConfirm){dropConfirm=false;throw new Error('simulated request lost before provider');}
        const request=JSON.parse(options.body);if(delay)await delay;
        const data={paymentKey:request.paymentKey,orderId:request.orderId,totalAmount:request.amount,balanceAmount:request.amount,currency:'KRW',method:'카드',status:'DONE',receipt:{url:'https://dashboard.tosspayments.com/receipt/test'}};
        records.set(request.orderId,data);if(timeoutConfirm){timeoutConfirm=false;throw new Error('simulated timeout after charge');}return response(data);
      }
      if(url.endsWith('/cancel')){
        const key=decodeURIComponent(url.split('/').at(-2)),data=[...records.values()].find(p=>p.paymentKey===key);if(!data)return missing();
        assert.ok(JSON.parse(options.body).cancelReason);data.status='CANCELED';data.balanceAmount=0;
        if(timeoutCancel){timeoutCancel=false;throw new Error('simulated timeout after refund');}return response(data);
      }
      if(notFound)return missing();const id=decodeURIComponent(url.split('/').at(-1));return records.has(id)?response(records.get(id)):missing();
    }
  };
}
async function fixture(stock=10){
  const db=new D1Adapter();
  for(const file of (await readdir(folder)).filter(f=>f.endsWith('.sql')).sort()){
    db.sqlite.exec('BEGIN');try{db.sqlite.exec(await readFile(new URL(file,folder),'utf8'));db.sqlite.exec('COMMIT');}catch(error){db.sqlite.exec('ROLLBACK');throw error;}
  }
  for(const u of [user,other,admin])db.sqlite.prepare('INSERT INTO users(id,email,name,password_hash,role,created_at,terms_accepted_at) VALUES (?,?,?,?,?,1,1)').run(u.id,u.email,u.name,'unusable-test-hash',u.role);
  await seedCatalog(db);db.sqlite.prepare('UPDATE variants SET price=25000,stock=? WHERE id=?').run(stock,'mink-default');
  const provider=providerMock(),env={DB:db,AUTH_SECRET:'test-only-auth-secret-more-than-32-characters',PAYMENT_MODE:'toss_test',TOSS_CLIENT_KEY:'test_ck_local_fake_client_only',TOSS_SECRET_KEY:'test_sk_local_fake_secret_only',PAYMENT_FETCH:provider.fetch};
  return {db,env,provider,stock:()=>db.sqlite.prepare('SELECT stock FROM variants WHERE id=?').get('mink-default').stock};
}
function confirmInput(prepared,key='test_payment_key'){return {orderId:prepared.payment.orderId,paymentKey:key,amount:prepared.order.total};}
async function rejectsCode(operation,code){await assert.rejects(operation,error=>error?.code===code);}

test('실결제 키·운영 스위치와 테스트 환경을 분리하고 서버 비밀키를 공개하지 않는다',()=>{
  assert.equal(paymentConfiguration({}).mode,'test');
  assert.equal(paymentConfiguration({PAYMENT_MODE:'live'}).ready,false);
  const env={PAYMENT_MODE:'live',TOSS_CLIENT_KEY:'live_ck_example_client',TOSS_SECRET_KEY:'live_sk_example_secret'};
  assert.equal(paymentConfiguration(env).ready,false);env.LIVE_PAYMENTS_ENABLED='true';
  const config=paymentConfiguration(env);assert.equal(config.ready,true);assert.ok(!JSON.stringify(config).includes('live_sk'));
  assert.equal(paymentConfiguration({...env,TOSS_SECRET_KEY:'test_sk_example_secret'}).ready,false);
  assert.equal(paymentConfiguration({...env,TOSS_CLIENT_KEY:'live_gck_widget_client'}).ready,false);
  assert.equal(paymentConfiguration({PAYMENT_MODE:'unknown'}).mode,'disabled');
});

test('주문 금액·소유권·중복 제출·결제 승인·장바구니 차감·전액 환불을 검증한다',async()=>{
  const {db,env,provider,stock}=await fixture();
  await rejectsCode(preparePayment(env,user,{...input(),expectedTotal:1}),'PRICE_CHANGED');assert.equal(stock(),10);
  db.sqlite.prepare('INSERT INTO carts(user_id,items,updated_at) VALUES (?,?,1)').run(user.id,JSON.stringify([{productId:'mink',variantId:'mink-default',quantity:3}]));
  const [a,b]=await Promise.all([preparePayment(env,user,input()),preparePayment(env,user,input())]);
  assert.equal(a.order.id,b.order.id);assert.equal(stock(),9);assert.equal(a.order.status,'awaiting_payment');
  await rejectsCode(preparePayment(env,user,{...input(),shipping:{...shipping,name:'변경'}}),'IDEMPOTENCY_CONFLICT');
  await rejectsCode(confirmPayment(env,other,confirmInput(a)),'NOT_FOUND');
  await rejectsCode(confirmPayment(env,user,{...confirmInput(a),amount:1}),'PAYMENT_AMOUNT_MISMATCH');
  assert.equal(provider.calls.length,0);
  const done=await confirmPayment(env,user,confirmInput(a));assert.equal(done.order.status,'paid');
  assert.equal((await confirmPayment(env,user,confirmInput(a))).order.status,'paid');
  assert.equal(provider.calls.filter(c=>c.url.endsWith('/confirm')).length,1);
  assert.equal(JSON.parse(db.sqlite.prepare('SELECT items FROM carts WHERE user_id=?').get(user.id).items)[0].quantity,2);
  await rejectsCode(cancelPayment(env,other,a.order.id,{reason:'취소'}),'NOT_FOUND');
  const [cancelA,cancelB]=await Promise.all([cancelPayment(env,user,a.order.id,{reason:'변심'}),cancelPayment(env,user,a.order.id,{reason:'변심'})]);
  assert.equal(cancelA.order.status,'cancelled');assert.equal(cancelB.order.status,'cancelled');assert.equal(stock(),10);
  assert.equal((await cancelPayment(env,user,a.order.id)).order.status,'cancelled');assert.equal(stock(),10);
  const cancelCalls=provider.calls.filter(c=>c.url.endsWith('/cancel'));assert.ok(cancelCalls.every(c=>c.key===`refund_${a.order.id}`));
  db.sqlite.close();
});

test('마지막 재고 동시 구매는 하나만 예약하며 미승인 주문은 배송할 수 없다',async()=>{
  const {db,env,stock}=await fixture(1);
  const results=await Promise.allSettled([preparePayment(env,user,input('last-a')),preparePayment(env,other,input('last-b'))]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(stock(),0);
  const prepared=results.find(r=>r.status==='fulfilled').value;
  await rejectsCode(changeOrder(db,admin,prepared.order.id,{status:'shipped',carrier:'테스트',trackingNumber:'TEST'},true),'ORDER_STATE');
  db.sqlite.close();
});

test('승인 응답 유실과 승인 후 DB 실패는 재결제 없이 결제사 조회로 복구한다',async()=>{
  const {db,env,provider,stock}=await fixture();
  const a=await preparePayment(env,user,input('timeout'));provider.timeoutConfirm=true;
  assert.equal((await confirmPayment(env,user,confirmInput(a,'timeout_key'))).order.status,'paid');assert.equal(stock(),9);
  const b=await preparePayment(env,user,input('db-failure'));db.failPaid=true;
  await rejectsCode(confirmPayment(env,user,confirmInput(b,'database_failure_key')),'PAYMENT_SAVE_PENDING');
  assert.equal((await getOrder(db,b.order.id,user)).status,'awaiting_payment');assert.equal(stock(),8);
  assert.equal((await reconcilePayment(env,user,b.order.id)).order.status,'paid');assert.equal(stock(),8);
  assert.equal(provider.calls.filter(c=>c.url.endsWith('/confirm')).length,2);
  db.sqlite.close();
});

test('결제사 도착 전 유실된 승인 요청은 제한된 재시도에서 같은 멱등키로만 복구한다',async()=>{
  const {db,env,provider,stock}=await fixture();
  const a=await preparePayment(env,user,input('before-provider'));provider.dropConfirm=true;
  await rejectsCode(confirmPayment(env,user,confirmInput(a,'lost_before_key')),'PAYMENT_CONFIRM_PENDING');assert.equal(stock(),9);
  await rejectsCode(reconcilePayment(env,user,a.order.id),'PAYMENT_RECONCILE_PENDING');
  assert.equal(provider.calls.filter(c=>c.url.endsWith('/confirm')).length,1);
  db.sqlite.prepare('UPDATE payment_records SET attempted_at=1,updated_at=1 WHERE order_id=?').run(a.order.id);
  const result=await reconcilePendingPayments(env,admin);assert.equal(result.resolved,1);
  assert.equal((await getOrder(db,a.order.id,user)).status,'paid');assert.equal(stock(),9);
  const confirms=provider.calls.filter(c=>c.url.endsWith('/confirm'));assert.equal(confirms.length,2);assert.ok(confirms.every(c=>c.key===`confirm_${a.order.id}`));
  db.sqlite.close();
});

test('다음 주문이 들어오면 만료된 미승인 예약 한 건을 정리하고 마지막 재고를 다시 제공한다',async()=>{
  const {db,env,stock}=await fixture(1);
  const a=await preparePayment(env,user,input('abandoned'));
  db.sqlite.prepare('UPDATE payment_records SET expires_at=1,updated_at=1 WHERE order_id=?').run(a.order.id);
  const b=await preparePayment(env,other,input('new-after-expiry'));
  assert.equal((await getOrder(db,a.order.id,user)).status,'payment_failed');assert.equal(b.order.status,'awaiting_payment');assert.equal(stock(),0);
  db.sqlite.close();
});

test('확인 중인 결제는 만료해도 임의 재고 복구하지 않고 미시작 주문만 정리한다',async()=>{
  const {db,env,provider,stock}=await fixture();
  const a=await preparePayment(env,user,input('unstarted-expiry'));
  db.sqlite.prepare('UPDATE payment_records SET expires_at=1 WHERE order_id=?').run(a.order.id);
  await rejectsCode(confirmPayment(env,user,confirmInput(a)),'PAYMENT_EXPIRED');
  const expired=await reconcilePayment(env,user,a.order.id);assert.equal(expired.order.status,'payment_failed');assert.equal(stock(),10);
  const b=await preparePayment(env,user,input('unknown-outcome'));
  db.sqlite.prepare("UPDATE payment_records SET status='confirming',payment_key='unknown_key',expires_at=1 WHERE order_id=?").run(b.order.id);
  provider.notFound=true;
  await rejectsCode(reconcilePayment(env,user,b.order.id),'PAYMENT_RECONCILE_PENDING');assert.equal(stock(),9);
  assert.equal((await getOrder(db,b.order.id,user)).status,'awaiting_payment');
  db.sqlite.close();
});

test('위조 웹훅은 결제사 원장을 대조하고 중복 알림·환불 타임아웃은 한 번만 반영한다',async()=>{
  const {db,env,provider,stock}=await fixture();
  const a=await preparePayment(env,user,input('webhook'));
  await handlePaymentWebhook(env,{eventType:'PAYMENT_STATUS_CHANGED',data:{orderId:a.payment.orderId,status:'DONE',totalAmount:1}});
  assert.equal((await getOrder(db,a.order.id,user)).status,'awaiting_payment');
  provider.records.set(a.payment.orderId,{paymentKey:'hook_key',orderId:a.payment.orderId,totalAmount:a.order.total,balanceAmount:a.order.total,currency:'KRW',method:'카드',status:'DONE'});
  await handlePaymentWebhook(env,{eventType:'PAYMENT_STATUS_CHANGED',data:{orderId:a.payment.orderId,status:'CANCELED'}});
  assert.equal((await getOrder(db,a.order.id,user)).status,'paid');assert.equal(stock(),9);
  await handlePaymentWebhook(env,{eventType:'PAYMENT_STATUS_CHANGED',data:{orderId:a.payment.orderId,status:'DONE'}});assert.equal(stock(),9);
  provider.timeoutCancel=true;assert.equal((await cancelPayment(env,admin,a.order.id,{reason:'운영자 환불'},true)).order.status,'cancelled');assert.equal(stock(),10);
  await handlePaymentWebhook(env,{eventType:'PAYMENT_STATUS_CHANGED',data:{orderId:a.payment.orderId,status:'DONE'}});assert.equal(stock(),10);
  db.sqlite.close();
});

test('결제사 금액 불일치·부분 취소·발송 후 취소는 검토 상태로 멈추고 재고를 복구하지 않는다',async()=>{
  const {db,env,provider,stock}=await fixture();
  const a=await preparePayment(env,user,input('mismatch'));
  provider.records.set(a.payment.orderId,{paymentKey:'mismatch_key',orderId:a.payment.orderId,totalAmount:1,balanceAmount:1,currency:'KRW',method:'카드',status:'DONE'});
  await rejectsCode(reconcilePayment(env,user,a.order.id),'PAYMENT_REVIEW');assert.equal((await getOrder(db,a.order.id,user)).status,'payment_review');assert.equal(stock(),9);
  const b=await preparePayment(env,user,input('shipped'));await confirmPayment(env,user,confirmInput(b,'shipped_key'));
  await changeOrder(db,admin,b.order.id,{status:'shipped',carrier:'테스트 택배',trackingNumber:'TEST-123'},true);
  await rejectsCode(cancelPayment(env,admin,b.order.id,{reason:'환불'},true),'REFUND_AFTER_SHIPMENT');
  provider.records.get(b.payment.orderId).status='CANCELED';provider.records.get(b.payment.orderId).balanceAmount=0;
  await rejectsCode(reconcilePayment(env,admin,b.order.id,true),'PAYMENT_REVIEW');assert.equal(stock(),8);
  assert.equal((await getOrder(db,b.order.id,user)).status,'shipped');
  await rejectsCode(changeOrder(db,admin,b.order.id,{status:'delivered'},true),'PAYMENT_REVIEW');
  await rejectsCode(reconcilePayment(env,admin,b.order.id,true),'PAYMENT_REVIEW');assert.equal(stock(),8);
  assert.equal((await getOrder(db,b.order.id,user)).status,'shipped');
  db.sqlite.prepare("UPDATE orders SET status='delivered' WHERE id=?").run(b.order.id);
  await rejectsCode(reconcilePayment(env,admin,b.order.id,true),'PAYMENT_REVIEW');
  await rejectsCode(reconcilePayment(env,admin,b.order.id,true),'PAYMENT_REVIEW');assert.equal(stock(),8);
  assert.equal((await getOrder(db,b.order.id,user)).status,'delivered');
  const c=await preparePayment(env,user,input('partial-refund'));await confirmPayment(env,user,confirmInput(c,'partial_key'));
  provider.records.get(c.payment.orderId).status='PARTIAL_CANCELED';provider.records.get(c.payment.orderId).balanceAmount=1000;
  await rejectsCode(reconcilePayment(env,admin,c.order.id,true),'PAYMENT_REVIEW');assert.equal(stock(),7);
  db.sqlite.close();
});

test('결제 검토 후 정상 원장을 다시 확인해도 장바구니는 한 번만 차감한다',async()=>{
  const {db,env,provider}=await fixture();
  db.sqlite.prepare('INSERT INTO carts(user_id,items,updated_at) VALUES (?,?,1)').run(user.id,JSON.stringify([{productId:'mink',variantId:'mink-default',quantity:3}]));
  const a=await preparePayment(env,user,input('cart-once'));await confirmPayment(env,user,confirmInput(a,'cart_once_key'));
  const canonical=provider.records.get(a.payment.orderId);canonical.totalAmount=1;
  await rejectsCode(reconcilePayment(env,user,a.order.id),'PAYMENT_REVIEW');
  canonical.totalAmount=a.order.total;
  await reconcilePayment(env,user,a.order.id);
  assert.equal((await getOrder(db,a.order.id,user)).status,'payment_review');
  assert.equal(JSON.parse(db.sqlite.prepare('SELECT items FROM carts WHERE user_id=?').get(user.id).items)[0].quantity,2);
  db.sqlite.close();
});

test('늦게 도착한 승인 조회는 새 부분 환불 검토 상태를 덮어쓰거나 배송을 허용하지 않는다',async()=>{
  for(const initialPaid of [true,false]){
    const {db,env,provider,stock}=await fixture();
    const a=await preparePayment(env,user,input(initialPaid?'stale-paid':'stale-awaiting'));
    if(initialPaid)await confirmPayment(env,user,confirmInput(a,'delayed_done_key'));
    else provider.records.set(a.payment.orderId,{paymentKey:'delayed_done_key',orderId:a.payment.orderId,totalAmount:a.order.total,balanceAmount:a.order.total,currency:'KRW',method:'카드',status:'DONE'});
    let resume,notify;const pause=new Promise(resolve=>{resume=resolve;}),started=new Promise(resolve=>{notify=resolve;});let first=true;
    env.PAYMENT_FETCH=async(url,options)=>{
      const response=await provider.fetch(url,options);
      if(first&&options.method==='GET'){
        first=false;const snapshot=await response.text();notify();await pause;
        return new Response(snapshot,{status:response.status,headers:{'content-type':'application/json'}});
      }
      return response;
    };
    const late=reconcilePayment(env,user,a.order.id);await started;
    provider.records.get(a.payment.orderId).status='PARTIAL_CANCELED';provider.records.get(a.payment.orderId).balanceAmount=1000;
    await rejectsCode(reconcilePayment(env,user,a.order.id),'PAYMENT_REVIEW');
    resume();await late;
    const order=await getOrder(db,a.order.id,user);assert.equal(order.status,'payment_review');assert.equal(order.payment.status,'review');assert.equal(stock(),9);
    await rejectsCode(changeOrder(db,admin,a.order.id,{status:'shipped',carrier:'택배',trackingNumber:'TEST'},true),'ORDER_STATE');
    provider.records.get(a.payment.orderId).status='CANCELED';provider.records.get(a.payment.orderId).balanceAmount=0;
    assert.equal((await reconcilePayment(env,user,a.order.id)).order.status,'cancelled');assert.equal(stock(),10);
    db.sqlite.close();
  }
});

test('조회와 환불 반영 사이에 배송 처리되어도 재고를 중복 판매 가능 상태로 복구하지 않는다',async()=>{
  const {db,env,provider,stock}=await fixture();
  const a=await preparePayment(env,user,input('shipping-race'));await confirmPayment(env,user,confirmInput(a,'shipping_race_key'));
  provider.records.get(a.payment.orderId).status='CANCELED';provider.records.get(a.payment.orderId).balanceAmount=0;
  db.beforeBatch=async statements=>{if(statements[0].sql.includes('stock_released=1')){db.beforeBatch=null;db.sqlite.prepare("UPDATE orders SET status='shipped' WHERE id=?").run(a.order.id);}};
  await rejectsCode(reconcilePayment(env,admin,a.order.id,true),'PAYMENT_REVIEW');assert.equal(stock(),9);
  assert.equal(db.sqlite.prepare('SELECT stock_released FROM payment_records WHERE order_id=?').get(a.order.id).stock_released,0);
  db.sqlite.close();
});

test('HTTP 경로에서 실결제 환경의 가짜 주문·권한 우회·CSRF를 막고 웹훅은 원장만 신뢰한다',async()=>{
  const {db,env,provider}=await fixture();
  const token='a'.repeat(64);db.sqlite.prepare('INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES (?,?,?,?)').run(await digest(token),user.id,Date.now()+60000,Date.now());
  const request=async(path,method='GET',data=null,headers={})=>{
    const response=await handleRequest(new Request('https://shop.test'+path,{method,headers:{'Content-Type':'application/json',Origin:'https://shop.test','X-Luna-Request':'1',Cookie:`luna_session=${token}`,...headers},...(data?{body:JSON.stringify(data)}:{})}),env);
    return {status:response.status,body:await response.json()};
  };
  assert.equal((await request('/api/payments/config')).body.mode,'toss_test');
  assert.equal((await request('/api/orders','POST',{...input(),acceptTest:true})).status,409);
  assert.equal((await request('/api/payments/prepare','POST',input(),{Origin:'https://evil.test'})).status,403);
  const prepared=await request('/api/payments/prepare','POST',input('api-order'));assert.equal(prepared.status,201);
  assert.equal((await request('/api/admin/orders/'+prepared.body.order.id+'/reconcile','POST',{})).status,403);
  const webhook=await request('/api/payments/webhook','POST',{eventType:'PAYMENT_STATUS_CHANGED',data:{orderId:prepared.body.payment.orderId,status:'DONE'}},{Origin:'','X-Luna-Request':'',Cookie:''});
  assert.equal(webhook.status,200);assert.equal((await getOrder(db,prepared.body.order.id,user)).status,'awaiting_payment');assert.ok(provider.calls.some(c=>c.method==='GET'));
  db.sqlite.close();
});

test('기존 주문·상세·외래 키를 유지한 채 결제 상태 제약을 확장한다',async()=>{
  const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
  db.exec(await readFile(new URL('0000_overrated_pete_wisdom.sql',folder),'utf8'));
  db.exec("INSERT INTO users VALUES('legacy-user','legacy@example.test','기존 회원','hash','customer',1,1); INSERT INTO products VALUES('legacy-product','{}','active',1,1); INSERT INTO variants VALUES('legacy-variant','legacy-product','기본',1000,1,1,0); INSERT INTO orders VALUES('legacy-order','T-LEGACY','legacy-user','legacy-key','hash','test_paid','test',1000,0,1000,'{}','','',NULL,1,1); INSERT INTO order_items VALUES('legacy-item','legacy-order','legacy-product','legacy-variant','기존 상품','기본','assets/test.jpg',1,1000);");
  db.exec('BEGIN');db.exec(await readFile(new URL('0002_real_payments.sql',folder),'utf8'));db.exec('COMMIT');
  assert.equal(db.prepare('SELECT status FROM orders').get().status,'test_paid');assert.equal(db.prepare('SELECT name FROM order_items').get().name,'기존 상품');assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
  assert.throws(()=>db.prepare("UPDATE orders SET status='not_real'").run());db.close();
});


test('새 주문·PG 주문은 대표·첫 추가·공통 사진 순으로 기록하고 기존 주문 사진은 보존한다',async()=>{
  const {db,env}=await fixture();
  const image='assets/fw26/dual/gallery-01.jpg';
  db.sqlite.prepare('UPDATE variants SET image=? WHERE id=?').run(image,'mink-default');
  const prepared=await preparePayment(env,user,input('option-image-payment'));
  assert.equal(prepared.order.items[0].image,image);
  db.sqlite.prepare('UPDATE variants SET image=NULL WHERE id=?').run('mink-default');
  const product=JSON.parse(db.sqlite.prepare('SELECT data FROM products WHERE id=?').get('mink').data);
  const first='assets/fw26/dual/gallery-02.jpg',second='assets/fw26/dual/gallery-03.jpg';
  product.variantGalleries={'mink-default':[{src:first,alt:'옵션 전체샷'},{src:second,alt:'옵션 상세컷'}]};
  const saveGallery=()=>db.sqlite.prepare('UPDATE products SET data=? WHERE id=?').run(JSON.stringify(product),'mink');
  saveGallery();
  assert.equal((await getProduct(db,'mink')).variants[0].image,null);
  const galleryPayment=await preparePayment(env,user,input('option-gallery-payment'));
  const galleryOrder=await createOrder(db,user,{...input('option-gallery-order'),acceptTest:true});
  assert.equal(galleryPayment.order.items[0].image,first);assert.equal(galleryOrder.items[0].image,first);
  product.variantGalleries['mink-default'].reverse();saveGallery();
  const reordered=await preparePayment(env,user,input('option-gallery-reordered'));
  assert.equal(reordered.order.items[0].image,second);
  product.variantGalleries['mink-default']=[];saveGallery();
  const commonOrder=await createOrder(db,user,{...input('option-common-order'),acceptTest:true});
  assert.equal(commonOrder.items[0].image,product.image);
  assert.equal((await getOrder(db,prepared.order.id,user)).items[0].image,image);
  assert.equal((await getOrder(db,galleryPayment.order.id,user)).items[0].image,first);
  assert.equal((await getOrder(db,galleryOrder.id,user)).items[0].image,first);
  assert.equal((await getOrder(db,reordered.order.id,user)).items[0].image,second);
  db.sqlite.close();
});
