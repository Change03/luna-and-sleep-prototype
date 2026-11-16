import { fail, text, slug, integer, digest } from './security.mjs';
import { validateItems, validateShipping, getOrder } from './orders.mjs';
import { getContent, auditStatement, variantDisplayImage } from './catalog.mjs';

const API_ORIGIN='https://api.tosspayments.com';
const RESERVATION_MS=30*60*1000;
const RETRY_LEASE_MS=15000;
const completedOrderStates=['paid','shipped','delivered'];
const allowedMethods=['카드','간편결제'];

function keysForMode(env,mode) {
  const prefix=mode==='live'?'live':'test';
  const client=env[`TOSS_${prefix.toUpperCase()}_CLIENT_KEY`]||env.TOSS_CLIENT_KEY||'';
  const secret=env[`TOSS_${prefix.toUpperCase()}_SECRET_KEY`]||env.TOSS_SECRET_KEY||'';
  return {client,secret,validClient:new RegExp(`^${prefix}_ck_[A-Za-z0-9_-]{8,}$`).test(client),validSecret:new RegExp(`^${prefix}_sk_[A-Za-z0-9_-]{8,}$`).test(secret)};
}
export function paymentConfiguration(env) {
  const mode=env.PAYMENT_MODE||'test';
  if(mode==='test')return {mode,provider:'test',ready:true,message:'실제 출금 없는 내부 테스트 주문입니다.'};
  if(!['toss_test','live'].includes(mode))return {mode:'disabled',provider:'toss',ready:false,message:'결제 설정을 확인하고 있습니다.'};
  const keys=keysForMode(env,mode),enabled=mode!=='live'||env.LIVE_PAYMENTS_ENABLED==='true';
  const ready=keys.validClient&&keys.validSecret&&enabled;
  return {mode,provider:'toss',ready,...(ready?{clientKey:keys.client}:{}),message:ready?(mode==='live'?'카드·간편결제로 결제합니다.':'토스페이먼츠 테스트 결제입니다. 실제 금액은 청구되지 않습니다.'):'결제 서비스를 준비 중입니다. 관리자에게 문의해 주세요.'};
}
function requireNewPayment(env) {
  const config=paymentConfiguration(env);
  if(config.provider!=='toss'||!config.ready)fail(503,'PAYMENT_NOT_READY','결제 서비스를 준비 중입니다. 잠시 후 이용해 주세요.');
  return config;
}
function paymentKey(value) {
  if(typeof value!=='string'||! /^[A-Za-z0-9_=-]{1,200}$/.test(value))fail(400,'INVALID_PAYMENT_KEY','결제 인증 정보를 확인해 주세요.');
  return value;
}
function providerOrderId(value) {
  if(typeof value!=='string'||! /^[A-Za-z0-9_=-]{6,64}$/.test(value))fail(400,'INVALID_PAYMENT_ORDER','결제 주문 번호를 확인해 주세요.');
  return value;
}
function receiptUrl(value) {
  if(typeof value!=='string'||value.length>2000)return '';
  try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password&&(/(^|\.)tosspayments\.com$/.test(url.hostname)||url.hostname==='pgweb.uplus.co.kr')?url.href:'';}catch{return '';}
}
class ProviderError extends Error {
  constructor(code,status=502){super(code);this.code=code;this.status=status;}
}
async function providerRequest(env,mode,path,method='GET',input=null,idempotencyKey='') {
  const keys=keysForMode(env,mode);
  if(!keys.validSecret)fail(503,'PAYMENT_KEY_UNAVAILABLE','이 결제 환경의 서버 키가 준비되지 않았습니다. 관리자에게 문의해 주세요.');
  const headers={Authorization:`Basic ${btoa(`${keys.secret}:`)}`,'Content-Type':'application/json'};
  if(idempotencyKey)headers['Idempotency-Key']=idempotencyKey;
  let response,data;
  try {
    response=await (env.PAYMENT_FETCH||fetch)(`${API_ORIGIN}${path}`,{method,headers,...(input?{body:JSON.stringify(input)}:{}),signal:AbortSignal.timeout(10000)});
    data=await response.json();
  } catch {throw new ProviderError('PROVIDER_UNAVAILABLE');}
  if(!response.ok)throw new ProviderError(typeof data?.code==='string'&&/^[A-Z0-9_]{1,100}$/.test(data.code)?data.code:'PROVIDER_ERROR',response.status);
  return data;
}
async function rowForOrder(env,id,user,admin=false) {
  const order=await getOrder(env.DB,slug(id),user,admin);
  if(order.paymentMode==='test')fail(409,'TEST_ORDER','내부 테스트 주문은 테스트 주문 기능에서 처리해 주세요.');
  const payment=await env.DB.prepare('SELECT * FROM payment_records WHERE order_id=?').bind(order.id).first();
  if(!payment)fail(409,'PAYMENT_MISSING','결제 기록을 찾을 수 없습니다. 관리자에게 문의해 주세요.');
  return {order,payment};
}
async function rememberError(db,id,code) {
  await db.prepare("UPDATE payment_records SET last_error_code=?,updated_at=? WHERE order_id=? AND status IN ('ready','confirming','expiring','cancelling')").bind(code,Date.now(),id).run();
}
async function review(env,order,code,record) {
  const now=Date.now(),token=crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare("UPDATE payment_records SET status='review',last_error_code=?,operation_token=?,updated_at=? WHERE order_id=? AND status=? AND operation_token IS ?").bind(code,token,now,order.id,record.status,record.operation_token||null),
    env.DB.prepare("UPDATE orders SET status=CASE WHEN status IN ('shipped','delivered') THEN status ELSE 'payment_review' END,updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM payment_records WHERE order_id=? AND operation_token=?)").bind(now,order.id,order.id,token),
  ]);
  fail(409,'PAYMENT_REVIEW','결제 정보를 확인 중입니다. 다시 결제하지 말고 주문 내역 또는 고객센터에서 확인해 주세요.');
}
async function checkCanonical(env,order,record,data,expectedKey) {
  const valid=data&&data.orderId===record.provider_order_id&&data.totalAmount===order.total&&data.currency==='KRW'&&typeof data.paymentKey==='string'&&/^[A-Za-z0-9_=-]{1,200}$/.test(data.paymentKey)&&(!record.payment_key||record.payment_key===data.paymentKey)&&(!expectedKey||expectedKey===data.paymentKey);
  if(!valid)return review(env,order,'PROVIDER_PAYMENT_MISMATCH',record);
  if(data.status==='DONE'&&data.balanceAmount!==order.total)return review(env,order,'PAYMENT_BALANCE_MISMATCH',record);
  if(['DONE','PARTIAL_CANCELED'].includes(data.status)&&!allowedMethods.includes(data.method))return review(env,order,'UNSUPPORTED_PAYMENT_METHOD',record);
  return data;
}
function cartRemoval(db,order,token) {
  return db.prepare("UPDATE carts SET items=(SELECT json_group_array(json_object('productId',json_extract(c.value,'$.productId'),'variantId',json_extract(c.value,'$.variantId'),'quantity',json_extract(c.value,'$.quantity')-COALESCE(oi.quantity,0))) FROM json_each(carts.items) c LEFT JOIN order_items oi ON oi.order_id=? AND oi.variant_id=json_extract(c.value,'$.variantId') WHERE json_extract(c.value,'$.quantity')-COALESCE(oi.quantity,0)>0),updated_at=? WHERE user_id=? AND EXISTS(SELECT 1 FROM payment_records WHERE order_id=? AND operation_token=? AND cart_applied=0)").bind(order.id,Date.now(),order.userId,order.id,token);
}
async function markPaid(env,order,record,data) {
  if(record.stock_released)return review(env,order,'PAID_AFTER_STOCK_RELEASE',record);
  if(!['ready','confirming','expiring'].includes(record.status))return;
  const db=env.DB,token=crypto.randomUUID(),now=Date.now();
  await db.batch([
    db.prepare("UPDATE payment_records SET status='paid',payment_key=?,receipt_url=?,last_error_code='',operation_token=?,updated_at=? WHERE order_id=? AND status=? AND operation_token IS ? AND stock_released=0").bind(data.paymentKey,receiptUrl(data.receipt?.url),token,now,order.id,record.status,record.operation_token||null),
    db.prepare("UPDATE orders SET status='paid',updated_at=? WHERE id=? AND status IN ('awaiting_payment','payment_review') AND EXISTS(SELECT 1 FROM payment_records WHERE order_id=? AND operation_token=?)").bind(now,order.id,order.id,token),
    cartRemoval(db,order,token),
    db.prepare('UPDATE payment_records SET cart_applied=1 WHERE order_id=? AND operation_token=?').bind(order.id,token),
  ]);
}
async function releaseStock(env,order,record,status,lastError='') {
  if(['shipped','delivered'].includes(order.status))return review(env,order,'REFUND_AFTER_SHIPMENT',record);
  const db=env.DB,token=crypto.randomUUID(),now=Date.now();
  const orderStatus=status==='cancelled'?'cancelled':'payment_failed';
  const statements=[
    db.prepare("UPDATE payment_records SET status=?,stock_released=1,operation_token=?,last_error_code=?,updated_at=? WHERE order_id=? AND status=? AND operation_token IS ? AND stock_released=0 AND EXISTS(SELECT 1 FROM orders WHERE id=? AND status NOT IN ('shipped','delivered'))").bind(status,token,lastError,now,order.id,record.status,record.operation_token||null,order.id),
    db.prepare('UPDATE orders SET status=?,cancel_token=?,updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM payment_records WHERE order_id=? AND operation_token=?)').bind(orderStatus,token,now,order.id,order.id,token),
  ];
  for(const item of order.items){
    statements.push(db.prepare('UPDATE variants SET stock=stock+? WHERE id=? AND EXISTS(SELECT 1 FROM payment_records WHERE order_id=? AND operation_token=?)').bind(item.quantity,item.variantId,order.id,token));
    statements.push(db.prepare('UPDATE products SET updated_at=MAX(updated_at+1,?) WHERE id=? AND EXISTS(SELECT 1 FROM payment_records WHERE order_id=? AND operation_token=?)').bind(now,item.productId,order.id,token));
  }
  const result=await db.batch(statements);
  if(!result[0].meta.changes){
    const latest=await getOrder(db,order.id,{id:order.userId});
    if(['shipped','delivered'].includes(latest.status))return review(env,latest,'REFUND_AFTER_SHIPMENT',record);
  }
}
async function applyCanonical(env,order,record,data,expectedKey) {
  await checkCanonical(env,order,record,data,expectedKey);
  if(data.status==='DONE')await markPaid(env,order,record,data);
  else if(data.status==='CANCELED'){
    if(data.balanceAmount!==0)return review(env,order,'CANCEL_BALANCE_MISMATCH',record);
    await releaseStock(env,order,record,'cancelled');
  } else if(['ABORTED','EXPIRED'].includes(data.status))await releaseStock(env,order,record,data.status==='EXPIRED'?'expired':'failed',data.status);
  else if(data.status==='PARTIAL_CANCELED')return review(env,order,'PARTIAL_REFUND_REVIEW',record);
  else if(!['READY','IN_PROGRESS'].includes(data.status))return review(env,order,'UNSUPPORTED_PAYMENT_STATE',record);
  return data;
}
async function canonicalByOrder(env,record) {
  return providerRequest(env,record.mode,`/v1/payments/orders/${encodeURIComponent(record.provider_order_id)}`);
}
function preparationResult(order,record,config,user) {
  if(record.status!=='ready'||record.expires_at<=Date.now())fail(409,'PAYMENT_ALREADY_STARTED','이미 진행되었거나 만료된 결제입니다. 주문 내역에서 확인해 주세요.');
  return {order,payment:{orderId:record.provider_order_id,orderName:(order.items[0]?.name||'루나앤슬립 상품').slice(0,80)+(order.items.length>1?` 외 ${order.items.length-1}건`:''),amount:order.total,customerKey:user.id,clientKey:config.clientKey,mode:record.mode,expiresAt:record.expires_at}};
}
function requireConfirmed(result) {
  if(!completedOrderStates.includes(result.order.status))fail(503,'PAYMENT_CONFIRM_PENDING','결제 완료가 아직 확인되지 않았습니다. 다시 결제하지 말고 주문 내역에서 상태를 확인해 주세요.');
  return result;
}
export async function preparePayment(env,user,input) {
  const config=requireNewPayment(env),db=env.DB;
  if(input.acceptPayment!==true)fail(400,'PAYMENT_CONSENT','주문 내용과 결제 금액에 동의해 주세요.');
  const items=validateItems(input.items);if(!items.length)fail(400,'EMPTY_CART','주문할 상품을 선택해 주세요.');
  const shipping=validateShipping(input.shipping),key=slug(input.idempotencyKey,'주문 요청 ID'),expected=integer(input.expectedTotal,'예상 결제 금액',1,100100000);
  await reconcilePendingPayments(env,null,{limit:1,onlyExpiredReady:true});
  const requestHash=await digest(JSON.stringify({items,shipping,paymentMode:config.mode,expectedTotal:expected}));
  const previous=await db.prepare('SELECT id,request_hash FROM orders WHERE user_id=? AND idempotency_key=?').bind(user.id,key).first();
  if(previous){
    if(previous.request_hash!==requestHash)fail(409,'IDEMPOTENCY_CONFLICT','주문 내용이 변경되었습니다. 주문서를 다시 확인해 주세요.');
    const {order,payment}=await rowForOrder(env,previous.id,user);return preparationResult(order,payment,config,user);
  }
  const pending=await db.prepare("SELECT COUNT(*) n FROM orders WHERE user_id=? AND status IN ('awaiting_payment','payment_review','cancellation_pending')").bind(user.id).first();
  if(pending.n>=5)fail(409,'PENDING_ORDERS','진행 중인 결제가 있습니다. 주문 내역에서 취소하거나 결제 상태를 확인해 주세요.');
  const resolved=[];let subtotal=0;
  for(const item of items){
    const row=await db.prepare('SELECT v.*,p.data,p.status FROM variants v JOIN products p ON p.id=v.product_id WHERE v.id=? AND v.product_id=?').bind(item.variantId,item.productId).first();
    if(!row||row.status!=='active'||!row.active||!Number.isSafeInteger(row.price)||row.price<=0)fail(409,'UNAVAILABLE','판매 준비 중인 상품이 포함되어 있습니다.');
    if(row.stock<item.quantity)fail(409,'OUT_OF_STOCK','상품 재고가 부족합니다.');
    const product=JSON.parse(row.data);subtotal+=row.price*item.quantity;resolved.push({...item,unitPrice:row.price,name:product.name,variantName:row.name,image:variantDisplayImage(product,row)});
  }
  if(!Number.isSafeInteger(subtotal)||subtotal>100000000)fail(400,'TOTAL_LIMIT','주문 금액이 허용 범위를 넘었습니다.');
  const {settings}=await getContent(db),shippingFee=settings.freeShippingThreshold>0&&subtotal>=settings.freeShippingThreshold?0:settings.shippingFee,total=subtotal+shippingFee;
  if(total!==expected)fail(409,'PRICE_CHANGED','가격 또는 배송비가 변경되었습니다. 주문서를 새로고침해 주세요.');
  const id=crypto.randomUUID(),providerId=`LUNA_${id.replaceAll('-','')}`,now=Date.now(),number=`${config.mode==='live'?'L':'P'}${new Date(now).toISOString().slice(0,10).replaceAll('-','')}-${id.slice(0,8).toUpperCase()}`;
  const statements=[db.prepare("INSERT INTO orders (id,number,user_id,idempotency_key,request_hash,status,payment_mode,subtotal,shipping_fee,total,shipping,carrier,tracking_number,created_at,updated_at) VALUES (?,?,?,?,?,'awaiting_payment',?,?,?,?,?,'','',?,?)").bind(id,number,user.id,key,requestHash,config.mode,subtotal,shippingFee,total,JSON.stringify(shipping),now,now)];
  for(const item of resolved){
    statements.push(db.prepare("UPDATE variants SET stock=stock-CASE WHEN price=? AND active=1 AND EXISTS(SELECT 1 FROM products WHERE id=variants.product_id AND status='active') THEN ? ELSE 2147483647 END WHERE id=? AND product_id=?").bind(item.unitPrice,item.quantity,item.variantId,item.productId));
    statements.push(db.prepare('INSERT INTO order_items (id,order_id,product_id,variant_id,name,variant_name,image,quantity,unit_price) VALUES (?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),id,item.productId,item.variantId,item.name,item.variantName,item.image,item.quantity,item.unitPrice));
    statements.push(db.prepare('UPDATE products SET updated_at=MAX(updated_at+1,?) WHERE id=?').bind(now,item.productId));
  }
  statements.push(db.prepare("INSERT INTO payment_records (order_id,provider_order_id,mode,status,expires_at,created_at,updated_at) VALUES (?,?,?,'ready',?,?,?)").bind(id,providerId,config.mode,now+RESERVATION_MS,now,now));
  try{await db.batch(statements);}catch{
    const duplicate=await db.prepare('SELECT id,request_hash FROM orders WHERE user_id=? AND idempotency_key=?').bind(user.id,key).first();
    if(duplicate&&duplicate.request_hash===requestHash){const {order,payment}=await rowForOrder(env,duplicate.id,user);return preparationResult(order,payment,config,user);}
    fail(409,'ORDER_CONFLICT','가격 또는 재고가 변경되었습니다. 주문서를 다시 확인해 주세요.');
  }
  const {order,payment}=await rowForOrder(env,id,user);return preparationResult(order,payment,config,user);
}
export async function confirmPayment(env,user,input) {
  const config=requireNewPayment(env),providerId=providerOrderId(input.orderId),key=paymentKey(input.paymentKey),amount=integer(input.amount,'결제 금액',1,100100000);
  const record=await env.DB.prepare('SELECT * FROM payment_records WHERE provider_order_id=?').bind(providerId).first();
  if(!record)fail(404,'NOT_FOUND','결제 주문을 찾을 수 없습니다.');
  const {order,payment}=await rowForOrder(env,record.order_id,user);
  if(amount!==order.total)fail(409,'PAYMENT_AMOUNT_MISMATCH','결제 금액이 주문 금액과 다릅니다. 결제를 승인하지 않았습니다.');
  if(payment.mode!==config.mode)fail(409,'PAYMENT_MODE_CHANGED','결제 환경이 변경되었습니다. 관리자에게 문의해 주세요.');
  if(payment.payment_key&&payment.payment_key!==key)fail(409,'PAYMENT_KEY_CONFLICT','다른 결제 인증 정보입니다. 주문 내역에서 확인해 주세요.');
  if(completedOrderStates.includes(order.status))return {order};
  if(payment.status==='confirming')return requireConfirmed(await reconcilePayment(env,user,order.id));
  if(payment.status!=='ready')fail(409,'PAYMENT_STATE','현재 결제 상태에서는 승인할 수 없습니다. 주문 내역에서 확인해 주세요.');
  if(payment.expires_at<=Date.now())fail(409,'PAYMENT_EXPIRED','주문서가 만료되었습니다. 주문 내역에서 상태 확인 후 새로 주문해 주세요.');
  let claim;
  try{claim=await env.DB.prepare("UPDATE payment_records SET status='confirming',payment_key=?,updated_at=?,attempted_at=? WHERE order_id=? AND status='ready' AND expires_at>?").bind(key,Date.now(),Date.now(),order.id,Date.now()).run();}
  catch{fail(409,'PAYMENT_KEY_CONFLICT','다른 주문에서 사용한 결제 인증 정보입니다.');}
  if(!claim.meta.changes)return requireConfirmed(await reconcilePayment(env,user,order.id));
  const claimed=await env.DB.prepare('SELECT * FROM payment_records WHERE order_id=?').bind(order.id).first();
  let canonical;
  try{canonical=await providerRequest(env,payment.mode,'/v1/payments/confirm','POST',{paymentKey:key,orderId:providerId,amount:order.total},`confirm_${order.id}`);}
  catch(error){
    if(!(error instanceof ProviderError))throw error;
    await rememberError(env.DB,order.id,error.code);
    try{return requireConfirmed(await reconcilePayment(env,user,order.id));}catch{fail(503,'PAYMENT_CONFIRM_PENDING','결제 결과를 확인 중입니다. 다시 결제하지 말고 주문 내역에서 결제 상태 확인을 눌러 주세요.');}
  }
  try{await applyCanonical(env,order,claimed,canonical,key);}catch(error){
    if(error?.code)throw error;
    fail(503,'PAYMENT_SAVE_PENDING','결제 결과 저장을 확인 중입니다. 다시 결제하지 말고 주문 내역에서 결제 상태 확인을 눌러 주세요.');
  }
  const finalOrder=await getOrder(env.DB,order.id,user);
  if(!completedOrderStates.includes(finalOrder.status))fail(409,'PAYMENT_NOT_COMPLETED','결제가 완료되지 않았습니다. 주문 내역에서 상태를 확인해 주세요.');
  return {order:finalOrder};
}
async function retryConfirmation(env,order,payment) {
  if(payment.status!=='confirming'||!payment.payment_key)return false;
  const config=paymentConfiguration(env),now=Date.now();
  if(!config.ready||config.mode!==payment.mode||payment.expires_at<=now)return false;
  const token=crypto.randomUUID();
  const claim=await env.DB.prepare("UPDATE payment_records SET attempted_at=?,updated_at=?,operation_token=? WHERE order_id=? AND status='confirming' AND attempted_at<=? AND expires_at>?").bind(now,now,token,order.id,now-RETRY_LEASE_MS,now).run();
  if(!claim.meta.changes)return false;
  const claimed=await env.DB.prepare('SELECT * FROM payment_records WHERE order_id=?').bind(order.id).first();
  let canonical;
  try{canonical=await providerRequest(env,payment.mode,'/v1/payments/confirm','POST',{paymentKey:payment.payment_key,orderId:payment.provider_order_id,amount:order.total},`confirm_${order.id}`);}
  catch(error){
    if(!(error instanceof ProviderError))throw error;
    await rememberError(env.DB,order.id,error.code);
    try{canonical=await canonicalByOrder(env,payment);}catch{fail(503,'PAYMENT_RECONCILE_PENDING','이전 승인 요청의 결과를 확인 중입니다. 다시 결제하지 말고 잠시 후 상태를 확인해 주세요.');}
  }
  await applyCanonical(env,order,claimed,canonical,payment.payment_key);
  return true;
}
async function reconcileRow(env,order,payment) {
  if(payment.status==='ready'&&payment.expires_at<=Date.now()){
    await env.DB.prepare("UPDATE payment_records SET status='expiring',updated_at=? WHERE order_id=? AND status='ready' AND expires_at<=?").bind(Date.now(),order.id,Date.now()).run();
    payment=await env.DB.prepare('SELECT * FROM payment_records WHERE order_id=?').bind(order.id).first();
  }
  let canonical;
  try{canonical=await canonicalByOrder(env,payment);}catch(error){
    if(!(error instanceof ProviderError))throw error;
    if(error.code==='NOT_FOUND_PAYMENT'&&payment.status==='expiring'){
      await releaseStock(env,order,payment,'expired','PAYMENT_EXPIRED');return;
    }
    await rememberError(env.DB,order.id,error.code);
    if(error.code==='NOT_FOUND_PAYMENT'&&payment.status==='ready')return;
    if(error.code==='NOT_FOUND_PAYMENT'&&await retryConfirmation(env,order,payment))return;
    fail(503,'PAYMENT_RECONCILE_PENDING','결제사에서 결과를 확인 중입니다. 재고는 보류하고 있으며 잠시 후 다시 확인해 주세요.');
  }
  await applyCanonical(env,order,payment,canonical);
  if(payment.status==='expiring'&&['READY','IN_PROGRESS'].includes(canonical.status))await releaseStock(env,order,payment,'expired','PAYMENT_EXPIRED');
  else if(payment.status==='confirming'&&['READY','IN_PROGRESS'].includes(canonical.status))await retryConfirmation(env,order,payment);
}
export async function reconcilePayment(env,user,id,admin=false) {
  const {order,payment}=await rowForOrder(env,id,user,admin);
  await reconcileRow(env,order,payment);
  if(admin)await auditStatement(env.DB,user,'payment.reconcile',order.id).run();
  return {order:await getOrder(env.DB,order.id,user,admin)};
}
export async function cancelPayment(env,user,id,input={},admin=false) {
  let {order,payment}=await rowForOrder(env,id,user,admin);
  if(order.status==='cancelled')return {order};
  if(['shipped','delivered'].includes(order.status))fail(409,'REFUND_AFTER_SHIPMENT','발송 후 반품·환불은 고객센터에서 확인해야 합니다.');
  const reason=text(input.reason||'구매자 주문 취소','취소 사유',200);
  if(['ready','expiring'].includes(payment.status)){
    await env.DB.prepare("UPDATE payment_records SET status='expiring',refund_reason=?,updated_at=? WHERE order_id=? AND status='ready'").bind(reason,Date.now(),order.id).run();
    ({order,payment}=await rowForOrder(env,id,user,admin));
    if(payment.status==='expiring'){
      let canonical;
      try{canonical=await canonicalByOrder(env,payment);}catch(error){
        if(error instanceof ProviderError&&error.code==='NOT_FOUND_PAYMENT'){
          await releaseStock(env,order,payment,'cancelled');
          if(admin)await auditStatement(env.DB,user,'payment.cancel_pending',id).run();
          return {order:await getOrder(env.DB,id,user,admin)};
        }
        fail(503,'PAYMENT_RECONCILE_PENDING','결제 결과를 먼저 확인해야 합니다. 잠시 후 다시 취소해 주세요.');
      }
      await applyCanonical(env,order,payment,canonical);
      if(['READY','IN_PROGRESS'].includes(canonical.status))await releaseStock(env,order,payment,'cancelled');
      ({order,payment}=await rowForOrder(env,id,user,admin));
      if(order.status==='cancelled')return {order};
    }
  }
  if(payment.status==='confirming'){
    await reconcileRow(env,order,payment);({order,payment}=await rowForOrder(env,id,user,admin));
  }
  if(order.status==='cancelled')return {order};
  if(!['paid','cancellation_pending'].includes(order.status)||!['paid','cancelling'].includes(payment.status))fail(409,'PAYMENT_STATE','결제 상태를 먼저 확인해 주세요.');
  if(payment.status==='paid'){
    const token=crypto.randomUUID(),now=Date.now();
    await env.DB.batch([
      env.DB.prepare("UPDATE orders SET status='cancellation_pending',cancel_token=?,updated_at=? WHERE id=? AND status='paid'").bind(token,now,id),
      env.DB.prepare("UPDATE payment_records SET status='cancelling',refund_reason=?,operation_token=?,updated_at=? WHERE order_id=? AND status='paid' AND EXISTS(SELECT 1 FROM orders WHERE id=? AND cancel_token=? AND status='cancellation_pending')").bind(reason,token,now,id,id,token),
    ]);
    ({order,payment}=await rowForOrder(env,id,user,admin));
  }
  if(payment.status!=='cancelling'||order.status!=='cancellation_pending')fail(409,'ORDER_STATE','배송 또는 결제 상태가 변경되었습니다. 새로고침해 주세요.');
  let canonical;
  try{canonical=await providerRequest(env,payment.mode,`/v1/payments/${encodeURIComponent(payment.payment_key)}/cancel`,'POST',{cancelReason:payment.refund_reason||reason},`refund_${id}`);}
  catch(error){
    if(!(error instanceof ProviderError))throw error;
    await rememberError(env.DB,id,error.code);
    try{await reconcileRow(env,order,payment);}catch{}
    const latest=await getOrder(env.DB,id,user,admin);
    if(latest.status==='cancelled')return {order:latest};
    fail(503,'REFUND_PENDING','환불 결과를 확인 중입니다. 다시 결제하지 말고 주문 상태 확인 또는 환불 재시도를 이용해 주세요.');
  }
  await applyCanonical(env,order,payment,canonical,payment.payment_key);
  const latest=await getOrder(env.DB,id,user,admin);
  if(latest.status!=='cancelled')fail(503,'REFUND_PENDING','환불 결과를 확인 중입니다. 주문 내역에서 상태를 확인해 주세요.');
  if(admin)await auditStatement(env.DB,user,'payment.refund',id).run();
  return {order:latest};
}
export async function handlePaymentWebhook(env,payload) {
  if(payload?.eventType!=='PAYMENT_STATUS_CHANGED')return {ok:true};
  const providerId=payload?.data?.orderId;
  if(typeof providerId!=='string'||!/^LUNA_[a-f0-9]{32}$/.test(providerId))return {ok:true};
  const record=await env.DB.prepare('SELECT * FROM payment_records WHERE provider_order_id=?').bind(providerId).first();
  if(!record)return {ok:true};
  const row=await env.DB.prepare('SELECT user_id FROM orders WHERE id=?').bind(record.order_id).first();
  const order=await getOrder(env.DB,record.order_id,{id:row.user_id});
  await reconcileRow(env,order,record);
  return {ok:true};
}
export async function reconcilePendingPayments(env,admin=null,options={}) {
  const now=Date.now();
  const limit=options.limit===1?1:3;
  const where=options.onlyExpiredReady?"p.status='ready' AND p.expires_at<=?":"((p.status='ready' AND p.expires_at<=?) OR p.status IN ('confirming','expiring','cancelling'))";
  const rows=(await env.DB.prepare(`SELECT p.*,o.user_id FROM payment_records p JOIN orders o ON o.id=p.order_id WHERE ${where} AND p.updated_at<=? ORDER BY p.updated_at LIMIT ${limit}`).bind(now,now-RETRY_LEASE_MS).all()).results;
  const results=[];
  for(const payment of rows){
    const owner={id:payment.user_id};
    try{
      const current=await getOrder(env.DB,payment.order_id,owner);
      if(payment.status==='cancelling')await cancelPayment(env,owner,payment.order_id,{reason:payment.refund_reason||'이전 환불 요청 재확인'});
      else await reconcileRow(env,current,payment);
      const order=await getOrder(env.DB,payment.order_id,owner);
      results.push({orderId:payment.order_id,status:order.status,ok:true});
    }catch(error){results.push({orderId:payment.order_id,ok:false,code:error?.code||'PAYMENT_RECONCILE_PENDING'});}
  }
  if(admin&&rows.length)await auditStatement(env.DB,admin,'payment.reconcile_batch',`${rows.length}`).run();
  return {processed:results.length,resolved:results.filter(r=>r.ok&&!['awaiting_payment','payment_review','cancellation_pending'].includes(r.status)).length,pending:results.filter(r=>!r.ok||['awaiting_payment','payment_review','cancellation_pending'].includes(r.status)).length,results};
}
