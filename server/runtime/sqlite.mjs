import { DatabaseSync, backup as sqliteBackup } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, link, lstat, mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultMigrations = fileURLToPath(new URL('../../drizzle/', import.meta.url));
const statements = new WeakMap();

function rowObject(row) {
  return row ? Object.fromEntries(Object.entries(row)) : null;
}

function parameters(args) {
  return args.map(value => {
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (typeof value === 'boolean') return Number(value);
    if (value === undefined) throw new TypeError('SQL 값에 undefined를 사용할 수 없습니다.');
    return value;
  });
}

function statement(db, sql, args = []) {
  const compiled = db.sqlite.prepare(sql);
  const state = { db, compiled, args: parameters(args) };
  const wrapper = {
    bind(...values) { return statement(db, sql, values); },
    async first(column) {
      const row = rowObject(compiled.get(...state.args));
      if (column === undefined) return row;
      if (row === null) return null;
      if (!Object.hasOwn(row, column)) throw new Error('조회 결과에 요청한 열이 없습니다.');
      return row[column];
    },
    async all() { return execute(state); },
    async run() { return execute(state); },
  };
  statements.set(wrapper, state);
  return wrapper;
}

function execute({ db, compiled, args }) {
  const before = db.sqlite.prepare('SELECT total_changes() AS total').get().total;
  let results = [], lastRowId = 0;
  if (compiled.columns().length) {
    results = compiled.all(...args).map(rowObject);
  } else {
    const result = compiled.run(...args);
    lastRowId = Number(result.lastInsertRowid);
  }
  const changes = db.sqlite.prepare('SELECT total_changes() AS total').get().total - before;
  return { success: true, results, meta: { changes: Number(changes), last_row_id: lastRowId } };
}

async function migrate(sqlite, directory) {
  const files = (await readdir(directory)).filter(name => /^\d{4}_[a-zA-Z0-9_-]+\.sql$/.test(name)).sort();
  if (!files.length) throw new Error('DB 스키마 파일이 없습니다.');
  const migrations = await Promise.all(files.map(async name => {
    const sql = await readFile(resolve(directory, name), 'utf8');
    return { name, sql, hash: createHash('sha256').update(sql.replaceAll('\r\n', '\n')).digest('hex') };
  }));
  const ledger = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='_luna_migrations'").get();
  if (!ledger && sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' LIMIT 1").get()) {
    throw new Error('이전 기록이 없는 기존 DB입니다. 새 AWS DB를 만들고 콘텐츠 이전 도구를 사용해 주세요.');
  }
  sqlite.exec('CREATE TABLE IF NOT EXISTS _luna_migrations (name TEXT PRIMARY KEY, sha256 TEXT NOT NULL, applied_at INTEGER NOT NULL)');
  const applied = sqlite.prepare('SELECT name,sha256 FROM _luna_migrations ORDER BY name').all();
  for (let index = 0; index < applied.length; index++) {
    if (applied[index].name !== migrations[index]?.name || applied[index].sha256 !== migrations[index]?.hash) {
      throw new Error('적용된 DB 스키마 파일이 변경되거나 누락되었습니다. 기존 파일을 복구하고 새 변경 파일을 추가해 주세요.');
    }
  }
  for (const migration of migrations.slice(applied.length)) {
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      sqlite.exec(migration.sql);
      if (sqlite.prepare('PRAGMA foreign_key_check').all().length) throw new Error('DB 스키마 변경 후 참조 관계가 일치하지 않습니다.');
      sqlite.prepare('INSERT INTO _luna_migrations(name,sha256,applied_at) VALUES (?,?,?)').run(migration.name, migration.hash, Date.now());
      sqlite.exec('COMMIT');
    } catch (error) {
      if (sqlite.isTransaction) sqlite.exec('ROLLBACK');
      throw new Error(`DB 스키마 적용에 실패했습니다: ${migration.name}`, { cause: error });
    }
  }
  sqlite.exec('PRAGMA foreign_keys=ON');
}

export async function openDatabase({ filename, migrationsDirectory = defaultMigrations } = {}) {
  if (typeof filename !== 'string' || !filename.trim()) throw new Error('영구 DB 파일 경로를 지정해 주세요.');
  const path = filename === ':memory:' ? filename : resolve(filename);
  if (path !== ':memory:') {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const info = await lstat(path).catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
    if (info && (!info.isFile() || info.isSymbolicLink())) throw new Error('DB 경로에는 일반 파일만 사용할 수 있습니다.');
  }
  const sqlite = new DatabaseSync(path, { enableForeignKeyConstraints: true, enableDoubleQuotedStringLiterals: false });
  try {
    sqlite.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;');
    await migrate(sqlite, resolve(migrationsDirectory));
    if (path !== ':memory:') await chmod(path, 0o600);
  } catch (error) {
    sqlite.close();
    throw error;
  }
  const db = {
    sqlite,
    filename: path,
    prepare(sql) { return statement(db, sql); },
    async batch(items) {
      if (!Array.isArray(items)) throw new TypeError('DB 일괄 처리에는 쿼리 목록이 필요합니다.');
      const states = items.map(item => {
        const state = statements.get(item);
        if (!state || state.db !== db) throw new TypeError('같은 DB에서 준비한 쿼리만 일괄 처리할 수 있습니다.');
        return state;
      });
      if (!states.length) return [];
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        // 트랜잭션 중에는 await하지 않아 다른 요청의 쿼리가 끼어들지 않게 합니다. 스껄
        const results = states.map(execute);
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        if (sqlite.isTransaction) sqlite.exec('ROLLBACK');
        throw error;
      }
    },
    async backup(destination) {
      const target = resolve(destination);
      if (target === path) throw new Error('백업 대상은 현재 DB와 달라야 합니다.');
      const existing = await lstat(target).catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
      if (existing) throw new Error('백업 대상 파일이 이미 존재합니다. 새로운 파일명을 사용해 주세요.');
      await mkdir(dirname(target), { recursive: true, mode: 0o700 });
      const temporary = `${target}.${randomUUID()}.tmp`;
      try {
        await sqliteBackup(sqlite, temporary);
        await chmod(temporary, 0o600);
        const verification = new DatabaseSync(temporary, { readOnly: true });
        try {
          if (verification.prepare('PRAGMA quick_check').get().quick_check !== 'ok' || verification.prepare('PRAGMA foreign_key_check').all().length) {
            throw new Error('DB 백업 무결성 검증에 실패했습니다.');
          }
        } finally { verification.close(); }
        await link(temporary, target);
        return target;
      } finally { await rm(temporary, { force: true }); }
    },
    close() { sqlite.close(); },
  };
  return db;
}
