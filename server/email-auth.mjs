import { fail, email, text, password, passwordHash, digest, equal, randomToken, rateLimit } from './security.mjs';

const CODE_TTL = 600000;
const PROOF_TTL = 600000;
const encoder = new TextEncoder();
export function emailConfiguration(env) {
  const ready = typeof env.RESEND_API_KEY === 'string' && env.RESEND_API_KEY.length > 10 && typeof env.AUTH_EMAIL_FROM === 'string' && /^[^\r\n]+@[^\r\n]+$/.test(env.AUTH_EMAIL_FROM);
  return { ready, message: ready ? '' : '이메일 인증 서비스를 준비 중입니다. 기존 회원은 로그인할 수 있어요.' };
}
async function keyedHash(secret, value) {
  if (typeof secret !== 'string' || secret.length < 32) fail(503, 'AUTH_UNAVAILABLE', '서버 인증 설정을 준비 중입니다.');
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), {name:'HMAC',hash:'SHA-256'}, false, ['sign']);
  const bytes = await crypto.subtle.sign('HMAC', key, encoder.encode(value));
  return [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, '0')).join('');
}
async function globalLimit(env, action, identity, limit, duration) {
  const now = Date.now(), key = await keyedHash(env.AUTH_SECRET, `email-limit:${action}:${identity}`);
  const row = await env.DB.prepare('INSERT INTO rate_limits (key,count,reset_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN reset_at<=? THEN 1 ELSE count+1 END,reset_at=CASE WHEN reset_at<=? THEN ? ELSE reset_at END RETURNING count').bind(key,now+duration,now,now,now+duration).first();
  if (row.count > limit) fail(429, 'RATE_LIMIT', '인증 요청이 많아요. 잠시 후 다시 시도해 주세요.');
}
export async function checkEmail(request, env, input) {
  const mail = email(input.email);
  await rateLimit(env.DB,request,env.AUTH_SECRET,'email-check',20,60000);
  const existing = await env.DB.prepare('SELECT id FROM users WHERE email=?').bind(mail).first();
  return {available:!existing,message:existing?'이미 가입된 이메일입니다. 기존 가입 방법으로 로그인해 주세요.':'사용할 수 있는 이메일입니다.'};
}
function otpCode() {
  let value;
  do { value = crypto.getRandomValues(new Uint32Array(1))[0]; } while (value >= 4294000000);
  return String(value % 1000000).padStart(6,'0');
}
export async function sendEmailCode(request, env, input) {
  const mail = email(input.email);
  if (!emailConfiguration(env).ready) fail(503,'EMAIL_UNAVAILABLE',emailConfiguration(env).message);
  await rateLimit(env.DB,request,env.AUTH_SECRET,'email-send-ip',15,3600000);
  await globalLimit(env,'send-address',mail,5,3600000);
  await globalLimit(env,'send-total','all',300,3600000);
  if (await env.DB.prepare('SELECT id FROM users WHERE email=?').bind(mail).first()) fail(409,'EMAIL_IN_USE','이미 가입된 이메일입니다. 기존 가입 방법으로 로그인해 주세요.');
  const now=Date.now(),id=randomToken(),code=otpCode(),hash=await keyedHash(env.AUTH_SECRET,`otp:${id}:${mail}:${code}`);
  const reserved=await env.DB.prepare('INSERT INTO email_challenges (id,email,code_hash,attempts,expires_at,sent_at) VALUES (?,?,?,0,?,?) ON CONFLICT(email) DO UPDATE SET id=excluded.id,code_hash=excluded.code_hash,attempts=0,expires_at=excluded.expires_at,sent_at=excluded.sent_at WHERE email_challenges.sent_at<=?').bind(id,mail,hash,now+CODE_TTL,now,now-60000).run();
  if (!reserved.meta.changes) fail(429,'EMAIL_COOLDOWN','인증번호를 보낸 뒤 60초 후에 다시 요청해 주세요.');
  try {
    const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${env.RESEND_API_KEY}`,'Content-Type':'application/json','Idempotency-Key':`luna-email-${id}`},signal:AbortSignal.timeout(15000),body:JSON.stringify({from:env.AUTH_EMAIL_FROM,to:[mail],subject:'[루나앤슬립] 이메일 인증번호',text:`루나앤슬립 이메일 인증번호는 ${code} 입니다.\n10분 안에 입력해 주세요.\n본인이 요청하지 않았다면 이 메일을 무시해 주세요.`})});
    if (!response.ok) throw new Error('MAIL_REJECTED');
  } catch {
    await env.DB.prepare('DELETE FROM email_challenges WHERE id=?').bind(id).run();
    fail(503,'EMAIL_SEND_FAILED','인증 메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM email_challenges WHERE id IN (SELECT id FROM email_challenges WHERE expires_at<=? LIMIT 100)').bind(now),
    env.DB.prepare('DELETE FROM email_verifications WHERE token_hash IN (SELECT token_hash FROM email_verifications WHERE expires_at<=? LIMIT 100)').bind(now),
  ]);
  return {challengeId:id,expiresAt:now+CODE_TTL,resendAfter:60};
}
export async function verifyEmailCode(request, env, input) {
  const mail=email(input.email),id=text(input.challengeId,'인증 요청',64),code=text(input.code,'인증번호',6);
  if (!/^[a-f0-9]{64}$/.test(id)||!/^\d{6}$/.test(code)) fail(400,'INVALID_CODE','이메일로 받은 인증번호 6자리를 입력해 주세요.');
  await rateLimit(env.DB,request,env.AUTH_SECRET,'email-verify-ip',30,60000);
  const now=Date.now(),row=await env.DB.prepare('UPDATE email_challenges SET attempts=attempts+1 WHERE id=? AND email=? AND expires_at>? AND attempts<5 RETURNING *').bind(id,mail,now).first();
  if (!row) {
    const existing=await env.DB.prepare('SELECT attempts,expires_at FROM email_challenges WHERE id=? AND email=?').bind(id,mail).first();
    if(existing&&existing.expires_at>now&&existing.attempts>=5)fail(429,'EMAIL_CODE_LOCKED','인증번호 확인 횟수를 초과했어요. 새 인증번호를 요청해 주세요.');
    fail(400,'EMAIL_CODE_EXPIRED','인증번호가 만료되었거나 새로 발급되었어요. 다시 요청해 주세요.');
  }
  const hash=await keyedHash(env.AUTH_SECRET,`otp:${id}:${mail}:${code}`);
  if (!equal(hash,row.code_hash)) {
    fail(400,'INVALID_CODE','인증번호가 일치하지 않습니다. 다시 확인해 주세요.');
  }
  const token=randomToken(),tokenHash=await digest(token);
  const result=await env.DB.batch([
    env.DB.prepare('INSERT INTO email_verifications (token_hash,email,expires_at,created_at) SELECT ?,email,?,? FROM email_challenges WHERE id=? AND email=? AND expires_at>? AND attempts<=5').bind(tokenHash,now+PROOF_TTL,now,id,mail,now),
    env.DB.prepare('DELETE FROM email_challenges WHERE id=? AND EXISTS(SELECT 1 FROM email_verifications WHERE token_hash=?)').bind(id,tokenHash),
  ]);
  if (!result[0].meta.changes) fail(400,'EMAIL_CODE_EXPIRED','이미 확인되었거나 만료된 인증번호입니다. 다시 요청해 주세요.');
  return {verificationToken:token,expiresAt:now+PROOF_TTL};
}
export async function emailProofHash(env, mail, token) {
  if (typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token)) fail(400,'EMAIL_VERIFICATION_REQUIRED','이메일 인증을 먼저 완료해 주세요.');
  const hash=await digest(token);
  if (!await env.DB.prepare('SELECT token_hash FROM email_verifications WHERE token_hash=? AND email=? AND expires_at>?').bind(hash,mail,Date.now()).first()) fail(400,'EMAIL_VERIFICATION_REQUIRED','이메일 인증이 만료되었거나 사용되었어요. 다시 인증해 주세요.');
  return hash;
}
export async function registerEmailAccount(env,input) {
  if(input.acceptTerms!==true||input.acceptPrivacy!==true)fail(400,'CONSENT_REQUIRED','이용약관과 개인정보 처리 동의가 필요합니다.');
  const mail=email(input.email),user={id:crypto.randomUUID(),email:mail,name:text(input.name,'이름',60),role:'customer'};
  const proof=await emailProofHash(env,mail,input.emailVerificationToken),hash=await passwordHash(password(input.password),env.AUTH_SECRET),now=Date.now();
  let result;
  try {
    result=await env.DB.batch([
      env.DB.prepare("INSERT INTO users (id,email,name,password_hash,role,created_at,terms_accepted_at,email_verified_at,auth_method) SELECT ?,email,?,?,'customer',?,?,?,'email' FROM email_verifications WHERE token_hash=? AND email=? AND expires_at>?").bind(user.id,user.name,hash,now,now,now,proof,mail,now),
      env.DB.prepare('DELETE FROM email_verifications WHERE token_hash=? AND EXISTS(SELECT 1 FROM users WHERE id=?)').bind(proof,user.id),
    ]);
  } catch(error) {
    if(await env.DB.prepare('SELECT id FROM users WHERE email=?').bind(mail).first())fail(409,'EMAIL_IN_USE','이미 가입된 이메일입니다. 기존 가입 방법으로 로그인해 주세요.');
    throw error;
  }
  if(!result[0].meta.changes)fail(400,'EMAIL_VERIFICATION_REQUIRED','이메일 인증이 만료되었거나 사용되었어요. 다시 인증해 주세요.');
  return user;
}
