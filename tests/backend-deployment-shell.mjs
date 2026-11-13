import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, chmod, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const linux = process.platform === 'linux';
const oldRevision = 'a'.repeat(40), revision = 'b'.repeat(40);
const previousImage = `sha256:${'1'.repeat(64)}`, candidateImage = `sha256:${'2'.repeat(64)}`, digest = `sha256:${'3'.repeat(64)}`;

async function deployment(t, mode) {
  const root = await mkdtemp(join(tmpdir(), 'luna-deploy-shell-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const shop = join(root, 'shop'), stateDirectory = join(root, 'state'), bin = join(root, 'bin');
  await mkdir(join(shop, 'deploy/aws'), { recursive: true });
  await mkdir(bin);
  await writeFile(join(shop, 'deploy/aws/compose.yaml'), 'services: {}\n');
  await writeFile(join(shop, 'deploy/aws/.env'), 'AUTH_SECRET=must-stay-unchanged\nSOURCE_REVISION=' + oldRevision + '\n');
  await writeFile(join(root, 'probe.mjs'), 'not executed by mocked Docker');
  const dataPath = join(root, 'persistent-content.json');
  const data = JSON.stringify({ name: '관리자가 변경한 담요', detailHtml: '<p>등록한 상세</p>', photo: 'media/preserved.jpg', banner: 'media/banner.jpg' });
  await writeFile(dataPath, data);
  const mockState = join(root, 'mock-state.json');
  await writeFile(mockState, JSON.stringify({ image: previousImage, revision: oldRevision, events: [] }));
  const mock = `#!${process.execPath}
import fs from 'node:fs';
import path from 'node:path';
const command = path.basename(process.argv[1]), raw = process.argv.slice(2);
const file = ${JSON.stringify(mockState)}, shop = ${JSON.stringify(shop)}, mode = ${JSON.stringify(mode)};
const oldImage = ${JSON.stringify(previousImage)}, candidateImage = ${JSON.stringify(candidateImage)}, oldRevision = ${JSON.stringify(oldRevision)}, newRevision = ${JSON.stringify(revision)};
const state = JSON.parse(fs.readFileSync(file, 'utf8'));
const emit = value => process.stdout.write(typeof value === 'string' ? value : JSON.stringify(value));
function event(value) { state.events.push(value); fs.writeFileSync(file, JSON.stringify(state)); }
if (command === 'aws') { emit('test-login-password'); }
else if (command === 'df') { emit('Filesystem 1024-blocks Used Available Capacity Mounted on\\nmock 20000000 1 19000000 1% /\\n'); }
else if (command === 'sleep') { await new Promise(resolve => setTimeout(resolve, 5)); }
else if (command === 'curl') {
  const url = raw.find(value => /^https?:/.test(value));
  const output = raw.includes('--output') ? raw[raw.indexOf('--output') + 1] : null;
  const format = raw.includes('--write-out') ? raw[raw.indexOf('--write-out') + 1] : null;
  if (url.endsWith('/api/health')) emit({ ok: true, sourceRevision: state.image === oldImage ? null : state.revision });
  else if (url.endsWith('/api/storefront')) emit({ products: [{ image: '/api/media/preserved.jpg' }], site: {} });
  else if (url.includes('/api/media/')) {
    if (output) fs.writeFileSync(output, 'image-bytes');
    if (format) emit(mode === 'bad-media' && state.image === candidateImage ? 'text/html' : 'image/jpeg');
  } else if (format === '%{http_code}') emit(url.endsWith('/api/admin/products') ? '401' : '200');
  else throw new Error('Unexpected curl request');
} else if (command === 'docker') {
  const args = raw[0] === '--config' ? raw.slice(2) : raw;
  if (args[0] === 'volume' && args[1] === 'inspect') { event('volume-check'); emit([]); }
  else if (args[0] === 'inspect') {
    emit({ Image: state.image, State: { Running: true, Health: { Status: 'healthy' } }, Mounts: [{ Type: 'volume', Name: 'luna-store-data', Destination: '/data', RW: true }], Config: { Env: ['SQLITE_PATH=/data/store.sqlite','MEDIA_STORAGE=s3','S3_BUCKET=lunaandsleep-prod-media','APP_ORIGIN=https://lunaandsleep.co.kr','SOURCE_REVISION='+state.revision,'AUTH_SECRET=never-print-this-secret'] } });
  } else if (args[0] === 'image' && args[1] === 'tag') { event('pin-previous'); }
  else if (args[0] === 'image' && args[1] === 'inspect') emit(args.at(-1).includes('.Id') ? candidateImage : newRevision);
  else if (args[0] === 'login') { fs.readFileSync(0); event('registry-login'); }
  else if (args[0] === 'pull') { event('pull'); emit('downloaded'); }
  else if (args[0] === 'run') {
    fs.readFileSync(0);
    const image = args[args.indexOf('--entrypoint') + 2];
    event(image === candidateImage ? 'candidate-probe' : 'previous-probe');
    if (mode === 'schema-change' && image === candidateImage) process.exit(1);
    emit({ ok: true, migrations: 5, counts: { products: 54, admins: 1 } });
  } else if (args[0] === 'exec') {
    event('backup');
    if (mode === 'backup-failure') process.exit(1);
    emit({ ok: true, bucket: 'lunaandsleep-prod-media', manifestKey: 'aws-backups/check/manifest.json', database: { sha256: 'f'.repeat(64), versionId: 'backup-version', size: 307200 } });
  } else if (args[0] === 'compose' && args.includes('ps')) emit('app-container');
  else if (args[0] === 'compose' && args.includes('up')) {
    const override = JSON.parse(fs.readFileSync(path.join(shop, 'deploy/aws/live-release.yaml'), 'utf8'));
    const image = override.services.app.image;
    state.image = image === oldImage ? oldImage : candidateImage;
    state.revision = override.services.app.environment.SOURCE_REVISION;
    event(state.image === oldImage ? 'rollback' : 'replace');
    if (mode === 'replace-failure' && state.image === candidateImage) process.exit(1);
  } else throw new Error('Unexpected Docker command: '+args.join(' '));
} else throw new Error('Unexpected command');
`;
  for (const command of ['docker', 'aws', 'curl', 'df', 'sleep']) {
    const path = join(bin, command); await writeFile(path, mock); await chmod(path, 0o755);
  }
  const original = await readFile(new URL('../deploy/aws/deploy-release.sh', import.meta.url), 'utf8');
  const adapted = original
    .replace('export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin', `export PATH=${JSON.stringify(bin)}:$PATH`)
    .replace('${EUID}', '0')
    .replace('ROOT=/opt/luna-and-sleep', `ROOT=${JSON.stringify(shop)}`)
    .replace('PROBE=/usr/local/lib/luna-deploy/deployment-probe.mjs', `PROBE=${JSON.stringify(join(root, 'probe.mjs'))}`)
    .replace('STATE=/var/lib/luna-deploy', `STATE=${JSON.stringify(stateDirectory)}`)
    .replaceAll('/run/luna-deploy-auth.', `${root}/luna-deploy-auth.`)
    .replace('SECONDS+150', 'SECONDS+20');
  const script = join(root, 'deploy.sh'); await writeFile(script, adapted);
  const result = await new Promise((resolve, reject) => {
    const child = spawn('bash', [script, revision, digest], { env: { ...process.env, PATH: process.env.PATH }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', value => { stdout += value; }); child.stderr.on('data', value => { stderr += value; });
    child.once('error', reject); child.once('exit', code => resolve({ code, stdout, stderr }));
  });
  assert.doesNotMatch(result.stdout + result.stderr, /never-print-this-secret|test-login-password|must-stay-unchanged/);
  assert.equal(await readFile(dataPath, 'utf8'), data);
  assert.equal(await readFile(join(shop, 'deploy/aws/.env'), 'utf8'), 'AUTH_SECRET=must-stay-unchanged\nSOURCE_REVISION=' + oldRevision + '\n');
  const records = (await readdir(stateDirectory)).filter(name => name.endsWith('.jsonl'));
  const logs = (await readFile(join(stateDirectory, records[0]), 'utf8')).trim().split('\n').map(JSON.parse);
  return { ...result, state: JSON.parse(await readFile(mockState, 'utf8')), logs, shop };
}

test('배포 스크립트는 백업 후 앱만 교체하고 같은 데이터·설정을 보존한다', { skip: !linux }, async t => {
  const result = await deployment(t, 'success');
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.state.image, candidateImage);
  assert.ok(result.state.events.indexOf('backup') < result.state.events.indexOf('replace'));
  assert.equal(result.state.events.includes('rollback'), false);
  assert.equal(result.logs.at(-1).result, 'succeeded');
  assert.equal((await readFile(join(result.shop, '.deployed-revision'), 'utf8')).trim(), revision);
});

for (const mode of ['schema-change', 'backup-failure']) {
  test(`배포 스크립트는 ${mode}일 때 운영 앱 교체 전에 중단한다`, { skip: !linux }, async t => {
    const result = await deployment(t, mode);
    assert.notEqual(result.code, 0);
    assert.equal(result.state.image, previousImage);
    assert.equal(result.state.events.includes('replace'), false);
    assert.equal(result.state.events.includes('rollback'), false);
  });
}

for (const mode of ['replace-failure', 'bad-media']) {
  test(`배포 스크립트는 ${mode} 후 DB 복원 없이 이전 앱으로 복귀한다`, { skip: !linux }, async t => {
    const result = await deployment(t, mode);
    assert.notEqual(result.code, 0);
    assert.equal(result.state.image, previousImage);
    assert.equal(result.state.revision, oldRevision);
    assert.equal(result.state.events.at(-1), 'previous-probe');
    assert.equal(result.logs.some(record => record.result === 'restored_previous_image'), true);
    assert.equal((await readFile(join(result.shop, '.deployed-revision'), 'utf8')).trim(), oldRevision);
  });
}
