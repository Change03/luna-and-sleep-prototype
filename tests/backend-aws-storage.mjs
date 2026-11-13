import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { openDatabase } from '../server/runtime/sqlite.mjs';
import { createLocalBucket, createS3Bucket } from '../server/runtime/bucket.mjs';
import { seedCatalog } from '../server/catalog.mjs';
import { createOrder } from '../server/orders.mjs';

async function workspace(t) {
  const directory = await mkdtemp(join(tmpdir(), 'luna-aws-storage-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('AWS SQLite는 재시작 후 콘텐츠와 스키마 이력을 유지하고 백업 파일로 복구된다', async t => {
  const directory = await workspace(t), filename = join(directory, 'shop.sqlite');
  let db = await openDatabase({ filename });
  assert.equal((await db.prepare('PRAGMA foreign_keys').first()).foreign_keys, 1);
  assert.equal((await db.prepare('PRAGMA journal_mode').first()).journal_mode, 'wal');
  const migrationCount = await db.prepare('SELECT COUNT(*) count FROM _luna_migrations').first('count');
  assert.equal(migrationCount, 5);
  await db.prepare('INSERT INTO settings(key,value,revision) VALUES (?,?,?)').bind('content-check', '<p>관리자가 수정한 상세</p>', 3).run();
  const snapshot = await db.backup(join(directory, 'snapshot.sqlite'));
  await assert.rejects(db.backup(snapshot), /이미 존재/);
  db.close();
  db = await openDatabase({ filename });
  assert.deepEqual(await db.prepare('SELECT * FROM settings WHERE key=?').bind('content-check').first(), { key: 'content-check', value: '<p>관리자가 수정한 상세</p>', revision: 3 });
  assert.equal(await db.prepare('SELECT COUNT(*) count FROM _luna_migrations').first('count'), migrationCount);
  db.close();
  const restored = await openDatabase({ filename: snapshot });
  assert.equal(await restored.prepare('SELECT value FROM settings WHERE key=?').bind('content-check').first('value'), '<p>관리자가 수정한 상세</p>');
  restored.close();
});

test('AWS SQLite는 마지막 재고 동시 주문을 하나만 승인하고 실패한 주문 전체를 되돌린다', async t => {
  const directory = await workspace(t), db = await openDatabase({ filename: join(directory, 'shop.sqlite') });
  try {
  await seedCatalog(db);
  await db.prepare('INSERT INTO users(id,email,name,password_hash,role,created_at,terms_accepted_at) VALUES (?,?,?,?,?,?,?)').bind('buyer', 'buyer@example.test', '테스트 구매자', 'test-not-a-real-hash', 'customer', 1, 1).run();
  await db.prepare('UPDATE variants SET stock=1,price=25000 WHERE id=?').bind('mink-default').run();
  const input = { items: [{ productId: 'mink', variantId: 'mink-default', quantity: 1 }], acceptTest: true, shipping: { name: '구매자', phone: '010-0000-0000', postcode: '12345', address: '테스트 주소', addressDetail: '', memo: '' } };
  const orders = await Promise.allSettled(['a', 'b'].map(idempotencyKey => createOrder(db, { id: 'buyer' }, { ...input, idempotencyKey })));
  assert.equal(orders.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(orders.filter(item => item.status === 'rejected').length, 1);
  assert.equal(await db.prepare('SELECT COUNT(*) n FROM orders').first('n'), 1);
  assert.equal(await db.prepare('SELECT COUNT(*) n FROM order_items').first('n'), 1);
  assert.equal(await db.prepare('SELECT stock FROM variants WHERE id=?').bind('mink-default').first('stock'), 0);
  await assert.rejects(db.batch([
    db.prepare('INSERT INTO settings(key,value,revision) VALUES (?,?,1)').bind('rollback-check', 'not-saved'),
    db.prepare('UPDATE variants SET stock=-1 WHERE id=?').bind('mink-default'),
  ]), /CHECK/);
  assert.equal(await db.prepare('SELECT value FROM settings WHERE key=?').bind('rollback-check').first(), null);
  const results = await db.batch([
    db.prepare('SELECT stock FROM variants WHERE id=?').bind('mink-default'),
    db.prepare('UPDATE variants SET stock=2 WHERE id=?').bind('missing'),
  ]);
  assert.deepEqual(results[0].results, [{ stock: 0 }]);
  assert.equal(results[1].meta.changes, 0);
  const removed = await db.prepare('DELETE FROM variants WHERE id=? RETURNING id').bind('missing').first();
  assert.equal(removed, null);
  } finally { db.close(); }
});

test('DB 변경 파일 실패는 원자적으로 롤백되고 적용된 파일 변조는 차단한다', async t => {
  const directory = await workspace(t), migrationsDirectory = join(directory, 'migrations'), filename = join(directory, 'shop.sqlite');
  await mkdir(migrationsDirectory);
  const first = 'CREATE TABLE saved(id INTEGER PRIMARY KEY, value TEXT);';
  await writeFile(join(migrationsDirectory, '0000_initial.sql'), first);
  let db = await openDatabase({ filename, migrationsDirectory });
  await db.prepare('INSERT INTO saved(id,value) VALUES (1,?)').bind('keep-me').run();
  db.close();
  await writeFile(join(migrationsDirectory, '0001_next.sql'), 'CREATE TABLE undone(id INTEGER); INSERT INTO missing_table VALUES (1);');
  await assert.rejects(openDatabase({ filename, migrationsDirectory }), /0001_next.sql/);
  const raw = new DatabaseSync(filename);
  assert.equal(raw.prepare("SELECT name FROM sqlite_master WHERE name='undone'").get(), undefined);
  assert.equal(raw.prepare('SELECT COUNT(*) n FROM _luna_migrations').get().n, 1);
  raw.close();
  await writeFile(join(migrationsDirectory, '0001_next.sql'), 'ALTER TABLE saved ADD COLUMN note TEXT;');
  db = await openDatabase({ filename, migrationsDirectory });
  assert.equal(await db.prepare('SELECT value FROM saved').first('value'), 'keep-me');
  db.close();
  await writeFile(join(migrationsDirectory, '0000_initial.sql'), first + '\nSELECT 1;');
  await assert.rejects(openDatabase({ filename, migrationsDirectory }), /변경되거나 누락/);
});

test('결제 스키마 업데이트는 기존 주문과 주문 품목 참조를 유지한다', async t => {
  const directory = await workspace(t), migrationsDirectory = join(directory, 'migrations'), filename = join(directory, 'shop.sqlite');
  await mkdir(migrationsDirectory);
  const source = new URL('../drizzle/', import.meta.url), files = (await readdir(source)).filter(name => name.endsWith('.sql')).sort();
  for (const name of files.slice(0, 2)) await writeFile(join(migrationsDirectory, name), await readFile(new URL(name, source)));
  let db = await openDatabase({ filename, migrationsDirectory });
  await seedCatalog(db);
  await db.prepare('INSERT INTO users(id,email,name,password_hash,role,created_at,terms_accepted_at) VALUES (?,?,?,?,?,?,?)').bind('buyer', 'buyer@example.test', '구매자', 'test-hash', 'customer', 1, 1).run();
  await db.prepare('UPDATE variants SET stock=2,price=25000 WHERE id=?').bind('mink-default').run();
  const order = await createOrder(db, { id: 'buyer' }, { idempotencyKey: 'old-order', acceptTest: true, items: [{ productId: 'mink', variantId: 'mink-default', quantity: 1 }], shipping: { name: '구매자', phone: '010-0000-0000', postcode: '12345', address: '테스트 주소' } });
  db.close();
  for (const name of files.slice(2)) await writeFile(join(migrationsDirectory, name), await readFile(new URL(name, source)));
  db = await openDatabase({ filename, migrationsDirectory });
  assert.equal(await db.prepare('SELECT id FROM orders').first('id'), order.id);
  assert.equal(await db.prepare('SELECT order_id FROM order_items').first('order_id'), order.id);
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results, []);
  db.close();
});

test('로컬 이미지 저장소는 바이트·메타데이터를 재시작 후 유지하고 경로 탈출을 막는다', async t => {
  const directory = await workspace(t), folder = join(directory, 'media');
  let bucket = await createLocalBucket(folder);
  const data = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3]);
  const saved = await bucket.put('media/test.png', data, { httpMetadata: { contentType: 'image/png' }, customMetadata: { uploader: 'admin' } });
  bucket = await createLocalBucket(folder);
  const metadata = await bucket.head('media/test.png');
  assert.equal(metadata.size, data.byteLength);
  assert.equal(metadata.etag, saved.etag);
  assert.equal(metadata.httpMetadata.contentType, 'image/png');
  assert.equal(metadata.customMetadata.uploader, 'admin');
  assert.deepEqual(Buffer.from(await new Response((await bucket.get('media/test.png')).body).arrayBuffer()), data);
  await bucket.put('media/test.png', Buffer.from('updated'));
  assert.equal(await new Response((await bucket.get('media/test.png')).body).text(), 'updated');
  assert.equal(await bucket.head('media/missing.png'), null);
  assert.equal(await bucket.get('uncreated/missing.png'), null);
  for (const key of ['../secret', 'media/../../secret', '/etc/passwd', 'media\\secret', 'media//secret', 'media/./secret', 'media/.../secret', 'media/CON']) {
    await assert.rejects(bucket.put(key, data), /경로/);
    await assert.rejects(bucket.get(key), /경로/);
  }
  const files = await readdir(join(folder, 'media'));
  assert.deepEqual(files, ['test.png.object']);
});

test('S3 어댑터는 비공개 암호화 업로드와 스트리밍을 사용하고 권한 오류를 숨기지 않는다', async () => {
  const commands = [];
  const data = Buffer.from('uploaded-image');
  const client = { async send(command) {
    commands.push(command);
    if (command.input.Key === 'media/missing.png') throw Object.assign(new Error('missing'), { name: 'NoSuchKey', $metadata: { httpStatusCode: 404 } });
    if (command.input.Key === 'media/denied.png') throw Object.assign(new Error('denied'), { name: 'AccessDenied', $metadata: { httpStatusCode: 403 } });
    if (command.constructor.name === 'PutObjectCommand') return { ETag: '"fake-etag"' };
    return { Body: Readable.from([data]), ContentLength: data.byteLength, ETag: '"fake-etag"', ContentType: 'image/png', Metadata: { uploader: 'admin' } };
  } };
  const bucket = createS3Bucket({ bucket: 'luna-test-bucket', region: 'ap-northeast-2', client });
  assert.equal((await bucket.put('media/test.png', data, { httpMetadata: { contentType: 'image/png' }, customMetadata: { uploader: 'admin' } })).etag, 'fake-etag');
  assert.equal(commands[0].input.ServerSideEncryption, 'AES256');
  assert.equal(commands[0].input.ACL, undefined);
  assert.equal(commands[0].input.Bucket, 'luna-test-bucket');
  const result = await bucket.get('media/test.png');
  assert.deepEqual(Buffer.from(await new Response(result.body).arrayBuffer()), data);
  assert.equal(result.size, data.byteLength);
  assert.equal((await bucket.head('media/test.png')).etag, 'fake-etag');
  assert.equal(await bucket.head('media/missing.png'), null);
  assert.equal(await bucket.get('media/missing.png'), null);
  await assert.rejects(bucket.get('media/denied.png'), /denied/);
  await assert.rejects(bucket.head('media/denied.png'), /denied/);
  await assert.rejects(bucket.put('../secret', data), /경로/);
});
