import test from 'node:test';
import assert from 'node:assert/strict';
import { Script, createContext } from 'node:vm';
import { deploymentContext, waitForCommand, verifyPublicRelease } from '../tools/ci-deploy.mjs';
import { imageSmokeProbe } from '../tools/ci-image-smoke.mjs';

const revision = 'a'.repeat(40);
const validContext = { GITHUB_REPOSITORY: 'Change03/luna-and-sleep-prototype', GITHUB_REF: 'refs/heads/production', GITHUB_EVENT_NAME: 'push', GITHUB_SHA: revision };

test('실제 Docker에 전달하는 이미지 검사 코드는 정규식 이스케이프를 보존하고 끝까지 실행된다', async () => {
  const assembled = new Script(imageSmokeProbe());
  const messages = [], errors = [], fakeProcess = { env: { SOURCE_REVISION: revision }, exitCode: 0 };
  const context = createContext({
    require: name => { assert.equal(name, 'node:assert/strict'); return assert; },
    process: fakeProcess, URL, AbortSignal, setTimeout,
    console: { log: value => messages.push(value), error: value => errors.push(value) },
    fetch: async url => {
      const path = new URL(url).pathname;
      if (path === '/api/health') return Response.json({ ok: true, sourceRevision: revision, paymentMode: 'toss_test' });
      if (path === '/api/storefront') return Response.json({ products: [{ image: 'assets/photo.jpg' }] });
      if (path === '/api/admin/products') return new Response('', { status: 401 });
      if (path === '/.env') return new Response('', { status: 404 });
      if (path === '/assets/photo.jpg') return new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/jpeg' } });
      return new Response('<html></html>');
    },
  });
  await assembled.runInContext(context);
  assert.equal(fakeProcess.exitCode, 0);
  assert.deepEqual(errors, []);
  assert.equal(messages.length, 1);
});

test('운영 배포는 지정 저장소 production의 push와 수동 실행만 허용한다', () => {
  assert.equal(deploymentContext(validContext), revision);
  assert.equal(deploymentContext({ ...validContext, GITHUB_EVENT_NAME: 'workflow_dispatch' }), revision);
  for (const override of [
    { GITHUB_REPOSITORY: 'fork/luna-and-sleep-prototype' },
    { GITHUB_REF: 'refs/heads/feedback-v2' },
    { GITHUB_EVENT_NAME: 'pull_request' },
    { GITHUB_SHA: 'main; echo unsafe' },
  ]) assert.throws(() => deploymentContext({ ...validContext, ...override }));
});

test('AWS 명령 조회 전파 지연을 기다린 뒤 종료 코드까지 확인한다', async () => {
  const states = [Object.assign(new Error('later'), { stderr: 'InvocationDoesNotExist' }), { Status: 'Pending' }, { Status: 'InProgress' }, { Status: 'Success', ResponseCode: 0 }];
  let time = 0;
  const observed = [];
  const result = await waitForCommand({
    readInvocation: async () => { const value = states.shift(); if (value instanceof Error) throw value; return value; },
    now: () => time, sleep: async ms => { time += ms; }, onState: state => observed.push(state),
  });
  assert.equal(result.ResponseCode, 0);
  assert.deepEqual(observed, ['Pending', 'InProgress', 'Success']);
});

test('서버 배포 실패와 취소와 시간 초과를 성공으로 처리하지 않는다', async () => {
  for (const Status of ['Failed', 'TimedOut', 'Cancelled', 'Cancelling', 'Unexpected']) {
    await assert.rejects(waitForCommand({ readInvocation: async () => ({ Status }), sleep: async () => {} }));
  }
  await assert.rejects(waitForCommand({ readInvocation: async () => ({ Status: 'Success', ResponseCode: 1 }) }), /종료 코드/);
  const denied = Object.assign(new Error('권한 없음'), { stderr: 'AccessDeniedException' });
  await assert.rejects(waitForCommand({ readInvocation: async () => { throw denied; } }), /권한 없음/);
});

test('명령 확인 제한 시간을 넘기면 실행 중일 가능성을 알리고 중단한다', async () => {
  let time = 0;
  await assert.rejects(waitForCommand({
    readInvocation: async () => ({ Status: 'InProgress' }),
    now: () => time, sleep: async ms => { time += ms; }, timeoutMs: 10000,
  }), /계속 실행 중일 수/);
  assert.equal(time, 10000);
});

function publicFixture({ healthRevision = revision, adminStatus = 401, imageStatus = 200 } = {}) {
  const requests = [];
  return { requests, fetch: async url => {
    const path = new URL(url).pathname;
    requests.push(path);
    if (path === '/api/health') return Response.json({ ok: true, sourceRevision: healthRevision });
    if (path === '/api/storefront') return Response.json({ products: [{ image: 'assets/old.jpg' }, { image: '/api/media/managed.jpg' }] });
    if (path === '/api/admin/products') return new Response('', { status: adminStatus });
    if (path === '/api/media/managed.jpg') return new Response(new Uint8Array([1, 2, 3]), { status: imageStatus, headers: { 'Content-Type': 'image/jpeg' } });
    return new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } });
  } };
}

test('배포 확인은 코드 버전과 관리자 인증 및 실제 업로드 사진 응답을 검사한다', async () => {
  const fixture = publicFixture();
  assert.deepEqual(await verifyPublicRelease(revision, fixture.fetch), { products: 2, sourceRevision: revision });
  assert.ok(fixture.requests.includes('/api/media/managed.jpg'));
  assert.ok(fixture.requests.includes('/api/admin/products'));
});

test('이전 코드가 남거나 관리자 인증 또는 업로드 사진이 깨지면 배포 확인이 실패한다', async () => {
  await assert.rejects(verifyPublicRelease(revision, publicFixture({ healthRevision: 'b'.repeat(40) }).fetch), /코드 버전/);
  await assert.rejects(verifyPublicRelease(revision, publicFixture({ adminStatus: 200 }).fetch), /인증 경계/);
  await assert.rejects(verifyPublicRelease(revision, publicFixture({ imageStatus: 503 }).fetch), /상품 사진/);
});
