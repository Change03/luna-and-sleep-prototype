import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile, readdir } from 'node:fs/promises';
import { handleRequest } from '../server/api.mjs';
import { digest, randomToken } from '../server/security.mjs';

class D1Adapter {
  constructor() { this.sqlite = new DatabaseSync(':memory:'); this.sqlite.exec('PRAGMA foreign_keys=ON'); this.tail = Promise.resolve(); }
  prepare(sql) { const db = this; return { args: [], bind(...args) { this.args = args; return this; }, async first() { return db.sqlite.prepare(sql).get(...this.args) || null; }, async all() { return { results: db.sqlite.prepare(sql).all(...this.args) }; }, async run() { const result = db.sqlite.prepare(sql).run(...this.args); return { meta: { changes: Number(result.changes) } }; } }; }
  async batch(statements) { const task = this.tail.then(async () => { this.sqlite.exec('BEGIN'); try { const results = []; for (const s of statements) results.push(await s.run()); this.sqlite.exec('COMMIT'); return results; } catch (error) { this.sqlite.exec('ROLLBACK'); throw error; } }); this.tail = task.catch(() => {}); return task; }
}
async function fixture(t) {
  const db = new D1Adapter(), folder = new URL('../drizzle/', import.meta.url);
  for (const file of (await readdir(folder)).filter(f => f.endsWith('.sql')).sort()) db.sqlite.exec(await readFile(new URL(file, folder), 'utf8'));
  t.after(() => db.sqlite.close());
  const env = { DB: db, AUTH_SECRET: 'social-test-secret-at-least-32-characters', AUTH_BASE_URL: 'https://shop.test', GOOGLE_CLIENT_ID: 'google-id', GOOGLE_CLIENT_SECRET: 'google-secret', KAKAO_CLIENT_ID: 'kakao-id', KAKAO_CLIENT_SECRET: 'kakao-secret', NAVER_CLIENT_ID: 'naver-id', NAVER_CLIENT_SECRET: 'naver-secret' };
  const fixture = { db, env, calls: [], profile: { subject: 'subject-123', email: 'social@gmail.com', name: '소셜 고객', verified: true }, tokenError: false };
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const path = String(url); fixture.calls.push({ url: path, options });
    assert.equal(options.redirect, 'error');
    if (path.endsWith('/token')) return Response.json(fixture.tokenError ? { error: 'invalid_grant' } : { access_token: 'provider-access', token_type: 'Bearer' });
    assert.equal(options.headers.Authorization, 'Bearer provider-access');
    const profile = fixture.profile;
    if (path.includes('googleapis.com/v1/userinfo')) return Response.json({ sub: profile.subject, email: profile.email, name: profile.name, email_verified: profile.verified });
    if (path.includes('kakao.com/v2/user/me')) return fixture.rawKakao ? new Response(fixture.rawKakao, { headers: { 'Content-Type': 'application/json' } }) : Response.json({ id: profile.subject, kakao_account: { email: profile.email, profile: { nickname: profile.name }, is_email_valid: profile.valid ?? true, is_email_verified: profile.verified } });
    if (path.includes('naver.com/v1/nid/me')) return Response.json({ resultcode: '00', response: { id: profile.subject, email: profile.email, name: profile.name } });
    throw new Error('Unexpected provider request');
  });
  fixture.request = async (path, method = 'GET', data = null, cookie = '', extra = {}) => {
    const headers = { origin: 'https://shop.test', 'x-luna-request': '1', 'cf-connecting-ip': '127.0.0.99', ...extra };
    if (cookie) headers.cookie = cookie;
    if (data !== null) headers['content-type'] = 'application/json';
    const response = await handleRequest(new Request('https://shop.test' + path, { method, headers, body: data === null ? undefined : JSON.stringify(data) }), env);
    const cookies = response.headers.getSetCookie();
    return { status: response.status, data: response.headers.get('content-type')?.includes('application/json') ? await response.json() : null, cookies, cookie: cookies.find(c => c.startsWith('luna_social_browser='))?.split(';')[0], session: cookies.find(c => c.startsWith('luna_session='))?.split(';')[0], location: response.headers.get('location'), headers: response.headers };
  };
  fixture.start = async (provider = 'google', next = 'account.html') => {
    const response = await fixture.request(`/api/auth/social/${provider}/start`, 'POST', { next });
    assert.equal(response.status, 200);
    return { ...response, state: new URL(response.data.url).searchParams.get('state'), provider };
  };
  fixture.callback = flow => fixture.request(`/api/auth/social/${flow.provider}/callback?state=${flow.state}&code=authorization-code`, 'GET', null, flow.cookie);
  fixture.complete = (cookie, extra = {}) => fixture.request('/api/auth/social/complete', 'POST', { name: '소셜 고객', acceptTerms: true, acceptPrivacy: true, ...extra }, cookie);
  fixture.addUser = (mail, id = 'old-user') => db.sqlite.prepare("INSERT INTO users (id,email,name,password_hash,role,created_at,terms_accepted_at) VALUES (?,?,?,'not-a-password','customer',?,?)").run(id, mail, '기존 고객', Date.now(), Date.now());
  fixture.proof = async (mail = fixture.profile.email) => { const token = randomToken(); db.sqlite.prepare('INSERT INTO email_verifications (token_hash,email,expires_at,created_at) VALUES (?,?,?,?)').run(await digest(token), mail, Date.now() + 600000, Date.now()); return token; };
  return fixture;
}

test('간편 로그인은 설정 누락·다른 출처에서 시작하지 않고 비밀키를 노출하지 않는다', async t => {
  const f = await fixture(t);
  delete f.env.GOOGLE_CLIENT_SECRET;
  const options = await f.request('/api/auth/options');
  assert.equal(options.data.providers.find(p => p.id === 'google').ready, false);
  assert.doesNotMatch(JSON.stringify(options.data), /google-id|kakao-secret|naver-secret/);
  assert.equal((await f.request('/api/auth/social/google/start', 'POST', {})).status, 503);
  assert.equal((await f.request('/api/auth/social/naver/start', 'POST', {}, '', { origin: 'https://evil.test' })).status, 403);
  f.env.AUTH_BASE_URL = 'https://other.test';
  assert.equal((await f.request('/api/auth/social/naver/start', 'POST', {})).status, 503);
  assert.equal(f.calls.length, 0);
});

test('Google 로그인은 PKCE·브라우저 상태·일회성 callback을 검증한다', async t => {
  const f = await fixture(t), flow = await f.start('google', 'https://evil.test');
  const url = new URL(flow.data.url);
  assert.equal(url.origin, 'https://accounts.google.com');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.match(url.searchParams.get('code_challenge'), /^[a-zA-Z0-9_-]{43}$/);
  assert.equal(url.searchParams.get('redirect_uri'), 'https://shop.test/api/auth/social/google/callback');
  assert.doesNotMatch(flow.data.url, /secret|code_verifier/);
  assert.match(flow.cookies[0], /HttpOnly; SameSite=Lax/); assert.match(flow.cookies[0], /Secure/);
  const stolen = await f.request(`/api/auth/social/google/callback?state=${flow.state}&code=wrong-browser`);
  assert.match(stolen.location, /SOCIAL_EXPIRED/); assert.equal(f.calls.length, 0);
  const wrongProvider = await f.request(`/api/auth/social/kakao/callback?state=${flow.state}&code=wrong-provider`, 'GET', null, flow.cookie);
  assert.match(wrongProvider.location, /SOCIAL_EXPIRED/); assert.equal(f.calls.length, 0);
  const result = await f.callback(flow);
  assert.equal(result.status, 303); assert.match(result.location, /^\/signup\.html\?social=1&next=account.html$/);
  const tokenBody = new URLSearchParams(f.calls[0].options.body);
  assert.match(tokenBody.get('code_verifier'), /^[a-f0-9]{64}$/); assert.equal(tokenBody.get('client_secret'), 'google-secret');
  assert.doesNotMatch(result.location, /authorization-code|provider-access|social@example/);
  assert.match(result.headers.get('referrer-policy'), /no-referrer/);
  assert.match((await f.callback(flow)).location, /SOCIAL_EXPIRED/); assert.equal(f.calls.length, 2);
});

test('인증된 Google 가입은 동의 후 생성하고 다음 로그인은 같은 회원을 재사용한다', async t => {
  const f = await fixture(t), flow = await f.start('google', 'cart.html'), callback = await f.callback(flow);
  const pending = await f.request('/api/auth/social/pending', 'GET', null, callback.cookie);
  assert.equal(pending.data.pending.emailVerified, true); assert.equal(pending.data.pending.needsEmailVerification, false);
  assert.equal(pending.data.pending.next, 'cart.html');
  assert.equal((await f.request('/api/auth/social/pending')).data.pending, null);
  assert.equal((await f.complete(callback.cookie, { acceptPrivacy: false })).data.error.code, 'CONSENT_REQUIRED');
  const signup = await f.complete(callback.cookie);
  assert.equal(signup.status, 200); assert.equal(signup.data.user.authMethod, 'google'); assert.equal(signup.data.user.role, 'customer');
  assert.ok(signup.session); assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM social_identities').get().n, 1);
  assert.equal((await f.complete(callback.cookie)).data.error.code, 'SOCIAL_EXPIRED');
  assert.equal((await f.request('/api/auth/login', 'POST', { email: f.profile.email, password: 'social-only' })).status, 401);
  assert.equal((await f.request('/api/auth/password', 'POST', { currentPassword: 'social-only', newPassword: 'new-password-123' }, signup.session)).data.error.code, 'SOCIAL_ACCOUNT');
  const again = await f.callback(await f.start('google', 'orders.html'));
  assert.match(again.location, /^\/login\.html\?social=success&next=orders.html$/); assert.ok(again.session);
  const current = await f.request('/api/session', 'GET', null, again.session);
  assert.equal(current.data.user.id, signup.data.user.id); assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM users').get().n, 1);
});

test('기존 이메일 계정과 다른 간편 로그인 계정은 같은 이메일로 합쳐지지 않는다', async t => {
  const f = await fixture(t);
  f.addUser(f.profile.email);
  const collision = await f.callback(await f.start('google'));
  assert.match(collision.location, /ACCOUNT_EXISTS/); assert.equal(collision.session, undefined);
  assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM social_identities').get().n, 0);
  f.profile.email = 'another@gmail.com';
  const google = await f.callback(await f.start('google'));
  assert.equal((await f.complete(google.cookie)).status, 200);
  const kakao = await f.callback(await f.start('kakao'));
  assert.match(kakao.location, /ACCOUNT_EXISTS/); assert.equal(kakao.session, undefined);
  assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM social_identities').get().n, 1);
  const check = await f.request('/api/auth/email/check', 'POST', { email: 'ANOTHER@GMAIL.COM' });
  assert.equal(check.data.available, false);
});

test('네이버 신규 가입은 동일 이메일의 인증번호 증명을 요구하고 한 번만 소비한다', async t => {
  const f = await fixture(t), callback = await f.callback(await f.start('naver'));
  const pending = await f.request('/api/auth/social/pending', 'GET', null, callback.cookie);
  assert.equal(pending.data.pending.needsEmailVerification, true);
  assert.equal((await f.complete(callback.cookie)).data.error.code, 'EMAIL_VERIFICATION_REQUIRED');
  const wrong = await f.proof('wrong@example.test');
  assert.equal((await f.complete(callback.cookie, { emailVerificationToken: wrong })).data.error.code, 'EMAIL_VERIFICATION_REQUIRED');
  const token = await f.proof();
  const done = await f.complete(callback.cookie, { emailVerificationToken: token });
  assert.equal(done.status, 200); assert.equal(done.data.user.authMethod, 'naver');
  assert.equal(f.db.sqlite.prepare('SELECT * FROM email_verifications WHERE token_hash=?').get(await digest(token)), undefined);
  assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM social_identities').get().n, 1);
  const again = await f.callback(await f.start('naver'));
  assert.ok(again.session); assert.match(again.location, /social=success/);
});

test('카카오 인증 상태·누락 이메일·공급자 취소·만료는 안전하게 처리한다', async t => {
  const f = await fixture(t);
  f.profile.valid = false;
  const unverified = await f.callback(await f.start('kakao'));
  assert.equal((await f.request('/api/auth/social/pending', 'GET', null, unverified.cookie)).data.pending.needsEmailVerification, true);
  assert.equal((await f.complete(unverified.cookie)).data.error.code, 'EMAIL_VERIFICATION_REQUIRED');
  f.profile.valid = true; f.profile.email = undefined;
  const missing = await f.callback(await f.start('kakao'));
  assert.match(missing.location, /SOCIAL_EMAIL_REQUIRED/);
  const cancelled = await f.start('kakao');
  const cancelResult = await f.request(`/api/auth/social/kakao/callback?state=${cancelled.state}&error=access_denied&error_description=unsafe`, 'GET', null, cancelled.cookie);
  assert.match(cancelResult.location, /SOCIAL_CANCELLED/); assert.doesNotMatch(cancelResult.location, /unsafe/);
  const expired = await f.start('google');
  f.db.sqlite.prepare("UPDATE social_sessions SET expires_at=0 WHERE kind='state'").run();
  assert.match((await f.callback(expired)).location, /SOCIAL_EXPIRED/);
});

test('동시 간편 가입·늦은 이메일 충돌·재사용 인증은 계정을 중복 생성하지 않는다', async t => {
  const f = await fixture(t);
  const first = await f.callback(await f.start('google'));
  const second = await f.callback(await f.start('google'));
  const results = await Promise.all([f.complete(first.cookie), f.complete(second.cookie)]);
  assert.equal(results.filter(r => r.status === 200).length, 1);
  assert.equal(results.filter(r => r.data.error?.code === 'ACCOUNT_EXISTS').length, 1);
  assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM users').get().n, 1);
  assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM social_identities').get().n, 1);
  f.profile = { ...f.profile, subject: 'subject-late', email: 'late@example.test' };
  const late = await f.callback(await f.start('google'));
  f.addUser('late@example.test', 'late-user');
  assert.equal((await f.complete(late.cookie)).data.error.code, 'ACCOUNT_EXISTS');
  assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM social_identities').get().n, 1);
});

test('공급자 오류와 가입 취소는 토큰을 남기거나 로그인으로 위장하지 않는다', async t => {
  const f = await fixture(t); f.tokenError = true;
  const error = await f.callback(await f.start('google'));
  assert.match(error.location, /SOCIAL_FAILED/); assert.equal(error.session, undefined);
  assert.equal(f.calls.length, 1);
  f.tokenError = false;
  const pending = await f.callback(await f.start('google'));
  assert.equal((await f.request('/api/auth/social/cancel', 'POST', {}, pending.cookie)).status, 200);
  assert.equal((await f.request('/api/auth/social/pending', 'GET', null, pending.cookie)).data.pending, null);
  assert.equal((await f.complete(pending.cookie)).data.error.code, 'SOCIAL_EXPIRED');
  const callback = await f.callback(await f.start('google'));
  const user = await f.complete(callback.cookie);
  assert.equal((await f.request('/api/auth/social/google/start', 'POST', {}, user.session)).data.error.code, 'ALREADY_SIGNED_IN');
});

test('Google 외부 이메일은 추가 인증하고 카카오 64비트 회원번호를 정확히 보관한다', async t => {
  const f = await fixture(t);
  f.profile.email = 'external@example.test';
  const google = await f.callback(await f.start('google'));
  assert.equal((await f.request('/api/auth/social/pending', 'GET', null, google.cookie)).data.pending.needsEmailVerification, true);
  assert.equal((await f.complete(google.cookie)).data.error.code, 'EMAIL_VERIFICATION_REQUIRED');
  f.rawKakao = '{"id":9223372036854775807,"kakao_account":{"email":"large@example.test","is_email_valid":true,"is_email_verified":true,"profile":{"nickname":"고객 9223372036854775807"}}}';
  const flow = await f.start('kakao');
  assert.equal(new URL(flow.data.url).searchParams.get('scope'), 'account_email,profile_nickname');
  const callback = await f.callback(flow);
  assert.equal((await f.complete(callback.cookie)).status, 200);
  const identity = f.db.sqlite.prepare("SELECT * FROM social_identities WHERE provider='kakao'").get();
  assert.equal(identity.subject, '9223372036854775807');
});
