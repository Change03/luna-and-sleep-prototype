import { DatabaseSync, backup } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm, stat, lstat, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { S3Client, GetBucketVersioningCommand, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';

class BackupError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
function stop(code, message) { throw new BackupError(code, message); }
async function hashBody(body) {
  if (!body || typeof body[Symbol.asyncIterator] !== 'function') stop('INVALID_BACKUP_RESPONSE', '백업 저장소에서 파일을 확인하지 못했습니다.');
  const hash = createHash('sha256');
  let size = 0;
  for await (const bytes of body) { hash.update(bytes); size += bytes.length; }
  return { sha256: hash.digest('hex'), size };
}

export async function backupDatabase(options = {}) {
  const { filename, bucket, region = 'ap-northeast-2', prefix = 'aws-backups/', revision = '', now = new Date() } = options;
  if (!filename || typeof filename !== 'string' || filename === ':memory:') stop('DATABASE_REQUIRED', '지속 저장되는 SQLite 파일 경로가 필요합니다.');
  if (typeof bucket !== 'string' || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) stop('BUCKET_REQUIRED', '백업할 비공개 S3 버킷을 설정해 주세요.');
  if (typeof prefix !== 'string' || !/^aws-backups\/(?:[a-zA-Z0-9_-]+\/)*$/.test(prefix)) stop('INVALID_BACKUP_PREFIX', '백업 경로는 aws-backups/ 아래의 폴더여야 합니다.');
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) stop('INVALID_DATE', '백업 시간이 올바르지 않습니다.');
  if (revision && !/^[a-f0-9]{7,64}$/.test(revision)) stop('INVALID_REVISION', '소스 버전에는 Git 커밋 식별자만 입력해 주세요.');
  const source = resolve(filename), sourceStat = await lstat(source).catch(() => null);
  if (!sourceStat?.isFile() || sourceStat.isSymbolicLink()) stop('DATABASE_REQUIRED', '백업할 SQLite 파일이 없습니다. 새 빈 DB는 만들지 않습니다.');
  const client = options.client || new S3Client({ region });
  let database, temporaryRoot;
  try {
    const versioning = await client.send(new GetBucketVersioningCommand({ Bucket: bucket }));
    if (versioning.Status !== 'Enabled') stop('VERSIONING_REQUIRED', '상품 사진과 백업을 보존하도록 S3 버전 관리를 먼저 켜 주세요.');
    temporaryRoot = await mkdtemp(join(options.temporaryDirectory || tmpdir(), 'luna-backup-'));
    const snapshotPath = join(temporaryRoot, 'store.sqlite');
    await chmod(temporaryRoot, 0o700);
    database = new DatabaseSync(source, { readOnly: true });
    database.exec('PRAGMA busy_timeout=10000');
    if (!database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='products'").get()) stop('INVALID_DATABASE', '쇼핑몰 데이터베이스가 아닙니다.');
    await backup(database, snapshotPath);
    database.close();
    database = null;
    await chmod(snapshotPath, 0o600);
    const check = new DatabaseSync(snapshotPath, { readOnly: true });
    try {
      const rows = check.prepare('PRAGMA quick_check').all();
      if (rows.length !== 1 || rows[0].quick_check !== 'ok') stop('BACKUP_INTEGRITY_FAILED', 'SQLite 백업 무결성 확인에 실패했습니다.');
      const foreignKeys = check.prepare('PRAGMA foreign_key_check').all();
      if (foreignKeys.length) stop('BACKUP_INTEGRITY_FAILED', '데이터베이스 참조 관계를 확인해 주세요.');
    } finally { check.close(); }
    const expected = await hashBody(createReadStream(snapshotPath)), fileSize = (await stat(snapshotPath)).size;
    if (expected.size !== fileSize) stop('BACKUP_INTEGRITY_FAILED', '백업 파일 크기가 변경되었습니다.');
    const stamp = now.toISOString().replace(/[:.]/g, '-'), key = `${prefix}${stamp}-${randomUUID()}/store.sqlite`;
    const upload = createReadStream(snapshotPath);
    let stored;
    try {
      stored = await client.send(new PutObjectCommand({
        Bucket: bucket, Key: key, Body: upload, ContentLength: fileSize,
        ContentType: 'application/vnd.sqlite3', ServerSideEncryption: 'AES256',
        ChecksumSHA256: Buffer.from(expected.sha256, 'hex').toString('base64'),
        Metadata: { sha256: expected.sha256, format: 'luna-runtime-backup-v1' },
      }));
    } finally { upload.destroy(); }
    const downloaded = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key, ...(stored.VersionId ? { VersionId: stored.VersionId } : {}) }));
    const actual = await hashBody(downloaded.Body);
    if (actual.size !== expected.size || actual.sha256 !== expected.sha256) stop('S3_VERIFICATION_FAILED', 'S3에 저장한 백업을 다시 읽은 결과가 원본과 다릅니다. 이 백업은 복구용으로 사용하지 마세요.');
    const manifest = {
      format: 'luna-runtime-backup', formatVersion: 1, createdAt: now.toISOString(),
      sourceRevision: revision || null,
      database: { key, size: expected.size, sha256: expected.sha256, versionId: stored.VersionId || null },
      media: { bucket, prefix: 'media/', storage: 'versioned-s3', includedInDatabaseBackup: false },
      runtimeEnvironmentSecretsIncluded: false,
      restoreNotice: 'DB와 같은 앱 버전 및 기존 AUTH_SECRET이 필요합니다. 사진은 별도 S3 media/ 객체와 버전에서 보존합니다. 실결제 주문 발생 후 과거 DB로 바로 되돌리지 마세요.',
    };
    const manifestKey = key.replace(/store\.sqlite$/, 'manifest.json');
    await client.send(new PutObjectCommand({ Bucket: bucket, Key: manifestKey, Body: JSON.stringify(manifest, null, 2) + '\n', ContentType: 'application/json', ServerSideEncryption: 'AES256' }));
    return { ok: true, bucket, manifestKey, database: manifest.database };
  } finally {
    database?.close();
    if (temporaryRoot) await rm(temporaryRoot, { recursive: true, force: true });
    if (!options.client) client.destroy();
  }
}

async function main() {
  if (process.argv.includes('--help')) {
    console.log('AWS DB 백업: node tools/aws-backup.mjs\n필수 환경 변수: SQLITE_PATH, S3_BUCKET. 선택: AWS_REGION, BACKUP_PREFIX, SOURCE_REVISION.\n현재 SQLite를 일관된 스냅샷으로 만들고 비공개 S3에 올린 뒤 다시 읽어 SHA-256을 확인합니다. S3 버전 관리가 켜져 있어야 합니다.');
    return;
  }
  if (process.argv.length > 2) stop('INVALID_ARGUMENT', '추가 인수 대신 서버 환경 변수로 설정해 주세요.');
  console.log(JSON.stringify(await backupDatabase({ filename: process.env.SQLITE_PATH, bucket: process.env.S3_BUCKET, region: process.env.AWS_REGION, prefix: process.env.BACKUP_PREFIX || 'aws-backups/', revision: process.env.SOURCE_REVISION || '' })));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(error instanceof BackupError ? `${error.code}: ${error.message}` : 'BACKUP_FAILED: 백업을 완료하지 못했습니다. 디스크 공간·S3 연결·권한을 확인해 주세요.');
    process.exitCode = 1;
  });
}
