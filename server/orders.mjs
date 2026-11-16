import { fail, text, integer, slug, digest } from './security.mjs';
import { getContent, auditStatement, variantDisplayImage } from './catalog.mjs';

export function validateItems(value) {
  if (!Array.isArray(value) || value.length > 30) fail(400,'INVALID_CART','장바구니는 최대 30개 옵션까지 가능합니다.');
  const seen = new Set();
  return value.map(item => {
    const productId = slug(item.productId,'상품 ID'), variantId = slug(item.variantId,'옵션 ID');
    if (seen.has(variantId)) fail(400,'INVALID_CART','중복된 상품 옵션이 있습니다.'); seen.add(variantId);
    return {productId,variantId,quantity:integer(item.quantity,'상품 수량',1,99)};
  }).sort((a,b)=>a.variantId.localeCompare(b.variantId));
}
export function validateShipping(value) {
  if (!value || typeof value !== 'object') fail(400,'INVALID_SHIPPING','배송지를 입력해 주세요.');
  const phone=text(value.phone,'연락처',20), postcode=text(value.postcode,'우편번호',5);
  if (!/^[0-9+() -]{8,20}$/.test(phone) || !/^\d{5}$/.test(postcode)) fail(400,'INVALID_SHIPPING','연락처와 우편번호를 확인해 주세요.');
  return {name:text(value.name,'받는 분',60),phone,postcode,address:text(value.address,'기본 주소',250),addressDetail:text(value.addressDetail || '', '상세 주소',200,0),memo:text(value.memo || '', '배송 메모',300,0)};
}
function hydrateOrder(row, items, payment) {
  return {id:row.id,number:row.number,userId:row.user_id,status:row.status,paymentMode:row.payment_mode,total:row.total,subtotal:row.subtotal,shippingFee:row.shipping_fee,shipping:JSON.parse(row.shipping),tracking:{carrier:row.carrier,number:row.tracking_number},createdAt:row.created_at,updatedAt:row.updated_at,items:items.map(i=>({productId:i.product_id,variantId:i.variant_id,name:i.name,variantName:i.variant_name,image:i.image,quantity:i.quantity,unitPrice:i.unit_price})),...(payment?{payment:{status:payment.status,orderId:payment.provider_order_id,expiresAt:payment.expires_at,lastErrorCode:payment.last_error_code,receiptUrl:payment.receipt_url}}:{})};
}
export async function getOrder(db,id,user,admin=false) {
  const row = await db.prepare(`SELECT * FROM orders WHERE id=?${admin?'':' AND user_id=?'}`).bind(...(admin?[id]:[id,user.id])).first();
  if (!row) fail(404,'NOT_FOUND','주문을 찾을 수 없습니다.');
  return hydrateOrder(row,(await db.prepare('SELECT * FROM order_items WHERE order_id=? ORDER BY rowid').bind(id).all()).results,row.payment_mode==='test'?null:await db.prepare('SELECT * FROM payment_records WHERE order_id=?').bind(id).first());
}
export async function listOrders(db,user,admin=false) {
  const query = db.prepare(`SELECT * FROM orders ${admin?'':'WHERE user_id=?'} ORDER BY created_at DESC LIMIT ${admin?200:100}`);
  const rows = (await (admin?query:query.bind(user.id)).all()).results;
  return Promise.all(rows.map(async row=>hydrateOrder(row,(await db.prepare('SELECT * FROM order_items WHERE order_id=? ORDER BY rowid').bind(row.id).all()).results,row.payment_mode==='test'?null:await db.prepare('SELECT * FROM payment_records WHERE order_id=?').bind(row.id).first())));
}
export async function createOrder(db,user,input) {
  if (input.acceptTest !== true) fail(400,'TEST_ACK_REQUIRED','실제 결제가 없는 테스트 주문임을 확인해 주세요.');
  const items = validateItems(input.items); if (!items.length) fail(400,'EMPTY_CART','주문할 상품을 선택해 주세요.');
  const shipping = validateShipping(input.shipping), key = slug(input.idempotencyKey,'주문 요청 ID');
  const requestHash = await digest(JSON.stringify({items,shipping,acceptTest:true}));
  const previous = await db.prepare('SELECT id,request_hash FROM orders WHERE user_id=? AND idempotency_key=?').bind(user.id,key).first();
  if (previous) { if (previous.request_hash !== requestHash) fail(409,'IDEMPOTENCY_CONFLICT','주문 요청이 변경되었습니다. 다시 시도해 주세요.'); return getOrder(db,previous.id,user); }
  const resolved = []; let subtotal=0;
  for (const item of items) {
    const row=await db.prepare('SELECT v.*,p.data,p.status FROM variants v JOIN products p ON p.id=v.product_id WHERE v.id=? AND v.product_id=?').bind(item.variantId,item.productId).first();
    if (!row || row.status!=='active' || !row.active || row.price===null) fail(409,'UNAVAILABLE','판매 준비 중인 상품이 포함되어 있습니다.');
    if (row.stock<item.quantity) fail(409,'OUT_OF_STOCK','상품 재고가 부족합니다. 수량을 확인해 주세요.');
    subtotal += row.price*item.quantity; const product=JSON.parse(row.data);
    resolved.push({...item,unitPrice:row.price,name:product.name,variantName:row.name,image:variantDisplayImage(product,row)});
  }
  if (!Number.isSafeInteger(subtotal) || subtotal>100000000) fail(400,'TOTAL_LIMIT','주문 금액이 허용 범위를 넘었습니다.');
  const {settings}=await getContent(db); const shippingFee=settings.freeShippingThreshold>0&&subtotal>=settings.freeShippingThreshold?0:settings.shippingFee;
  if(input.expectedTotal!==undefined&&integer(input.expectedTotal,'예상 결제 금액',1,100100000)!==subtotal+shippingFee)fail(409,'PRICE_CHANGED','상품 가격 또는 배송비가 변경되었습니다. 주문서를 새로고침하고 금액을 확인해 주세요.');
  const id=crypto.randomUUID(),now=Date.now(), number=`T${new Date(now).toISOString().slice(0,10).replaceAll('-','')}-${id.slice(0,8).toUpperCase()}`;
  const statements=[db.prepare('INSERT INTO orders (id,number,user_id,idempotency_key,request_hash,status,payment_mode,subtotal,shipping_fee,total,shipping,carrier,tracking_number,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,\'\',\'\',?,?)').bind(id,number,user.id,key,requestHash,'test_paid','test',subtotal,shippingFee,subtotal+shippingFee,JSON.stringify(shipping),now,now)];
  for (const item of resolved) {
    statements.push(db.prepare("UPDATE variants SET stock=stock-CASE WHEN price=? AND active=1 AND EXISTS(SELECT 1 FROM products WHERE id=variants.product_id AND status='active') THEN ? ELSE 2147483647 END WHERE id=? AND product_id=?").bind(item.unitPrice,item.quantity,item.variantId,item.productId));
    statements.push(db.prepare('INSERT INTO order_items (id,order_id,product_id,variant_id,name,variant_name,image,quantity,unit_price) VALUES (?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),id,item.productId,item.variantId,item.name,item.variantName,item.image,item.quantity,item.unitPrice));
    statements.push(db.prepare('UPDATE products SET updated_at=MAX(updated_at+1,?) WHERE id=?').bind(now,item.productId));
  }
  statements.push(db.prepare("UPDATE carts SET items=(SELECT json_group_array(json_object('productId',json_extract(c.value,'$.productId'),'variantId',json_extract(c.value,'$.variantId'),'quantity',json_extract(c.value,'$.quantity')-COALESCE(oi.quantity,0))) FROM json_each(carts.items) c LEFT JOIN order_items oi ON oi.order_id=? AND oi.variant_id=json_extract(c.value,'$.variantId') WHERE json_extract(c.value,'$.quantity')-COALESCE(oi.quantity,0)>0),updated_at=? WHERE user_id=?").bind(id,now,user.id));
  try { await db.batch(statements); }
  catch {
    const duplicate=await db.prepare('SELECT id,request_hash FROM orders WHERE user_id=? AND idempotency_key=?').bind(user.id,key).first();
    if (duplicate && duplicate.request_hash===requestHash) return getOrder(db,duplicate.id,user);
    fail(409,'ORDER_CONFLICT','가격 또는 재고가 변경되었습니다. 장바구니를 확인하고 다시 시도해 주세요.');
  }
  return getOrder(db,id,user);
}
export async function changeOrder(db,user,id,input,admin=false) {
  const current=await getOrder(db,id,user,admin), target=input.status;
  if (current.status===target) return current;
  const allowed = target==='cancelled' && current.status==='test_paid' || admin && target==='shipped' && ['test_paid','paid'].includes(current.status) || admin && target==='delivered' && current.status==='shipped';
  if (!allowed) fail(409,'ORDER_STATE','현재 주문 상태에서는 변경할 수 없습니다.');
  if(current.paymentMode!=='test'&&['shipped','delivered'].includes(target)&&current.payment?.status!=='paid')fail(409,'PAYMENT_REVIEW','결제 확인이 끝난 주문만 배송 처리할 수 있습니다.');
  const now=Date.now(),token=crypto.randomUUID();let statements=[];
  if (target==='cancelled') {
    statements.push(db.prepare("UPDATE orders SET status='cancelled',cancel_token=?,updated_at=? WHERE id=? AND status='test_paid'").bind(token,now,id));
    for(const item of current.items) {
      statements.push(db.prepare("UPDATE variants SET stock=stock+? WHERE id=? AND EXISTS(SELECT 1 FROM orders WHERE id=? AND cancel_token=?)").bind(item.quantity,item.variantId,id,token));
      statements.push(db.prepare('UPDATE products SET updated_at=MAX(updated_at+1,?) WHERE id=? AND EXISTS(SELECT 1 FROM orders WHERE id=? AND cancel_token=?)').bind(now,item.productId,id,token));
    }
  } else {
    const carrier=target==='shipped'?text(input.carrier,'택배사',60):current.tracking.carrier;
    const tracking=target==='shipped'?text(input.trackingNumber,'송장 번호',80):current.tracking.number;
    statements.push(db.prepare("UPDATE orders SET status=?,carrier=?,tracking_number=?,updated_at=? WHERE id=? AND status=? AND (payment_mode='test' OR EXISTS(SELECT 1 FROM payment_records WHERE order_id=orders.id AND status='paid' AND stock_released=0))").bind(target,carrier,tracking,now,id,current.status));
  }
  if (admin) statements.push(auditStatement(db,user,`order.${target}`,id));
  const result=await db.batch(statements);
  if (!result[0].meta.changes) { const latest=await getOrder(db,id,user,admin);if(latest.status===target)return latest;fail(409,'ORDER_STATE','주문 상태가 변경되었습니다. 새로고침해 주세요.'); }
  return getOrder(db,id,user,admin);
}
