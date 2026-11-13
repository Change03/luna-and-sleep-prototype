import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { access } from 'node:fs/promises';
import { loadConfig, ConfigurationError } from './config.mjs';
import { createShopServer } from './http.mjs';
import { openDatabase } from './sqlite.mjs';
import { createLocalBucket, createS3Bucket } from './bucket.mjs';
import { reconcilePendingPayments } from '../payments.mjs';

export async function startRuntime(config = loadConfig()) {
  await access(resolve(config.staticDirectory, 'index.html'));
  const db = await openDatabase({ filename: config.databasePath });
  let bucket, server, timer, pending = Promise.resolve(), stopped = false, reconciling = false;
  try {
    bucket = config.storage === 's3'
      ? createS3Bucket({ bucket: config.env.S3_BUCKET, region: config.env.AWS_REGION })
      : await createLocalBucket(config.mediaDirectory);
    const env = { ...config.env, DB: db, BUCKET: bucket };
    server = createShopServer({ config, env, onError: code => console.error('서버 요청 오류:', code) });
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(config.port, config.host, resolve); });
    if (!config.maintenance) {
      timer = setInterval(() => {
        if (stopped || reconciling) return;
        reconciling = true;
        pending = reconcilePendingPayments(env).then(result => {
          if (result.pending) console.warn('확인이 필요한 결제가 남아 있습니다:', result.pending);
        }).catch(() => console.error('결제 상태 재확인 실패')).finally(() => { reconciling = false; });
      }, 60000);
      timer.unref();
    }
    return { server, env, async close() {
      stopped = true; clearInterval(timer);
      const timeout = setTimeout(() => server.closeAllConnections(), 15000); timeout.unref();
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      clearTimeout(timeout); await server.drainRequests(); await pending; bucket.close?.(); db.close();
    } };
  } catch (error) { clearInterval(timer); server?.close(); bucket?.close?.(); db.close(); throw error; }
}

async function main() {
  const config = loadConfig(), runtime = await startRuntime(config);
  console.log(`루나앤슬립 AWS 실행 준비 완료: ${config.origin} / ${config.maintenance ? '이전 점검 모드' : '운영 모드'}`);
  let closing = false;
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => {
    if (closing) return; closing = true;
    try { await runtime.close(); } catch { process.exitCode = 1; }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error('서버를 시작하지 못했습니다:', error instanceof ConfigurationError ? error.message : error.code || error.name); process.exitCode = 1; });
}
