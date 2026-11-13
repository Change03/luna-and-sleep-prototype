import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { backupDatabase } from '../tools/aws-backup.mjs';

function fakeS3({ corrupt = false, versioning = 'Enabled' } = {}) {
  const objects = new Map(), calls = [];
  return {
    objects, calls,
    async send(command) {
      calls.push(command);
      const input = command.input, name = command.constructor.name;
      if (name === 'GetBucketVersioningCommand') return { Status: versioning };
      if (name === 'PutObjectCommand') {
        const parts = [];
        if (typeof input.Body === 'string') parts.push(Buffer.from(input.Body));
        else for await (const part of input.Body) parts.push(Buffer.from(part));
        objects.set(input.Key, Buffer.concat(parts));
        return { VersionId: 'verified-test-version' };
      }
      if (name === 'GetObjectCommand') return { Body: Readable.from([corrupt ? Buffer.from('broken') : objects.get(input.Key)]) };
      throw new Error(`unexpected command ${name}`);
    },
  };
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'luna-backup-test-'));
  const filename = join(root, 'store.sqlite'), database = new DatabaseSync(filename);
  database.exec('PRAGMA journal_mode=WAL; CREATE TABLE products(id TEXT PRIMARY KEY, name TEXT);');
  database.prepare('INSERT INTO products VALUES (?,?)').run('mink', '관리자가 변경한 담요');
  t.after(async () => { database.close(); await rm(root, { recursive: true, force: true }); });
  return { root, filename, database };
}

test('실행 중인 WAL DB를 S3에 일관되게 백업하고 원문과 해시를 검증한다', async t => {
  const { root, filename, database } = await fixture(t), client = fakeS3();
  const result = await backupDatabase({ filename, bucket: 'luna-private-store', client, temporaryDirectory: root });
  assert.equal(result.ok, true);
  assert.equal(client.calls[1].input.ServerSideEncryption, 'AES256');
  assert.equal(client.calls[2].input.VersionId, 'verified-test-version');
  assert.match(client.calls[1].input.ChecksumSHA256, /^[A-Za-z0-9+/]+=*$/);
  const saved = join(root, 'restored.sqlite');
  await writeFile(saved, client.objects.get(result.database.key));
  const restored = new DatabaseSync(saved, { readOnly: true });
  try { assert.equal(restored.prepare('SELECT name FROM products').get().name, '관리자가 변경한 담요'); }
  finally { restored.close(); }
  database.prepare('UPDATE products SET name=?').run('백업 뒤의 새 변경');
  const manifest = JSON.parse(client.objects.get(result.manifestKey));
  assert.equal(manifest.runtimeEnvironmentSecretsIncluded, false);
  assert.equal(manifest.media.includedInDatabaseBackup, false);
  assert.equal((await readdir(root)).some(name => name.startsWith('luna-backup-')), false);
});

test('원격 파일 검증 실패 시 완료 manifest를 만들지 않는다', async t => {
  const { root, filename } = await fixture(t), client = fakeS3({ corrupt: true });
  await assert.rejects(backupDatabase({ filename, bucket: 'luna-private-store', client, temporaryDirectory: root }), { code: 'S3_VERIFICATION_FAILED' });
  assert.equal([...client.objects.keys()].some(key => key.endsWith('manifest.json')), false);
  assert.equal((await readdir(root)).some(name => name.startsWith('luna-backup-')), false);
});

test('버전 관리가 꺼진 저장소, 잘못된 경로, 없는 DB로는 백업을 시작하지 않는다', async t => {
  const { root, filename } = await fixture(t), client = fakeS3({ versioning: 'Suspended' });
  await assert.rejects(backupDatabase({ filename, bucket: 'luna-private-store', client }), { code: 'VERSIONING_REQUIRED' });
  await assert.rejects(backupDatabase({ filename, bucket: 'luna-private-store', client, prefix: 'media/' }), { code: 'INVALID_BACKUP_PREFIX' });
  const missing = join(root, 'missing.sqlite');
  await assert.rejects(backupDatabase({ filename: missing, bucket: 'luna-private-store', client }), { code: 'DATABASE_REQUIRED' });
  await assert.rejects(readFile(missing), { code: 'ENOENT' });
  assert.equal(client.calls.length, 1);
});
