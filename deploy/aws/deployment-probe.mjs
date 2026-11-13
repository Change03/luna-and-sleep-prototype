import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export class DeploymentProbeError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
function fail(code, message) { throw new DeploymentProbeError(code, message); }

export async function inspectDeploymentDatabase({ filename, migrationsDirectory }) {
  const file = resolve(filename), directory = resolve(migrationsDirectory);
  const info = await lstat(file).catch(() => null);
  if (!info?.isFile() || info.isSymbolicLink() || info.size === 0) fail('DATABASE_MISSING', '기존 운영 DB 파일이 없습니다. 새 DB를 만들지 않습니다.');
  const entries = await readdir(directory, { withFileTypes: true });
  const sqlEntries = entries.filter(entry => entry.name.endsWith('.sql'));
  if (!sqlEntries.length || sqlEntries.some(entry => !entry.isFile() || !/^\d{4}_[a-zA-Z0-9_-]+\.sql$/.test(entry.name))) {
    fail('SCHEMA_FILES_INVALID', '배포 이미지의 DB 변경 파일 목록을 확인해 주세요.');
  }
  const expected = await Promise.all(sqlEntries.sort((a, b) => a.name.localeCompare(b.name)).map(async entry => ({
    name: entry.name,
    sha256: createHash('sha256').update((await readFile(resolve(directory, entry.name), 'utf8')).replaceAll('\r\n', '\n')).digest('hex'),
  })));
  const db = new DatabaseSync(file, { readOnly: true, enableForeignKeyConstraints: true });
  try {
    db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=10000; BEGIN;');
    const required = ['_luna_migrations', 'products', 'variants', 'users', 'orders', 'settings'];
    const names = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name));
    if (required.some(name => !names.has(name))) fail('DATABASE_INCOMPLETE', '운영 DB의 필수 테이블이 없습니다.');
    const applied = db.prepare('SELECT name,sha256 FROM _luna_migrations ORDER BY name').all();
    if (JSON.stringify(applied.map(row => ({ name: row.name, sha256: row.sha256 }))) !== JSON.stringify(expected)) {
      fail('SCHEMA_CHANGE_REQUIRES_REVIEW', 'DB 구조 변경은 자동 배포하지 않습니다. 별도 마이그레이션 점검이 필요합니다.');
    }
    const integrity = db.prepare('PRAGMA quick_check').all();
    if (integrity.length !== 1 || integrity[0].quick_check !== 'ok' || db.prepare('PRAGMA foreign_key_check').all().length) {
      fail('DATABASE_INTEGRITY_FAILED', '운영 DB 무결성 확인에 실패했습니다.');
    }
    const counts = Object.fromEntries(['products', 'variants', 'users', 'orders'].map(name => [name, Number(db.prepare(`SELECT COUNT(*) n FROM ${name}`).get().n)]));
    counts.admins = Number(db.prepare("SELECT COUNT(*) n FROM users WHERE role='admin'").get().n);
    if (counts.admins < 1) fail('ADMIN_MISSING', '기존 관리자 계정이 없는 DB에는 배포하지 않습니다.');
    const content = db.prepare("SELECT value,revision FROM settings WHERE key='content'").get();
    let parsed;
    try { parsed = JSON.parse(content?.value); } catch { fail('CONTENT_MISSING', '기존 상점 콘텐츠를 확인하지 못했습니다.'); }
    if (!parsed?.site || typeof parsed.site !== 'object' || !parsed.settings || typeof parsed.settings !== 'object') {
      fail('CONTENT_MISSING', '기존 상점 콘텐츠를 확인하지 못했습니다.');
    }
    return {
      ok: true,
      schemaSha256: createHash('sha256').update(JSON.stringify(expected)).digest('hex'),
      migrations: expected.length,
      counts,
      contentRevision: Number(content.revision),
    };
  } finally { if (db.isTransaction) db.exec('ROLLBACK'); db.close(); }
}

if (process.argv[1] === '-' || (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)) {
  try {
    if (process.argv.length !== 4) fail('INVALID_ARGUMENT', 'DB 파일과 이미지의 스키마 폴더가 필요합니다.');
    console.log(JSON.stringify(await inspectDeploymentDatabase({ filename: process.argv[2], migrationsDirectory: process.argv[3] })));
  } catch (error) {
    console.error(JSON.stringify({ ok: false, code: error instanceof DeploymentProbeError ? error.code : 'PROBE_FAILED', message: error instanceof DeploymentProbeError ? error.message : '배포 전 DB 검사를 완료하지 못했습니다.' }));
    process.exitCode = 1;
  }
}
