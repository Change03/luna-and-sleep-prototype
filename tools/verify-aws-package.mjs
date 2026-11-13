import { cp, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = await mkdtemp(join(tmpdir(), 'luna-aws-package-'));
async function run(args, cwd) {
  await new Promise((resolve, reject) => {
    const process = spawn(globalThis.process.execPath, args, { cwd, stdio: 'inherit', windowsHide: true });
    process.once('error', reject);
    process.once('exit', code => code === 0 ? resolve() : reject(new Error('AWS 운영 묶음 검증 실패')));
  });
}
try {
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error('npm run aws:verify-package로 실행해 주세요.');
  await run(['tools/prepare-storefront.mjs'], root);
  const docker = await readFile(join(root, 'Dockerfile.aws'), 'utf8');
  const runtime = docker.split(/^FROM .+$/m).at(-1);
  for (const line of runtime.split(/\r?\n/)) {
    const match = line.match(/^COPY (?!-)(\S+) (\.\/\S+)$/);
    if (!match) continue;
    const source = resolve(root, match[1]), destination = resolve(output, match[2]);
    for (const [base, file] of [[root, source], [output, destination]]) {
      const child = relative(base, file);
      if (child.startsWith('..') || isAbsolute(child)) throw new Error('게시 경로가 허용 범위를 벗어납니다.');
    }
    await mkdir(dirname(destination), { recursive: true });
    await cp(source, destination, { recursive: true });
  }
  await cp(join(root, 'public'), join(output, 'public'), { recursive: true });
  for (const file of ['package.json', 'package-lock.json']) await cp(join(root, 'deploy/aws', file), join(output, file));
  await run([npm, 'ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], output);
  await run(['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { randomBytes } from 'node:crypto';
    import { loadConfig } from './server/runtime/config.mjs';
    import { startRuntime } from './server/runtime/index.mjs';
    const token = randomBytes(32).toString('hex');
    const config = loadConfig({ AUTH_SECRET: token, ADMIN_BOOTSTRAP_TOKEN: token });
    config.port = 0;
    const runtime = await startRuntime(config);
    config.origin = 'http://127.0.0.1:' + runtime.server.address().port;
    runtime.env.AUTH_BASE_URL = config.origin;
    try {
      assert.equal((await fetch(config.origin + '/')).status, 200);
      assert.equal((await fetch(config.origin + '/api/health')).status, 200);
      const response = await fetch(config.origin + '/api/admin/bootstrap', {
        method: 'POST', headers: { Origin: config.origin, 'X-Luna-Request': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ setupToken: token, email: 'package@example.test', password: token, name: '배포 검사' })
      });
      assert.equal(response.status, 200);
      const store = await (await fetch(config.origin + '/api/storefront')).json();
      assert.equal(store.products.length, 54);
      assert.equal((await fetch(new URL(store.products[0].image, config.origin))).status, 200);
      console.log('운영 전용 패키지로 서버·DB·관리자 생성·상품 이미지 검사 통과');
    } finally { await runtime.close(); }
  `], output);
} finally {
  if (dirname(output) !== resolve(tmpdir()) || !output.split(/[\\/]/).at(-1).startsWith('luna-aws-package-')) throw new Error('임시 폴더 경로가 올바르지 않습니다.');
  await rm(output, { recursive: true, force: true });
}
