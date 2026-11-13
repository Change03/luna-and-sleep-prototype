const encoder = new TextEncoder();
export class ApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
export function fail(status, code, message) { throw new ApiError(status, code, message); }
export function text(value, label, max = 200, min = 1) {
  if (typeof value !== 'string' || value.trim().length < min || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) fail(400, 'INVALID_INPUT', `${label}을 확인해 주세요.`);
  return value.trim();
}
export function integer(value, label, min = 0, max = 10000000) {
  if (!Number.isSafeInteger(value) || value < min || value > max) fail(400, 'INVALID_INPUT', `${label}을 확인해 주세요.`);
  return value;
}
export function slug(value, label = '식별자') {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(value)) fail(400, 'INVALID_INPUT', `${label}을 확인해 주세요.`);
  return value;
}
export function email(value) {
  const normalized = text(value, '이메일', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) fail(400, 'INVALID_INPUT', '이메일을 확인해 주세요.');
  return normalized;
}
export function password(value) {
  if (typeof value !== 'string' || value.length < 10 || value.length > 128) fail(400, 'INVALID_INPUT', '비밀번호는 10자 이상 128자 이하로 입력해 주세요.');
  return value;
}
export function passwordInput(value, label = '비밀번호') {
  if (typeof value !== 'string' || value.length < 1 || value.length > 128) fail(400, 'INVALID_INPUT', `${label}을 확인해 주세요.`);
  return value;
}
export function hex(bytes) { return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join(''); }
export function unhex(value) { return Uint8Array.from(value.match(/.{2}/g) || [], v => parseInt(v, 16)); }
export function randomToken() { return hex(crypto.getRandomValues(new Uint8Array(32))); }
export async function digest(value) { return hex(await crypto.subtle.digest('SHA-256', encoder.encode(value))); }
export function equal(a, b) {
  const aa = encoder.encode(String(a)), bb = encoder.encode(String(b)); let diff = aa.length ^ bb.length;
  for (let i = 0; i < Math.max(aa.length, bb.length); i++) diff |= (aa[i] || 0) ^ (bb[i] || 0);
  return diff === 0;
}
export async function passwordHash(value, secret, salt = hex(crypto.getRandomValues(new Uint8Array(16)))) {
  const pepper = await crypto.subtle.importKey('raw', encoder.encode(secret), {name:'HMAC',hash:'SHA-256'}, false, ['sign']);
  const material = await crypto.subtle.sign('HMAC',pepper,encoder.encode(value));
  const key = await crypto.subtle.importKey('raw', material, 'PBKDF2', false, ['deriveBits']);
  const bytes = await crypto.subtle.deriveBits({name:'PBKDF2',salt:unhex(salt),iterations:100000,hash:'SHA-256'}, key, 256);
  return `pbkdf2$100000$${salt}$${hex(bytes)}`;
}
export async function verifyPassword(value, stored, secret) {
  const fields = String(stored).split('$');
  if (fields.length !== 4 || fields[0] !== 'pbkdf2' || fields[1] !== '100000') return false;
  return equal(await passwordHash(value, secret, fields[2]), stored);
}
export function secureCookie(request) {
  const url = new URL(request.url);
  return url.protocol === 'https:' || !['localhost','127.0.0.1','[::1]'].includes(url.hostname);
}
export function sessionCookie(request, token, maxAge = 604800) {
  return `luna_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureCookie(request) ? '; Secure' : ''}`;
}
export function readSessionToken(request) {
  const value = (request.headers.get('cookie') || '').match(/(?:^|;\s*)luna_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  return value || null;
}
export function assertSameOrigin(request) {
  const origin = new URL(request.url).origin;
  if (request.headers.get('origin') !== origin || request.headers.get('x-luna-request') !== '1') fail(403, 'CSRF', '페이지를 새로고침한 뒤 다시 시도해 주세요.');
}
export async function body(request, max = 300000) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) fail(415, 'JSON_REQUIRED', 'JSON 요청이 필요합니다.');
  if (Number(request.headers.get('content-length') || 0) > max) fail(413, 'TOO_LARGE', '입력 내용이 너무 큽니다.');
  const reader = request.body?.getReader(); if (!reader) return {};
  let length = 0; const chunks = [];
  for (;;) { const {value,done} = await reader.read(); if (done) break; length += value.length; if (length > max) { await reader.cancel(); fail(413,'TOO_LARGE','입력 내용이 너무 큽니다.'); } chunks.push(value); }
  const raw = new Uint8Array(length); let offset = 0; for (const chunk of chunks) { raw.set(chunk,offset); offset += chunk.length; }
  try { const result = JSON.parse(new TextDecoder().decode(raw)); if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error(); return result; }
  catch { fail(400,'INVALID_JSON','요청 형식을 확인해 주세요.'); }
}
export function safeImage(value) {
  if (typeof value !== 'string' || !/^(?:\/?assets\/[a-zA-Z0-9_./-]+\.(?:jpe?g|png|webp)|\/api\/media\/[a-f0-9-]+\.(?:jpg|png|webp))$/.test(value) || value.includes('..')) fail(400,'INVALID_IMAGE','이미지 파일을 선택해 주세요.');
  return value;
}
export function safeLink(value) {
  if (typeof value !== 'string' || !/^(?:\/?[a-z-]+\.html(?:[?#][a-zA-Z0-9_=&%#?./-]*)?|#[a-zA-Z0-9_-]+)$/.test(value) || value.includes('..')) fail(400,'INVALID_LINK','사이트 내부 페이지 주소를 입력해 주세요.');
  return value;
}
export async function rateLimit(db, request, secret, action, limit = 40, windowMs = 60000, identity = '') {
  if (typeof secret !== 'string' || secret.length < 32) fail(503,'AUTH_UNAVAILABLE','서버 인증 설정을 준비 중입니다.');
  const now = Date.now(), ip = request.headers.get('cf-connecting-ip') || 'local';
  const key = await digest(`${secret}:${action}:${ip}:${identity}`);
  await db.batch([
    db.prepare('DELETE FROM rate_limits WHERE key IN (SELECT key FROM rate_limits WHERE reset_at<? LIMIT 50)').bind(now-86400000),
    db.prepare('INSERT INTO rate_limits (key,count,reset_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN reset_at<=? THEN 1 ELSE count+1 END, reset_at=CASE WHEN reset_at<=? THEN ? ELSE reset_at END').bind(key,now+windowMs,now,now,now+windowMs),
  ]);
  const row = await db.prepare('SELECT count FROM rate_limits WHERE key=?').bind(key).first();
  if (row.count > limit) fail(429,'RATE_LIMIT','잠시 후 다시 시도해 주세요.');
}
