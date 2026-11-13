import { ApiError, fail, text, slug, email, password, passwordInput, passwordHash, verifyPassword, digest, equal, randomToken, readSessionToken, sessionCookie, assertSameOrigin, body, rateLimit } from './security.mjs';
import { getContent, getProducts, seedCatalog, saveProduct, saveContent, auditStatement } from './catalog.mjs';
import { validateItems, createOrder, getOrder, listOrders, changeOrder } from './orders.mjs';
import { sanitizeDetailHtml, detailDocument } from './detail-html.mjs';
import { paymentConfiguration, preparePayment, confirmPayment, cancelPayment, reconcilePayment, reconcilePendingPayments, handlePaymentWebhook } from './payments.mjs';
import { emailConfiguration, checkEmail, sendEmailCode, verifyEmailCode, registerEmailAccount } from './email-auth.mjs';
import { socialConfiguration, handleSocialAuth } from './social-auth.mjs';
import { contentExport } from './content-export.mjs';

const responseHeaders = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'};
function json(value,status=200,headers={}) { return new Response(JSON.stringify(value),{status,headers:{...responseHeaders,...headers}}); }
function userPublic(user) { return {id:user.id,email:user.email,name:user.name,role:user.role,mustChangePassword:!!user.force_password_change,authMethod:user.auth_method||'email'}; }
async function currentUser(request,db) {
  const token=readSessionToken(request); if (!token)return null;
  const user=await db.prepare('SELECT u.id,u.email,u.name,u.role,u.force_password_change,u.auth_method FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?').bind(await digest(token),Date.now()).first();
  return user ? userPublic(user) : null;
}
async function requireUser(request,db,admin=false,allowPasswordChange=false) { const user=await currentUser(request,db); if(!user)fail(401,'LOGIN_REQUIRED','로그인 후 이용해 주세요.');if(admin&&user.role!=='admin')fail(403,'ADMIN_REQUIRED','관리자만 이용할 수 있습니다.');if(user.mustChangePassword&&!allowPasswordChange)fail(403,'PASSWORD_CHANGE_REQUIRED','초기 비밀번호를 변경한 뒤 이용해 주세요.');return user; }
async function newSession(request,db,user) {
  const token=randomToken(),now=Date.now();
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at<=?').bind(now),
    db.prepare('DELETE FROM rate_limits WHERE reset_at<?').bind(now-86400000),
    db.prepare('DELETE FROM sessions WHERE token_hash IN (SELECT token_hash FROM sessions WHERE user_id=? ORDER BY created_at DESC LIMIT -1 OFFSET 9)').bind(user.id),
    db.prepare('INSERT INTO sessions (token_hash,user_id,expires_at,created_at) VALUES (?,?,?,?)').bind(await digest(token),user.id,now+604800000,now),
  ]);
  return json({user:userPublic(user)},200,{'Set-Cookie':sessionCookie(request,token)});
}
async function auth(request,env,path) {
  const db=env.DB,input=await body(request,12000);
  if(path==='/api/auth/email/check')return json(await checkEmail(request,env,input));
  if(path==='/api/auth/email/send')return json(await sendEmailCode(request,env,input));
  if(path==='/api/auth/email/verify')return json(await verifyEmailCode(request,env,input));
  if(path==='/api/auth/logout') {
    const token=readSessionToken(request);if(token)await db.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await digest(token)).run();
    return json({ok:true},200,{'Set-Cookie':sessionCookie(request,'',0)});
  }
  if(path==='/api/auth/password') {
    const user=await requireUser(request,db,false,true);await rateLimit(db,request,env.AUTH_SECRET,'password',6,900000,user.id);
    if(user.authMethod!=='email')fail(409,'SOCIAL_ACCOUNT','간편 로그인 계정의 비밀번호는 해당 서비스에서 관리해 주세요.');
    const row=await db.prepare('SELECT password_hash FROM users WHERE id=?').bind(user.id).first();
    const old=passwordInput(input.currentPassword,'현재 비밀번호');
    if(!await verifyPassword(old,row.password_hash,env.AUTH_SECRET))fail(400,'BAD_PASSWORD','현재 비밀번호를 확인해 주세요.');
    const next=password(input.newPassword);if(equal(old,next))fail(400,'PASSWORD_UNCHANGED','새 비밀번호는 현재 비밀번호와 다르게 입력해 주세요.');
    const hash=await passwordHash(next,env.AUTH_SECRET);
    await db.batch([db.prepare('UPDATE users SET password_hash=?,force_password_change=0 WHERE id=?').bind(hash,user.id),db.prepare('DELETE FROM sessions WHERE user_id=?').bind(user.id)]);
    return json({ok:true},200,{'Set-Cookie':sessionCookie(request,'',0)});
  }
  const mail=email(input.email);
  await rateLimit(db,request,env.AUTH_SECRET,'auth-ip',30,900000);
  await rateLimit(db,request,env.AUTH_SECRET,'auth-email',10,900000,mail);
  if(path==='/api/auth/register') {
    const user=await registerEmailAccount(env,input);
    return newSession(request,db,user);
  }
  if(path==='/api/auth/login') {
    const value=passwordInput(input.password);
    const user=await db.prepare('SELECT * FROM users WHERE email=?').bind(mail).first();
    const hash=user?.password_hash || 'pbkdf2$100000$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000';
    if(!await verifyPassword(value,hash,env.AUTH_SECRET)||!user)fail(401,'BAD_CREDENTIALS','이메일 또는 비밀번호를 확인해 주세요.');
    return newSession(request,db,user);
  }
  fail(404,'NOT_FOUND','요청한 기능을 찾을 수 없습니다.');
}
async function bootstrap(request,env) {
  const db=env.DB;await rateLimit(db,request,env.AUTH_SECRET,'bootstrap',5,3600000);
  const input=await body(request,12000),secret=env.ADMIN_BOOTSTRAP_TOKEN;
  if(typeof secret!=='string'||secret.length<32||typeof input.setupToken!=='string'||!equal(input.setupToken,secret))fail(403,'SETUP_DENIED','관리자 설정 키를 확인해 주세요.');
  if(await db.prepare("SELECT key FROM settings WHERE key='admin_bootstrapped'").first())fail(409,'ALREADY_INITIALIZED','최초 관리자 설정이 이미 완료되었습니다.');
  const user={id:crypto.randomUUID(),email:email(input.email),name:text(input.name,'관리자 이름',60),role:'admin',force_password_change:input.forcePasswordChange===true?1:0},now=Date.now();
  const hash=await passwordHash(password(input.password),env.AUTH_SECRET);
  try{await db.batch([
    db.prepare("INSERT INTO settings (key,value,revision) VALUES ('admin_bootstrapped','true',1)"),
    db.prepare('INSERT INTO users (id,email,name,password_hash,role,created_at,terms_accepted_at,force_password_change) VALUES (?,?,?,?,?,?,?,?)').bind(user.id,user.email,user.name,hash,'admin',now,now,user.force_password_change),
    auditStatement(db,user,'admin.bootstrap',user.id),
  ]);}catch{fail(409,'SETUP_CONFLICT','관리자 설정이 완료되었거나 사용 중인 이메일입니다.');}
  await seedCatalog(db);
  return newSession(request,db,user);
}
async function upload(request,env,user) {
  if(!env.BUCKET)fail(503,'UPLOAD_UNAVAILABLE','이미지 저장소를 준비 중입니다.');
  if(Number(request.headers.get('content-length')||0)>5*1024*1024+20000)fail(413,'TOO_LARGE','이미지는 5MB 이하로 올려 주세요.');
  const reader=request.body?.getReader();if(!reader)fail(400,'INVALID_FILE','이미지를 선택해 주세요.');let size=0;const chunks=[];
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>5*1024*1024+20000){await reader.cancel();fail(413,'TOO_LARGE','이미지는 5MB 이하로 올려 주세요.');}chunks.push(value);}
  const raw=new Uint8Array(size);let offset=0;for(const part of chunks){raw.set(part,offset);offset+=part.length;}
  let form;try{form=await new Response(raw,{headers:{'Content-Type':request.headers.get('content-type')||''}}).formData();}catch{fail(400,'INVALID_FILE','파일 형식을 확인해 주세요.');}
  const file=form.get('file');if(!file||typeof file.arrayBuffer!=='function'||file.size>5*1024*1024||file.size<12)fail(400,'INVALID_FILE','JPEG, PNG, WebP 이미지를 선택해 주세요.');
  const bytes=new Uint8Array(await file.arrayBuffer());let type,extension;
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255){type='image/jpeg';extension='jpg';}
  else if([137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b)){type='image/png';extension='png';}
  else if(new TextDecoder().decode(bytes.slice(0,4))==='RIFF'&&new TextDecoder().decode(bytes.slice(8,12))==='WEBP'){type='image/webp';extension='webp';}
  else fail(400,'INVALID_FILE','JPEG, PNG, WebP 형식만 올릴 수 있습니다.');
  if(file.type&&file.type!==type)fail(400,'INVALID_FILE','파일 확장자와 실제 형식이 다릅니다.');
  const key=`${crypto.randomUUID()}.${extension}`;
  await env.BUCKET.put(`media/${key}`,bytes,{httpMetadata:{contentType:type},customMetadata:{uploader:user.id}});
  await auditStatement(env.DB,user,'media.upload',key).run();
  return json({url:`/api/media/${key}`,width:null,height:null},201);
}
async function media(request,env,key) {
  if(!/^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(key)||!env.BUCKET)fail(404,'NOT_FOUND','이미지를 찾을 수 없습니다.');
  let object;
  try{object=await (request.method==='HEAD'?env.BUCKET.head(`media/${key}`):env.BUCKET.get(`media/${key}`));}
  catch(error){console.error('이미지 저장소 조회 실패',error?.name||'Error');fail(503,'MEDIA_UNAVAILABLE','이미지를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');}
  if(!object)fail(404,'NOT_FOUND','이미지를 찾을 수 없습니다.');
  return new Response(request.method==='HEAD'?null:object.body,{headers:{'Content-Type':object.httpMetadata?.contentType||'application/octet-stream','Cache-Control':'public,max-age=31536000,immutable','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
}
function inquiryRow(row) {return {id:row.id,subject:row.subject,message:row.message,status:row.status,reply:row.reply,createdAt:row.created_at,updatedAt:row.updated_at,...(row.user_email?{userEmail:row.user_email,userName:row.user_name}:{})};}
async function inquiries(request,env,user,path,admin) {
  const db=env.DB;
  if(request.method==='GET') {
    const sql=admin?'SELECT i.*,u.email user_email,u.name user_name FROM inquiries i JOIN users u ON u.id=i.user_id ORDER BY i.created_at DESC LIMIT 100':'SELECT * FROM inquiries WHERE user_id=? ORDER BY created_at DESC LIMIT 100';
    const statement=db.prepare(sql);return json({inquiries:(await (admin?statement:statement.bind(user.id)).all()).results.map(inquiryRow)});
  }
  const input=await body(request,12000),now=Date.now();
  if(admin) {
    const id=slug(path.split('/').pop()),reply=text(input.reply,'답변',5000);
    const result=await db.batch([db.prepare("UPDATE inquiries SET reply=?,status='answered',updated_at=? WHERE id=?").bind(reply,now,id),auditStatement(db,user,'inquiry.reply',id)]);
    if(!result[0].meta.changes)fail(404,'NOT_FOUND','문의를 찾을 수 없습니다.');
    return json({inquiry:inquiryRow(await db.prepare('SELECT * FROM inquiries WHERE id=?').bind(id).first())});
  }
  const id=crypto.randomUUID(),subject=text(input.subject,'문의 제목',150),message=text(input.message,'문의 내용',5000);
  await db.prepare("INSERT INTO inquiries (id,user_id,subject,message,status,reply,created_at,updated_at) VALUES (?,?,?,?,'open','',?,?)").bind(id,user.id,subject,message,now,now).run();
  return json({inquiry:{id,subject,message,status:'open',reply:'',createdAt:now,updatedAt:now}},201);
}
async function admin(request,env,path) {
  const db=env.DB,user=await requireUser(request,db,true),method=request.method;
  if(path==='/api/admin/content-export'&&method==='GET'){await rateLimit(db,request,env.AUTH_SECRET,'content-export',3,900000,user.id);const response=await contentExport(request,env);await auditStatement(db,user,'content.export','catalog-and-design').run();return response;}
  if(method!=='GET')await rateLimit(db,request,env.AUTH_SECRET,path==='/api/admin/media'?'admin-media':'admin-write',path==='/api/admin/media'?120:90,60000,user.id);
  if(path==='/api/admin/seed'&&method==='POST'){await body(request,1000);const created=await seedCatalog(db);await auditStatement(db,user,'catalog.seed','catalog').run();return json({ok:true,created});}
  if(path==='/api/admin/dashboard'&&method==='GET') {
    const productCount=(await db.prepare('SELECT COUNT(*) total FROM products').first()).total;
    const orderCount=(await db.prepare('SELECT COUNT(*) total FROM orders').first()).total;
    const testRevenue=(await db.prepare("SELECT COALESCE(SUM(total),0) total FROM orders WHERE payment_mode IN ('test','toss_test') AND status IN ('test_paid','paid','shipped','delivered')").first()).total;
    const liveRevenue=(await db.prepare("SELECT COALESCE(SUM(total),0) total FROM orders WHERE payment_mode='live' AND status IN ('paid','shipped','delivered')").first()).total;
    const pendingShipmentCount=(await db.prepare("SELECT COUNT(*) total FROM orders WHERE status IN ('test_paid','paid')").first()).total;
    const paymentReviewCount=(await db.prepare("SELECT COUNT(*) total FROM orders WHERE status IN ('awaiting_payment','payment_review','cancellation_pending')").first()).total;
    return json({productCount,orderCount,testRevenue,liveRevenue,pendingShipmentCount,paymentReviewCount,payment:paymentConfiguration(env)});
  }
  if(path==='/api/admin/products'&&method==='GET')return json({products:await getProducts(db,true)});
  if(path==='/api/admin/products'&&method==='POST')return json({product:await saveProduct(db,user,await body(request,800000),null,true)},201);
  if(/^\/api\/admin\/products\/[^/]+$/.test(path)&&method==='PUT')return json({product:await saveProduct(db,user,await body(request,800000),slug(path.split('/').pop()),false)});
  if(path==='/api/admin/detail-html/preview'&&method==='POST'){const input=await body(request,800000);return json(sanitizeDetailHtml(input.html,input.assets));}
  if(path==='/api/admin/content'&&method==='GET'){const content=await getContent(db);return json({...content,settings:{...content.settings,paymentMode:paymentConfiguration(env).mode}});}
  if(path==='/api/admin/content'&&method==='PUT')return json(await saveContent(db,user,await body(request)));
  if(path==='/api/admin/orders'&&method==='GET')return json({orders:await listOrders(db,user,true)});
  if(/^\/api\/admin\/orders\/[^/]+$/.test(path)&&method==='PUT'){
    const id=slug(path.split('/').pop()),input=await body(request,3000),order=await getOrder(db,id,user,true);
    if(input.status==='cancelled'&&order.paymentMode!=='test')return json(await cancelPayment(env,user,id,{reason:input.reason||'관리자 주문 취소'},true));
    return json({order:await changeOrder(db,user,id,input,true)});
  }
  if(/^\/api\/admin\/orders\/[^/]+\/reconcile$/.test(path)&&method==='POST'){await body(request,1000);await rateLimit(db,request,env.AUTH_SECRET,'admin-reconcile',20,60000,user.id);return json(await reconcilePayment(env,user,slug(path.split('/')[4]),true));}
  if(path==='/api/admin/payments/reconcile'&&method==='POST'){await body(request,1000);await rateLimit(db,request,env.AUTH_SECRET,'admin-reconcile-batch',6,60000,user.id);return json(await reconcilePendingPayments(env,user));}
  if(path==='/api/admin/media'&&method==='POST')return upload(request,env,user);
  if(path==='/api/admin/audit'&&method==='GET')return json({entries:(await db.prepare('SELECT actor_id actorId,action,target,created_at createdAt FROM audit ORDER BY created_at DESC LIMIT 100').all()).results});
  if(path==='/api/admin/inquiries'&&method==='GET'||/^\/api\/admin\/inquiries\/[^/]+$/.test(path)&&method==='PUT')return inquiries(request,env,user,path,true);
  fail(404,'NOT_FOUND','관리 기능을 찾을 수 없습니다.');
}
export async function handleRequest(request,env) {
  try {
    const url=new URL(request.url),path=url.pathname.replace(/\/$/,'') || '/',method=request.method;
    if(!env.DB)fail(503,'DATABASE_UNAVAILABLE','상점 데이터베이스를 준비 중입니다.');
    if(path==='/api/payments/webhook'&&method==='POST'){await rateLimit(env.DB,request,env.AUTH_SECRET,'payment-webhook',60,60000);await handlePaymentWebhook(env,await body(request,30000));return json({ok:true});}
    if(!['GET','HEAD'].includes(method))assertSameOrigin(request);
    if(path.startsWith('/api/media/')&&['GET','HEAD'].includes(method))return await media(request,env,path.slice(11));
    if(/^\/api\/products\/[^/]+\/detail$/.test(path)&&['GET','HEAD'].includes(method)) {
      const row=await env.DB.prepare("SELECT data FROM products WHERE id=? AND status='active'").bind(slug(path.split('/')[3])).first();
      const source=row?JSON.parse(row.data).detailHtml:'';if(!source)fail(404,'NOT_FOUND','HTML 상세페이지를 찾을 수 없습니다.');
      const detail=sanitizeDetailHtml(source);
      return new Response(method==='HEAD'?null:detailDocument(detail.html),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-same-origin"}});
    }
    if(path==='/api/health'&&method==='GET'){await env.DB.prepare('SELECT 1 AS ok').first();return json({ok:true,paymentMode:paymentConfiguration(env).mode,sourceRevision:/^[a-f0-9]{40}$/.test(env.SOURCE_REVISION || '')?env.SOURCE_REVISION:null});}
    if(path==='/api/payments/config'&&method==='GET')return json(paymentConfiguration(env));
    if(path==='/api/auth/options'&&method==='GET')return json({emailVerification:emailConfiguration(env),providers:socialConfiguration(env)});
    if(path==='/api/storefront'&&method==='GET'){const {site,settings}=await getContent(env.DB),payment=paymentConfiguration(env);return json({products:await getProducts(env.DB),site,settings:{...settings,paymentMode:payment.mode},payment});}
    if(path==='/api/session'&&method==='GET')return json({user:await currentUser(request,env.DB)});
    if(path==='/api/admin/status'&&method==='GET')return json({initialized:!!await env.DB.prepare("SELECT key FROM settings WHERE key='admin_bootstrapped'").first()});
    if(path==='/api/admin/bootstrap'&&method==='POST')return await bootstrap(request,env);
    if(path.startsWith('/api/auth/social/')){const result=await handleSocialAuth(request,env,path,{currentUser,newSession});if(result)return result;}
    if(path.startsWith('/api/auth/')&&method==='POST')return await auth(request,env,path);
    if(path.startsWith('/api/admin/'))return await admin(request,env,path);
    const user=await requireUser(request,env.DB);
    if(!['GET','HEAD'].includes(method))await rateLimit(env.DB,request,env.AUTH_SECRET,'customer-write',30,60000,user.id);
    if(path==='/api/account'&&method==='PATCH'){const input=await body(request,2000);const name=text(input.name,'이름',60);await env.DB.prepare('UPDATE users SET name=? WHERE id=?').bind(name,user.id).run();return json({user:{...user,name}});}
    if(path==='/api/cart'&&method==='GET'){const row=await env.DB.prepare('SELECT items FROM carts WHERE user_id=?').bind(user.id).first();return json({items:row?JSON.parse(row.items):[]});}
    if(path==='/api/cart'&&method==='PUT') {
      const items=validateItems((await body(request,20000)).items);
      for(const item of items)if(!await env.DB.prepare("SELECT v.id FROM variants v JOIN products p ON p.id=v.product_id WHERE v.id=? AND v.product_id=? AND v.active=1 AND p.status='active'").bind(item.variantId,item.productId).first())fail(409,'UNAVAILABLE','선택한 옵션을 판매하지 않습니다.');
      await env.DB.prepare('INSERT INTO carts (user_id,items,updated_at) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET items=excluded.items,updated_at=excluded.updated_at').bind(user.id,JSON.stringify(items),Date.now()).run();return json({items});
    }
    if(path==='/api/payments/prepare'&&method==='POST'){await rateLimit(env.DB,request,env.AUTH_SECRET,'payment-prepare',10,60000,user.id);return json(await preparePayment(env,user,await body(request,30000)),201);}
    if(path==='/api/payments/confirm'&&method==='POST'){await rateLimit(env.DB,request,env.AUTH_SECRET,'payment-confirm',20,60000,user.id);return json(await confirmPayment(env,user,await body(request,3000)));}
    if(path==='/api/orders'&&method==='POST'){if(paymentConfiguration(env).mode!=='test')fail(409,'TEST_MODE_DISABLED','현재 상점은 내부 테스트 주문을 받지 않습니다. 결제창을 이용해 주세요.');await rateLimit(env.DB,request,env.AUTH_SECRET,'orders',10,60000,user.id);return json({order:await createOrder(env.DB,user,await body(request,30000))},201);}
    if(path==='/api/orders'&&method==='GET')return json({orders:await listOrders(env.DB,user)});
    if(/^\/api\/orders\/[^/]+$/.test(path)&&method==='GET')return json({order:await getOrder(env.DB,slug(path.split('/').pop()),user)});
    if(/^\/api\/orders\/[^/]+\/cancel$/.test(path)&&method==='POST'){const input=await body(request,3000),id=slug(path.split('/')[3]),order=await getOrder(env.DB,id,user);return order.paymentMode==='test'?json({order:await changeOrder(env.DB,user,id,{status:'cancelled'})}):json(await cancelPayment(env,user,id,input));}
    if(/^\/api\/orders\/[^/]+\/reconcile$/.test(path)&&method==='POST'){await body(request,1000);await rateLimit(env.DB,request,env.AUTH_SECRET,'payment-reconcile',20,60000,user.id);return json(await reconcilePayment(env,user,slug(path.split('/')[3])));}
    if(path==='/api/inquiries'&&['GET','POST'].includes(method)){if(method==='POST')await rateLimit(env.DB,request,env.AUTH_SECRET,'inquiry',5,3600000,user.id);return await inquiries(request,env,user,path,false);}
    fail(404,'NOT_FOUND','요청한 기능을 찾을 수 없습니다.');
  } catch(error) {
    if(error instanceof ApiError)return json({error:{code:error.code,message:error.message}},error.status,error.status===429?{'Retry-After':'60'}:{});
    console.error('상점 요청 처리 실패',error?.name || 'Error');
    return json({error:{code:'SERVER_ERROR',message:'요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.'}},500);
  }
}
