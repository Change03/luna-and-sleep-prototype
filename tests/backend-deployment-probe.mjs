import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { inspectDeploymentDatabase } from '../deploy/aws/deployment-probe.mjs';
import { openDatabase } from '../server/runtime/sqlite.mjs';
import { seedCatalog } from '../server/catalog.mjs';

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'luna-deployment-probe-'));
  const filename = join(directory, 'store.sqlite'), migrationsDirectory = join(directory, 'drizzle');
  await mkdir(migrationsDirectory);
  const source = new URL('../drizzle/', import.meta.url);
  for (const name of await readdir(source)) if (name.endsWith('.sql')) await writeFile(join(migrationsDirectory, name), await readFile(new URL(name, source)));
  const db = await openDatabase({ filename, migrationsDirectory });
  await seedCatalog(db);
  await db.prepare('INSERT INTO users(id,email,name,password_hash,role,created_at,terms_accepted_at) VALUES (?,?,?,?,?,?,?)')
    .bind('deployment-admin', 'private-admin@example.test', '관리자 이름', 'private-password-hash', 'admin', 1, 1).run();
  await db.prepare("UPDATE products SET data=json_set(data,'$.name',?,'$.detailHtml',?,'$.image',?) WHERE id='mink'")
    .bind('관리자가 수정한 담요', '<p>관리자가 등록한 상세 HTML</p>', '/api/media/admin-photo.jpg').run();
  await db.prepare("UPDATE settings SET value=json_set(value,'$.site.hero.slides[0].image',?),revision=7 WHERE key='content'")
    .bind('/api/media/admin-banner.jpg').run();
  t.after(async () => { db.close(); await rm(directory, { recursive: true, force: true }); });
  return { directory, filename, migrationsDirectory, db };
}

function contentSnapshot(db) {
  return JSON.stringify({
    products: db.sqlite.prepare('SELECT * FROM products ORDER BY id').all(),
    variants: db.sqlite.prepare('SELECT * FROM variants ORDER BY id').all(),
    settings: db.sqlite.prepare('SELECT * FROM settings ORDER BY key').all(),
    users: db.sqlite.prepare('SELECT * FROM users ORDER BY id').all(),
    ledger: db.sqlite.prepare('SELECT * FROM _luna_migrations ORDER BY name').all(),
  });
}

test('배포 검사는 실행 중 WAL DB의 관리자 상품·사진·HTML·배너를 변경하지 않는다', async t => {
  const shop = await fixture(t), before = contentSnapshot(shop.db);
  const report = await inspectDeploymentDatabase(shop);
  assert.equal(report.ok, true);
  assert.equal(report.counts.products, 54);
  assert.equal(report.counts.variants, 54);
  assert.equal(report.counts.admins, 1);
  assert.equal(report.contentRevision, 7);
  assert.match(report.schemaSha256, /^[a-f0-9]{64}$/);
  assert.equal(contentSnapshot(shop.db), before);
  assert.doesNotMatch(JSON.stringify(report), /private-admin|password-hash|관리자 이름|상세 HTML|admin-photo|admin-banner/);
  await shop.db.prepare("UPDATE variants SET stock=41 WHERE id='mink-default'").run();
  await inspectDeploymentDatabase(shop);
  assert.equal(await shop.db.prepare("SELECT stock FROM variants WHERE id='mink-default'").first('stock'), 41);
});

test('새 DB 변경 파일이 있으면 운영 DB에 적용하지 않고 자동 배포를 중단한다', async t => {
  const shop = await fixture(t), before = contentSnapshot(shop.db);
  await writeFile(join(shop.migrationsDirectory, '0005_new_column.sql'), 'ALTER TABLE products ADD COLUMN must_not_apply TEXT;');
  await assert.rejects(inspectDeploymentDatabase(shop), { code: 'SCHEMA_CHANGE_REQUIRES_REVIEW' });
  assert.equal(contentSnapshot(shop.db), before);
  assert.equal(shop.db.sqlite.prepare("SELECT COUNT(*) n FROM pragma_table_info('products') WHERE name='must_not_apply'").get().n, 0);
});

test('기존 DB 변경 파일 수정·누락은 이전 앱 복귀 호환성이 없어 차단한다', async t => {
  const shop = await fixture(t), before = contentSnapshot(shop.db);
  const first = (await readdir(shop.migrationsDirectory)).sort()[0];
  const path = join(shop.migrationsDirectory, first), original = await readFile(path, 'utf8');
  await writeFile(path, original + '\nSELECT 1;\n');
  await assert.rejects(inspectDeploymentDatabase(shop), { code: 'SCHEMA_CHANGE_REQUIRES_REVIEW' });
  await writeFile(path, original);
  await rm(path);
  await assert.rejects(inspectDeploymentDatabase(shop), { code: 'SCHEMA_CHANGE_REQUIRES_REVIEW' });
  assert.equal(contentSnapshot(shop.db), before);
});

test('줄바꿈 차이는 같은 스키마로 판단한다', async t => {
  const shop = await fixture(t);
  const before = await inspectDeploymentDatabase(shop);
  for (const name of await readdir(shop.migrationsDirectory)) {
    const path = join(shop.migrationsDirectory, name);
    await writeFile(path, (await readFile(path, 'utf8')).replaceAll('\r\n', '\n').replaceAll('\n', '\r\n'));
  }
  assert.equal((await inspectDeploymentDatabase(shop)).schemaSha256, before.schemaSha256);
});

test('운영 DB가 없으면 빈 DB를 만들지 않는다', async t => {
  const shop = await fixture(t), filename = join(shop.directory, 'missing.sqlite');
  await assert.rejects(inspectDeploymentDatabase({ ...shop, filename }), { code: 'DATABASE_MISSING' });
  await assert.rejects(stat(filename), { code: 'ENOENT' });
});

test('다른 빈 DB와 관리자·상점 설정이 누락된 DB를 거부한다', async t => {
  const shop = await fixture(t), filename = join(shop.directory, 'unrelated.sqlite');
  const other = new DatabaseSync(filename); other.exec('CREATE TABLE unrelated(id TEXT)'); other.close();
  await assert.rejects(inspectDeploymentDatabase({ ...shop, filename }), { code: 'DATABASE_INCOMPLETE' });
  await shop.db.prepare("UPDATE users SET role='customer'").run();
  await assert.rejects(inspectDeploymentDatabase(shop), { code: 'ADMIN_MISSING' });
  await shop.db.prepare("UPDATE users SET role='admin'").run();
  await shop.db.prepare("DELETE FROM settings WHERE key='content'").run();
  await assert.rejects(inspectDeploymentDatabase(shop), { code: 'CONTENT_MISSING' });
});

test('외래키가 깨진 운영 DB에는 새 버전을 적용하지 않는다', async t => {
  const shop = await fixture(t);
  shop.db.sqlite.exec("PRAGMA foreign_keys=OFF; UPDATE variants SET product_id='missing-product' WHERE id='mink-default'; PRAGMA foreign_keys=ON;");
  await assert.rejects(inspectDeploymentDatabase(shop), { code: 'DATABASE_INTEGRITY_FAILED' });
});
