import { spawn } from 'node:child_process';
import { mkdtemp, rm, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { smokeImage } from './ci-image-smoke.mjs';

const repository = 'Change03/luna-and-sleep-prototype';
const account = '879512791764';
const region = 'ap-northeast-2';
const registry = `${account}.dkr.ecr.${region}.amazonaws.com`;
const imageRepository = 'luna-and-sleep';
const instanceId = 'i-01ea0c2aca94e8ab0';
const documentName = 'LunaAndSleep-Deploy';
const origin = 'https://lunaandsleep.co.kr';
const pending = new Set(['Pending', 'InProgress', 'Delayed']);
const terminal = new Set(['Cancelled', 'TimedOut', 'Failed', 'Cancelling']);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

function run(command, args, { input, env = process.env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('exit', code => {
      if (code === 0) resolve(stdout.trim());
      else { const error = new Error(`${command} 명령 실패: ${stderr.slice(-1800)}`); error.stderr = stderr; reject(error); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

async function aws(args) {
  return run('aws', [...args, '--region', region, '--no-cli-pager', '--output', 'json']);
}

async function summary(message) {
  console.log(message);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${message}\n\n`);
}

export function deploymentContext(env) {
  if (env.GITHUB_REPOSITORY !== repository || env.GITHUB_REF !== 'refs/heads/production' || !['push', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME)) {
    throw new Error('이 저장소의 production 브랜치만 운영 배포할 수 있습니다.');
  }
  if (!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA || '')) throw new Error('배포 코드 버전 형식이 잘못됐습니다.');
  return env.GITHUB_SHA;
}

async function currentProduction(revision) {
  const response = await fetch(`https://api.github.com/repos/${repository}/git/ref/heads/production`, {
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, 'X-GitHub-Api-Version': '2022-11-28' },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error('production 최신 버전을 확인하지 못해 배포를 중단합니다.');
  return (await response.json()).object?.sha === revision;
}

export async function waitForCommand({ readInvocation, sleep = pause, now = Date.now, timeoutMs = 22 * 60 * 1000, onState = () => {} }) {
  const deadline = now() + timeoutMs;
  let previous;
  while (now() < deadline) {
    let invocation;
    try { invocation = await readInvocation(); }
    catch (error) {
      if (!/InvocationDoesNotExist/.test(error.stderr || '')) throw error;
      await sleep(5000); continue;
    }
    const status = invocation.Status;
    if (status !== previous) { onState(status); previous = status; }
    if (status === 'Success') {
      if (invocation.ResponseCode !== 0) throw new Error('배포 명령이 성공으로 표시됐지만 종료 코드가 올바르지 않습니다.');
      return invocation;
    }
    if (terminal.has(status)) throw new Error(`AWS 배포 상태: ${status}. 서버의 배포 기록에서 이전 코드 복구 결과를 확인해 주세요.`);
    if (!pending.has(status)) throw new Error(`알 수 없는 AWS 배포 상태: ${status}`);
    await sleep(5000);
  }
  throw new Error('배포 상태 확인 시간이 초과됐습니다. 서버 명령은 계속 실행 중일 수 있으므로 AWS 기록을 먼저 확인하세요.');
}

export async function verifyPublicRelease(revision, fetchImpl = fetch) {
  const read = path => fetchImpl(new URL(path, origin), { cache: 'no-store', signal: AbortSignal.timeout(15000) });
  const healthResponse = await read(`/api/health?deployment=${revision}`);
  if (!healthResponse.ok) throw new Error('배포 후 HTTPS 상태 확인에 실패했습니다.');
  const health = await healthResponse.json();
  if (!health.ok || health.sourceRevision !== revision) throw new Error('운영 사이트에서 요청한 코드 버전을 확인하지 못했습니다.');
  for (const path of ['/', '/admin.html']) if (!(await read(path)).ok) throw new Error(`배포 후 화면 확인 실패: ${path}`);
  if ((await read('/api/admin/products')).status !== 401) throw new Error('관리자 인증 경계 확인에 실패했습니다.');
  const response = await read('/api/storefront');
  if (!response.ok) throw new Error('상품 조회에 실패했습니다.');
  const store = await response.json();
  if (!Array.isArray(store.products) || !store.products.length) throw new Error('상품 목록이 비어 있습니다.');
  const product = store.products.find(item => /^\/api\/media\//.test(item.image)) || store.products[0];
  const photoUrl = new URL(product.image, origin);
  if (photoUrl.origin !== origin) throw new Error('검사할 상품 사진 주소가 사이트 밖을 가리킵니다.');
  const photo = await read(photoUrl);
  if (!photo.ok || !/^image\//.test(photo.headers.get('content-type') || '') || !(await photo.arrayBuffer()).byteLength) throw new Error('배포 후 상품 사진 조회에 실패했습니다.');
  return { products: store.products.length, sourceRevision: health.sourceRevision };
}

async function main() {
  const revision = deploymentContext(process.env);
  if (!await currentProduction(revision)) { await summary('더 최신 production 코드가 있어 이 배포는 건너뛰었습니다.'); return; }
  const dockerConfig = await mkdtemp(join(tmpdir(), 'luna-ci-docker-'));
  const dockerEnv = { ...process.env, DOCKER_CONFIG: dockerConfig };
  try {
    const password = await run('aws', ['ecr', 'get-login-password', '--region', region, '--no-cli-pager']);
    await run('docker', ['login', '--username', 'AWS', '--password-stdin', registry], { input: password, env: dockerEnv });
    const taggedImage = `${registry}/${imageRepository}:${revision}`;
    let digest;
    try {
      const existing = JSON.parse(await aws(['ecr', 'describe-images', '--repository-name', imageRepository, '--image-ids', `imageTag=${revision}`]));
      digest = existing.imageDetails?.[0]?.imageDigest;
    } catch (error) { if (!/ImageNotFoundException/.test(error.stderr || '')) throw error; }
    if (digest) {
      if (!/^sha256:[a-f0-9]{64}$/.test(digest)) throw new Error('기존 이미지의 불변 식별자가 올바르지 않습니다.');
      const existingImage = `${registry}/${imageRepository}@${digest}`;
      await run('docker', ['pull', existingImage], { env: dockerEnv });
      await smokeImage(existingImage, revision);
      await summary('같은 커밋의 등록된 불변 이미지를 다시 검사해 사용합니다.');
    } else {
      const sourceImage = `luna-and-sleep-ci:${revision}`;
      const label = await run('docker', ['image', 'inspect', '--format', '{{index .Config.Labels "org.opencontainers.image.revision"}}', sourceImage]);
      if (label !== revision) throw new Error('검사한 이미지와 배포 코드 버전이 다릅니다.');
      await run('docker', ['tag', sourceImage, taggedImage]);
      await run('docker', ['push', taggedImage], { env: dockerEnv });
      const published = JSON.parse(await aws(['ecr', 'describe-images', '--repository-name', imageRepository, '--image-ids', `imageTag=${revision}`]));
      digest = published.imageDetails?.[0]?.imageDigest;
    }
    if (!/^sha256:[a-f0-9]{64}$/.test(digest || '')) throw new Error('등록된 이미지의 불변 식별자를 확인하지 못했습니다.');
    if (!await currentProduction(revision)) { await summary('이미지 검사 중 더 최신 production 코드가 반영되어 서버 교체는 건너뛰었습니다.'); return; }
    const result = JSON.parse(await aws(['ssm', 'send-command', '--document-name', documentName, '--instance-ids', instanceId,
      '--parameters', JSON.stringify({ Revision: [revision], ImageDigest: [digest] }), '--timeout-seconds', '120',
      '--comment', `Luna production ${revision}`]));
    const commandId = result.Command?.CommandId;
    if (!/^[a-f0-9-]{36}$/.test(commandId || '')) throw new Error('AWS 배포 명령 번호를 확인하지 못했습니다.');
    await summary(`배포 코드: \`${revision}\` · AWS 명령: \`${commandId}\``);
    await waitForCommand({
      readInvocation: async () => JSON.parse(await aws(['ssm', 'get-command-invocation', '--command-id', commandId, '--instance-id', instanceId])),
      onState: state => console.log(`AWS 배포 진행: ${state}`),
    });
    const verified = await verifyPublicRelease(revision);
    await summary(`AWS 배포와 HTTPS 검사를 완료했습니다. 상품 ${verified.products}개 조회, 관리자 인증, 상품 사진을 확인했습니다. DB와 업로드 파일은 기존 저장소를 계속 사용합니다.`);
  } finally { await rm(dockerConfig, { recursive: true, force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(async error => { await summary(`배포 실패: ${error.message}`); process.exitCode = 1; });
}
