import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request as nodeRequest } from 'node:http';
import { loadConfig } from '../server/runtime/config.mjs';
import { createShopServer } from '../server/runtime/http.mjs';
import { startRuntime } from '../server/runtime/index.mjs';
import { passwordHash, digest } from '../server/security.mjs';
import { getContent } from '../server/catalog.mjs';
import { migrateContent } from '../tools/migrate-content.mjs';

const secret = 'aws-runtime-only-test-secret-32-characters';
const password = 'aws-runtime-only-test-password!';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jBqkAAAAASUVORK5CYII=', 'base64');

async function fixture(t, label, maintenance = true) {
  const root = await mkdtemp(join(tmpdir(), `luna-aws-${label}-`));
  const publicDirectory = join(root, 'public');
  await mkdir(join(publicDirectory, 'assets'), { recursive: true });
  await writeFile(join(publicDirectory, 'index.html'), '<!doctype html><title>루나앤슬립</title>');
  await writeFile(join(publicDirectory, 'product.html'), '<!doctype html><title>상품</title>');
  await writeFile(join(publicDirectory, 'assets', 'test.png'), png);
  const config = loadConfig({ AUTH_SECRET: secret, ADMIN_BOOTSTRAP_TOKEN: secret, SQLITE_PATH: join(root, 'store.sqlite'), MEDIA_DIRECTORY: join(root, 'media'), STATIC_DIRECTORY: publicDirectory, PAYMENT_MODE: 'test', APP_MAINTENANCE: String(maintenance) });
  config.port = 0;
  let runtime;
  async function start() {
    runtime = await startRuntime(config);
    config.origin = `http://127.0.0.1:${runtime.server.address().port}`;
    runtime.env.AUTH_BASE_URL = config.origin;
  }
  await start();
  t.after(async () => { await runtime.close(); await rm(root, { recursive: true, force: true }); });
  async function api(path, { method = 'GET', data, cookie, form } = {}) {
    const headers = { Origin: config.origin, 'X-Luna-Request': '1' };
    if (cookie) headers.Cookie = cookie;
    if (data !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(config.origin + path, { method, headers, body: form || (data !== undefined ? JSON.stringify(data) : undefined) });
    return { response, data: response.headers.get('content-type')?.includes('json') ? await response.json() : null, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  }
  return { root, config, api, get runtime() { return runtime; }, async restart() { await runtime.close(); await start(); } };
}
async function administrator(shop) {
  await shop.runtime.env.DB.prepare('INSERT INTO users(id,email,name,password_hash,role,created_at,terms_accepted_at) VALUES (?,?,?,?,?,?,?)')
    .bind('aws-admin', 'admin@example.test', '이전 관리자', await passwordHash(password, secret), 'admin', 1, 1).run();
  const login = await shop.api('/api/auth/login', { method: 'POST', data: { email: 'admin@example.test', password } });
  assert.equal(login.response.status, 200);
  return login.cookie;
}
function simplifyImages(value) {
  if (typeof value === 'string') return value.replace(/\/?assets\/[a-zA-Z0-9_./-]+\.(?:webp|png|jpg|jpeg)/g, 'assets/test.png');
  if (Array.isArray(value)) return value.map(simplifyImages);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, simplifyImages(item)]));
  return value;
}

test('AWS 설정은 HTTPS·인증 비밀값·영구 저장 연결을 검증하고 실결제를 기본 차단한다', () => {
  assert.throws(() => loadConfig({}), /AUTH_SECRET/);
  assert.throws(() => loadConfig({ AUTH_SECRET: secret, APP_ORIGIN: 'http://shop.example' }), /HTTPS/);
  assert.throws(() => loadConfig({ AUTH_SECRET: secret, APP_ORIGIN: 'https://shop.example', MEDIA_STORAGE: 'local' }), /S3/);
  assert.throws(() => loadConfig({ AUTH_SECRET: secret, APP_MAINTENANCE: 'yes' }), /true/);
  const config = loadConfig({ AUTH_SECRET: secret });
  assert.equal(config.maintenance, true);
  assert.equal(config.env.PAYMENT_MODE, 'toss_test');
  assert.equal(config.env.LIVE_PAYMENTS_ENABLED, 'false');
  assert.throws(() => loadConfig({ AUTH_SECRET: secret, AUTH_BASE_URL: 'https://other.example' }), /같아야/);
});

test('AWS HTTP 서버는 실제 관리자 로그인·상세 경로·점검 모드·비공개 파일 차단을 처리한다', async t => {
  const shop = await fixture(t, 'http');
  const admin = await administrator(shop);
  assert.equal((await shop.api('/api/admin/products', { cookie: admin })).response.status, 200);
  assert.equal((await shop.api('/api/admin/products')).response.status, 401);
  assert.equal((await shop.api('/api/orders', { method: 'POST', data: {} })).data.error.code, 'STORE_PREPARING');
  assert.equal((await shop.api('/api/auth/register', { method: 'POST', data: {} })).response.status, 503);
  for (const path of ['/', '/index.html', '/product?id=aws-mink', '/product.html?id=aws-mink', '/assets/test.png']) {
    assert.equal((await fetch(shop.config.origin + path)).status, 200, path);
  }
  for (const path of ['/.env', '/server/catalog-seed.json', '/store.sqlite', '/assets/..%5c..%5cstore.sqlite', '/assets/%00secret']) {
    assert.equal((await fetch(shop.config.origin + path)).status, 404, path);
  }
  const wrongHost = await new Promise((resolve, reject) => {
    const req = nodeRequest(shop.config.origin + '/api/health', { headers: { Host: 'evil.test' } }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject); req.end();
  });
  assert.equal(wrongHost, 421);
  const csrf = await fetch(shop.config.origin + '/api/auth/login', { method: 'POST', headers: { Origin: 'https://evil.test', 'X-Luna-Request': '1', 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(csrf.status, 403);
  const head = await fetch(shop.config.origin + '/assets/test.png', { method: 'HEAD' });
  assert.equal((await head.arrayBuffer()).byteLength, 0);
  assert.equal(Number(head.headers.get('content-length')), png.length);
});

test('배포 상태는 실행 중인 정확한 코드 버전을 보여 주고 잘못된 환경 값은 노출하지 않는다', async t => {
  const shop = await fixture(t, 'release-health');
  assert.equal((await shop.api('/api/health')).data.sourceRevision, null);
  shop.runtime.env.SOURCE_REVISION = 'a'.repeat(40);
  const health = await shop.api('/api/health');
  assert.equal(health.response.status, 200);
  assert.equal(health.data.sourceRevision, 'a'.repeat(40));
  assert.equal(health.data.ok, true);
  shop.runtime.env.SOURCE_REVISION = 'not-a-commit-do-not-expose';
  assert.equal((await shop.api('/api/health')).data.sourceRevision, null);
});

test('프록시 IP는 기본적으로 무시하고 실제 연결 주소로 덮어쓰며 여러 쿠키를 보존한다', async t => {
  const config = { origin: 'https://shop.example', trustProxy: false, maintenance: false };
  let received;
  const server = createShopServer({ config, env: {}, apiHandler: async request => {
    received = request;
    const headers = new Headers(); headers.append('Set-Cookie', 'one=a; Secure'); headers.append('Set-Cookie', 'two=b; Secure');
    return new Response('ok', { headers });
  } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const call = () => new Promise((resolve, reject) => {
    const req = nodeRequest({ host: '127.0.0.1', port: server.address().port, path: '/api/test', headers: { Host: 'shop.example', 'cf-connecting-ip': '198.51.100.4', 'x-forwarded-for': '198.51.100.5, 192.0.2.8', 'x-forwarded-proto': 'http' } }, res => { res.resume(); res.on('end', () => resolve(res)); });
    req.on('error', reject); req.end();
  });
  assert.equal((await call()).headers['set-cookie'].length, 2);
  assert.equal(received.url, 'https://shop.example/api/test');
  assert.equal(received.headers.get('cf-connecting-ip'), '127.0.0.1');
  assert.equal(received.headers.get('x-forwarded-for'), null);
  config.trustProxy = true;
  await call(); assert.equal(received.headers.get('cf-connecting-ip'), '192.0.2.8');
});

test('실행 중인 두 AWS 서버 사이로 관리자 상품·사진·HTML·배너를 옮기고 재시작 후에도 유지한다', async t => {
  const source = await fixture(t, 'source'), target = await fixture(t, 'target');
  const sourceCookie = await administrator(source); await administrator(target);
  const form = new FormData(); form.set('file', new Blob([png], { type: 'image/png' }), '상품.png');
  const uploaded = await source.api('/api/admin/media', { method: 'POST', form, cookie: sourceCookie });
  assert.equal(uploaded.response.status, 201);
  const picture = uploaded.data.url;
  const product = { id: 'aws-mink', name: '관리자가 수정한 겨울 담요', category: 'blanket', description: 'AWS 이전 보존 검사', status: 'active', image: picture,
    gallery: [{ src: picture, alt: '변경한 대표 사진' }], detailImages: [{ src: picture, alt: '관리자 상세' }], detailHtml: `<section><p>업로드한 HTML 상세</p><img src="${picture}"></section>`,
    variants: [{ id: 'aws-mink-cream', name: '크림 / 대형', image: picture, price: 39000, stock: 7, active: true }, { id: 'aws-mink-hidden', name: '품절 옵션', image: null, price: 42000, stock: 0, active: false }], materialTags: ['microfiber'], seasons: ['winter'], channels: ['online'], collection: '26FW', badge: '겨울 추천', bestRank: 1 };
  assert.equal((await source.api('/api/admin/products', { method: 'POST', data: product, cookie: sourceCookie })).response.status, 201);
  const content = simplifyImages(await getContent(source.runtime.env.DB));
  content.site.hero.slides[0].image = picture; content.settings.theme.accent = '#456789'; content.settings.refundPolicy = '회사에서 수정한 반품 안내';
  assert.equal((await source.api('/api/admin/content', { method: 'PUT', data: content, cookie: sourceCookie })).response.status, 200);
  const options = { sourceOrigin: source.config.origin, targetOrigin: target.config.origin, sourceEmail: 'admin@example.test', targetEmail: 'admin@example.test', sourcePassword: password, targetPassword: password };
  const dry = await migrateContent(options); assert.equal(dry.completed, false);
  assert.equal((await target.runtime.env.DB.prepare('SELECT COUNT(*) total FROM products').first()).total, 0);
  const moved = await migrateContent({ ...options, apply: true }); assert.equal(moved.completed, true); assert.equal(moved.uploads, 1);
  await target.restart();
  const store = (await target.api('/api/storefront')).data, saved = store.products.find(p => p.id === product.id);
  assert.equal(saved.name, product.name); assert.equal(saved.variants[0].id, product.variants[0].id); assert.equal(saved.variants[0].stock, 7); assert.equal(saved.variants[0].price, 39000);
  assert.notEqual(saved.image, picture); assert.equal(saved.variants[0].image, saved.image);
  assert.equal(store.site.hero.slides[0].image, saved.image); assert.equal(store.settings.theme.accent, '#456789'); assert.equal(store.settings.refundPolicy, content.settings.refundPolicy);
  assert.deepEqual(Buffer.from(await (await fetch(target.config.origin + saved.image)).arrayBuffer()), png);
  const html = await fetch(target.config.origin + '/api/products/aws-mink/detail');
  assert.equal(html.status, 200); assert.match(await html.text(), /업로드한 HTML 상세/); assert.match(html.headers.get('content-security-policy'), /script-src 'none'/);
  const login = await target.api('/api/auth/login', { method: 'POST', data: { email: 'admin@example.test', password } });
  const adminProducts = (await target.api('/api/admin/products', { cookie: login.cookie })).data.products;
  assert.equal(adminProducts[0].variants.length, 2); assert.equal(adminProducts[0].variants[1].active, false);
});

test('고객 연결이 끊겨도 처리 중인 승인 저장이 끝나기 전에는 서버 종료 정리를 완료하지 않는다', async () => {
  let release, entered, completed = false, drained = false;
  const started = new Promise(resolve => { entered = resolve; });
  const pending = new Promise(resolve => { release = resolve; });
  const config = { origin: 'https://shop.example', trustProxy: false, maintenance: false };
  const server = createShopServer({ config, env: {}, apiHandler: async () => { entered(); await pending; completed = true; return new Response('saved'); } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const req = nodeRequest({ host: '127.0.0.1', port: server.address().port, path: '/api/test', headers: { Host: 'shop.example' } });
  req.on('error', () => {}); req.end();
  await started; req.destroy();
  await new Promise(resolve => server.close(resolve));
  const drain = server.drainRequests().then(() => { drained = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(completed, false); assert.equal(drained, false);
  release(); await drain;
  assert.equal(completed, true); assert.equal(drained, true);
});

test('AWS 실제 HTTP 주문에서도 마지막 재고는 한 번만 팔리고 중복 요청은 같은 주문을 반환한다', async t => {
  const shop = await fixture(t, 'orders', false), db = shop.runtime.env.DB;
  const admin = await administrator(shop);
  const product = { id: 'last-one', name: '마지막 담요', category: 'blanket', status: 'active', image: 'assets/test.png', variants: [{ id: 'last-one-cream', name: '크림', price: 29000, stock: 1, active: true }] };
  assert.equal((await shop.api('/api/admin/products', { method: 'POST', cookie: admin, data: product })).response.status, 201);
  const tokens = ['a'.repeat(64), 'b'.repeat(64)], users = ['first', 'second'];
  for (let i = 0; i < users.length; i++) {
    await db.prepare('INSERT INTO users(id,email,name,password_hash,role,created_at,terms_accepted_at) VALUES (?,?,?,?,?,?,?)').bind(users[i], users[i] + '@example.test', users[i], 'not-used', 'customer', 1, 1).run();
    await db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES (?,?,?,?)').bind(await digest(tokens[i]), users[i], Date.now() + 60000, Date.now()).run();
  }
  const input = { items: [{ productId: 'last-one', variantId: 'last-one-cream', quantity: 1 }], shipping: { name: '고객', phone: '010-0000-0000', postcode: '12345', address: '테스트 주소', addressDetail: '', memo: '' }, acceptTest: true, idempotencyKey: 'last-stock' };
  const results = await Promise.all(tokens.map(token => shop.api('/api/orders', { method: 'POST', data: input, cookie: `luna_session=${token}` })));
  assert.deepEqual(results.map(r => r.response.status).sort(), [201, 409]);
  assert.equal((await db.prepare('SELECT stock FROM variants WHERE id=?').bind('last-one-cream').first()).stock, 0);
  const winner = results.findIndex(r => r.response.status === 201);
  const duplicate = await shop.api('/api/orders', { method: 'POST', data: input, cookie: `luna_session=${tokens[winner]}` });
  assert.equal(duplicate.data.order.id, results[winner].data.order.id);
  assert.equal((await db.prepare('SELECT COUNT(*) total FROM orders').first()).total, 1);
});
