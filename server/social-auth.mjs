import { fail, text, email, randomToken, digest, secureCookie, body, rateLimit } from './security.mjs';
import { emailProofHash } from './email-auth.mjs';

const PROVIDERS = {
  kakao: { label: '카카오', authorize: 'https://kauth.kakao.com/oauth/authorize', token: 'https://kauth.kakao.com/oauth/token', profile: 'https://kapi.kakao.com/v2/user/me', scope: 'account_email,profile_nickname' },
  google: { label: 'Google', authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', profile: 'https://openidconnect.googleapis.com/v1/userinfo', scope: 'openid email profile' },
  naver: { label: '네이버', authorize: 'https://nid.naver.com/oauth2.0/authorize', token: 'https://nid.naver.com/oauth2.0/token', profile: 'https://openapi.naver.com/v1/nid/me', scope: '' },
};
const COOKIE = 'luna_social_browser';
const LIFETIME = 600000;
const tokenPattern = /^[a-f0-9]{64}$/;
const nextPattern = /^(?:index|products|product|cart|checkout|payment|orders|account|customer|favorites|recent)\.html(?:\?[a-zA-Z0-9_=&%+.,~-]*)?$/;
const safeNext = value => typeof value === 'string' && value.length <= 1000 && nextPattern.test(value) ? value : 'account.html';
const json = (data, headers = {}) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } });

function baseOrigin(env) {
  try {
    const url = new URL(env.AUTH_BASE_URL);
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) return null;
    return url.origin;
  } catch { return null; }
}
function configuration(env, provider) {
  const item = PROVIDERS[provider];
  if (!item) return null;
  const prefix = provider.toUpperCase(), clientId = env[`${prefix}_CLIENT_ID`], clientSecret = env[`${prefix}_CLIENT_SECRET`];
  return { ...item, clientId, clientSecret, origin: baseOrigin(env), ready: !!(baseOrigin(env) && typeof clientId === 'string' && clientId.trim() && typeof clientSecret === 'string' && clientSecret.trim()) };
}
export function socialConfiguration(env) {
  return Object.entries(PROVIDERS).map(([id, value]) => ({ id, label: value.label, ready: configuration(env, id).ready }));
}
function assertOrigin(request, config) {
  if (!config?.ready || new URL(request.url).origin !== config.origin) fail(503, 'SOCIAL_UNAVAILABLE', '간편 로그인을 준비 중입니다. 이메일 로그인을 이용해 주세요.');
}
function readBrowser(request) {
  return (request.headers.get('cookie') || '').match(/(?:^|;\s*)luna_social_browser=([a-f0-9]{64})(?:;|$)/)?.[1] || null;
}
function browserCookie(request, token, maxAge = 600) {
  return `${COOKIE}=${token}; Path=/api/auth/social; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureCookie(request) ? '; Secure' : ''}`;
}
function redirect(request, path, cookie = browserCookie(request, '', 0), sessionCookie) {
  const headers = new Headers({ Location: path, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' });
  headers.append('Set-Cookie', cookie);
  if (sessionCookie) headers.append('Set-Cookie', sessionCookie);
  return new Response(null, { status: 303, headers });
}
function errorRedirect(request, code, next = 'account.html') {
  const allowed = ['ACCOUNT_EXISTS', 'SOCIAL_UNAVAILABLE', 'SOCIAL_CANCELLED', 'SOCIAL_EXPIRED', 'SOCIAL_EMAIL_REQUIRED', 'ALREADY_SIGNED_IN'];
  return redirect(request, `/login.html?authError=${allowed.includes(code) ? code : 'SOCIAL_FAILED'}&next=${encodeURIComponent(safeNext(next))}`);
}
async function cleanExpired(db) {
  await db.prepare('DELETE FROM social_sessions WHERE token_hash IN (SELECT token_hash FROM social_sessions WHERE expires_at<=? LIMIT 100)').bind(Date.now()).run();
}
async function requestJson(url, options = {}) {
  let response;
  try { response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(12000) }); }
  catch { fail(502, 'SOCIAL_FAILED', '간편 로그인 응답을 확인하지 못했어요. 다시 시도해 주세요.'); }
  if (!response.ok) fail(502, 'SOCIAL_FAILED', '간편 로그인을 완료하지 못했어요. 다시 시도해 주세요.');
  const reader = response.body?.getReader();
  if (!reader) fail(502, 'SOCIAL_FAILED', '간편 로그인 응답을 확인하지 못했어요.');
  const chunks = []; let total = 0;
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    total += value.length;
    if (total > 65536) { await reader.cancel(); fail(502, 'SOCIAL_FAILED', '간편 로그인 응답을 확인하지 못했어요.'); }
    chunks.push(value);
  }
  const all = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.length; }
  try {
    const source = new TextDecoder().decode(all);
    JSON.parse(source);
    const lossless = source.replace(/"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g, token => /^-?\d+$/.test(token) && !Number.isSafeInteger(Number(token)) ? JSON.stringify(token) : token);
    const data = JSON.parse(lossless);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data;
  }
  catch { fail(502, 'SOCIAL_FAILED', '간편 로그인 응답을 확인하지 못했어요.'); }
}
function subject(value) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value);
  if (typeof value === 'string' && value.length > 0 && value.length <= 255 && !/[\s\u0000-\u001f]/.test(value)) return value;
  fail(502, 'SOCIAL_FAILED', '간편 로그인 계정을 확인하지 못했어요.');
}
function profileName(value) {
  return typeof value === 'string' && value.trim() && !/[\u0000-\u001f]/.test(value) ? value.trim().slice(0, 60) : '루나앤슬립 고객';
}
function profileEmail(value) {
  if (typeof value !== 'string' || !value.trim()) fail(400, 'SOCIAL_EMAIL_REQUIRED', '이메일 정보 제공에 동의한 뒤 다시 로그인해 주세요.');
  try { return email(value); } catch { fail(400, 'SOCIAL_EMAIL_REQUIRED', '간편 로그인 이메일을 확인하지 못했어요. 이메일 정보 제공 여부를 확인해 주세요.'); }
}
async function exchangeProfile(provider, config, code, state, verifier) {
  const fields = new URLSearchParams({ grant_type: 'authorization_code', client_id: config.clientId, client_secret: config.clientSecret, redirect_uri: `${config.origin}/api/auth/social/${provider}/callback`, code });
  if (provider === 'google') fields.set('code_verifier', verifier);
  if (provider === 'naver') fields.set('state', state);
  const tokens = await requestJson(config.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: fields.toString() });
  if (typeof tokens.access_token !== 'string' || !tokens.access_token || tokens.access_token.length > 8192 || /[\r\n]/.test(tokens.access_token) || tokens.error) fail(502, 'SOCIAL_FAILED', '간편 로그인 인증을 완료하지 못했어요.');
  const data = await requestJson(config.profile, { headers: { Authorization: `Bearer ${tokens.access_token}`, Accept: 'application/json' } });
  if (provider === 'google') {
    const mail = profileEmail(data.email);
    return { subject: subject(data.sub), email: mail, name: profileName(data.name), emailVerified: data.email_verified === true && mail.endsWith('@gmail.com') };
  }
  if (provider === 'kakao') {
    const account = data.kakao_account || {};
    return { subject: subject(data.id), email: profileEmail(account.email), name: profileName(account.profile?.nickname), emailVerified: account.is_email_valid === true && account.is_email_verified === true };
  }
  if (data.resultcode !== '00' || !data.response) fail(502, 'SOCIAL_FAILED', '네이버 계정 정보를 확인하지 못했어요.');
  return { subject: subject(data.response.id), email: profileEmail(data.response.email), name: profileName(data.response.name || data.response.nickname), emailVerified: false };
}
async function start(request, env, provider, helpers) {
  const config = configuration(env, provider); assertOrigin(request, config);
  if (await helpers.currentUser(request, env.DB)) fail(409, 'ALREADY_SIGNED_IN', '로그아웃한 뒤 다른 계정으로 로그인해 주세요.');
  await rateLimit(env.DB, request, env.AUTH_SECRET, 'social-start', 12, 900000);
  const input = await body(request, 3000), state = randomToken(), browser = randomToken(), now = Date.now(), codeVerifier = provider === 'google' ? randomToken() : null;
  const previous = readBrowser(request);
  await cleanExpired(env.DB);
  if (previous) await env.DB.prepare('DELETE FROM social_sessions WHERE browser_hash=?').bind(await digest(previous)).run();
  await env.DB.prepare('INSERT INTO social_sessions (token_hash,kind,provider,browser_hash,payload,expires_at,created_at) VALUES (?,?,?,?,?,?,?)').bind(await digest(state), 'state', provider, await digest(browser), JSON.stringify({ next: safeNext(input.next), codeVerifier }), now + LIFETIME, now).run();
  const url = new URL(config.authorize);
  const params = { response_type: 'code', client_id: config.clientId, redirect_uri: `${config.origin}/api/auth/social/${provider}/callback`, state };
  if (config.scope) params.scope = config.scope;
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  if (provider === 'google') {
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier)));
    url.searchParams.set('code_challenge', btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('prompt', 'select_account');
  }
  return json({ url: url.href }, { 'Set-Cookie': browserCookie(request, browser) });
}
async function callback(request, env, provider, helpers) {
  let next = 'account.html';
  try {
    const config = configuration(env, provider); assertOrigin(request, config);
    await rateLimit(env.DB, request, env.AUTH_SECRET, 'social-callback', 30, 900000);
    const query = new URL(request.url).searchParams, state = query.get('state'), browser = readBrowser(request);
    if (!tokenPattern.test(state || '') || !browser) fail(400, 'SOCIAL_EXPIRED', '간편 로그인을 처음부터 다시 시도해 주세요.');
    const row = await env.DB.prepare("DELETE FROM social_sessions WHERE token_hash=? AND kind='state' AND provider=? AND browser_hash=? AND expires_at>? RETURNING payload").bind(await digest(state), provider, await digest(browser), Date.now()).first();
    if (!row) fail(400, 'SOCIAL_EXPIRED', '간편 로그인 요청이 만료되었어요. 다시 시도해 주세요.');
    const payload = JSON.parse(row.payload); next = safeNext(payload.next);
    if (await helpers.currentUser(request, env.DB)) fail(409, 'ALREADY_SIGNED_IN', '로그아웃한 뒤 다시 시도해 주세요.');
    if (query.has('error')) fail(400, 'SOCIAL_CANCELLED', '간편 로그인이 취소되었어요.');
    const code = text(query.get('code'), '인증 코드', 4096);
    const profile = await exchangeProfile(provider, config, code, state, payload.codeVerifier);
    const existing = await env.DB.prepare('SELECT u.* FROM social_identities s JOIN users u ON u.id=s.user_id WHERE s.provider=? AND s.subject=?').bind(provider, profile.subject).first();
    if (existing) {
      const session = await helpers.newSession(request, env.DB, existing);
      return redirect(request, `/login.html?social=success&next=${encodeURIComponent(next)}`, browserCookie(request, '', 0), session.headers.get('set-cookie'));
    }
    if (await env.DB.prepare('SELECT id FROM users WHERE email=?').bind(profile.email).first()) fail(409, 'ACCOUNT_EXISTS', '같은 이메일로 가입된 계정이 있어요. 기존 가입 방법으로 로그인해 주세요.');
    const pendingToken = randomToken(), now = Date.now();
    await env.DB.prepare('INSERT INTO social_sessions (token_hash,kind,provider,browser_hash,payload,expires_at,created_at) VALUES (?,?,?,?,?,?,?)').bind(await digest(pendingToken), 'pending', provider, await digest(browser), JSON.stringify({ ...profile, next }), now + LIFETIME, now).run();
    return redirect(request, `/signup.html?social=1&next=${encodeURIComponent(next)}`, browserCookie(request, pendingToken));
  } catch (error) { return errorRedirect(request, error?.code, next); }
}
async function readPending(request, env) {
  const token = readBrowser(request);
  if (!token) return null;
  const tokenHash = await digest(token);
  const row = await env.DB.prepare("SELECT * FROM social_sessions WHERE token_hash=? AND kind='pending' AND expires_at>?").bind(tokenHash, Date.now()).first();
  if (!row) return null;
  if (new URL(request.url).origin !== baseOrigin(env)) fail(503, 'SOCIAL_UNAVAILABLE', '간편 로그인을 준비 중입니다.');
  return { ...row, tokenHash, profile: JSON.parse(row.payload) };
}
async function complete(request, env, helpers) {
  if (await helpers.currentUser(request, env.DB)) fail(409, 'ALREADY_SIGNED_IN', '로그아웃한 뒤 다시 시도해 주세요.');
  await rateLimit(env.DB, request, env.AUTH_SECRET, 'social-complete', 10, 900000);
  const row = await readPending(request, env);
  if (!row) fail(400, 'SOCIAL_EXPIRED', '가입 시간이 만료되었어요. 간편 로그인을 다시 시도해 주세요.');
  const config = configuration(env, row.provider); assertOrigin(request, config);
  const input = await body(request, 6000), profile = row.profile, now = Date.now();
  if (input.acceptTerms !== true || input.acceptPrivacy !== true) fail(400, 'CONSENT_REQUIRED', '이용약관과 개인정보 처리 동의가 필요합니다.');
  if (await env.DB.prepare('SELECT id FROM users WHERE email=?').bind(profile.email).first()) fail(409, 'ACCOUNT_EXISTS', '같은 이메일로 가입된 계정이 있어요. 기존 가입 방법으로 로그인해 주세요.');
  const proofHash = profile.emailVerified ? null : await emailProofHash(env, profile.email, input.emailVerificationToken);
  const user = { id: crypto.randomUUID(), email: profile.email, name: text(input.name || profile.name, '이름', 60), role: 'customer', auth_method: row.provider, force_password_change: 0 };
  const proofGuard = proofHash ? ' AND EXISTS (SELECT 1 FROM email_verifications WHERE token_hash=? AND email=? AND expires_at>?)' : '';
  const args = [user.id, user.email, user.name, 'social-only', 'customer', now, now, row.provider, now, row.tokenHash, row.provider, row.expires_at, now];
  if (proofHash) args.push(proofHash, profile.email, now);
  const statements = [
    env.DB.prepare(`INSERT INTO users (id,email,name,password_hash,role,created_at,terms_accepted_at,auth_method,email_verified_at) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM social_sessions WHERE token_hash=? AND kind='pending' AND provider=? AND expires_at=? AND expires_at>?)${proofGuard}`).bind(...args),
    env.DB.prepare('INSERT INTO social_identities (provider,subject,user_id,provider_email) SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM users WHERE id=?)').bind(row.provider, profile.subject, user.id, profile.email, user.id),
    env.DB.prepare('DELETE FROM social_sessions WHERE token_hash=? AND EXISTS (SELECT 1 FROM users WHERE id=?)').bind(row.tokenHash, user.id),
  ];
  if (proofHash) statements.push(env.DB.prepare('DELETE FROM email_verifications WHERE token_hash=? AND EXISTS (SELECT 1 FROM users WHERE id=?)').bind(proofHash, user.id));
  let result;
  try { result = await env.DB.batch(statements); }
  catch (error) {
    if (await env.DB.prepare('SELECT id FROM users WHERE email=?').bind(profile.email).first()) fail(409, 'ACCOUNT_EXISTS', '같은 이메일로 가입된 계정이 있어요. 기존 가입 방법으로 로그인해 주세요.');
    throw error;
  }
  if (!result[0].meta.changes) fail(400, 'SOCIAL_EXPIRED', '인증이 만료되었거나 이미 사용되었어요. 간편 로그인을 다시 시도해 주세요.');
  const response = await helpers.newSession(request, env.DB, user);
  const headers = new Headers(response.headers); headers.append('Set-Cookie', browserCookie(request, '', 0));
  return new Response(response.body, { status: response.status, headers });
}
export async function handleSocialAuth(request, env, path, helpers) {
  if (!path.startsWith('/api/auth/social/')) return null;
  const match = path.match(/^\/api\/auth\/social\/(google|kakao|naver)\/(start|callback)$/);
  if (match && match[2] === 'start' && request.method === 'POST') return start(request, env, match[1], helpers);
  if (match && match[2] === 'callback' && request.method === 'GET') return callback(request, env, match[1], helpers);
  if (path === '/api/auth/social/pending' && request.method === 'GET') {
    const row = await readPending(request, env);
    return json({ pending: row ? { email: row.profile.email, name: row.profile.name, provider: row.provider, emailVerified: row.profile.emailVerified, needsEmailVerification: !row.profile.emailVerified, next: safeNext(row.profile.next) } : null });
  }
  if (path === '/api/auth/social/complete' && request.method === 'POST') return complete(request, env, helpers);
  if (path === '/api/auth/social/cancel' && request.method === 'POST') {
    const token = readBrowser(request);
    if (token) await env.DB.prepare('DELETE FROM social_sessions WHERE token_hash=? OR browser_hash=?').bind(await digest(token), await digest(token)).run();
    return json({ ok: true }, { 'Set-Cookie': browserCookie(request, '', 0) });
  }
  fail(404, 'NOT_FOUND', '간편 로그인 기능을 찾을 수 없습니다.');
}
