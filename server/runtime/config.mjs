import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
export class ConfigurationError extends Error {}

function flag(value, fallback, name) {
  if (value === undefined || value === '') return fallback;
  if (!['true', 'false'].includes(value)) throw new ConfigurationError(`${name}은 true 또는 false여야 합니다.`);
  return value === 'true';
}

export function loadConfig(input = process.env) {
  if (Number(process.versions.node.split('.')[0]) < 24) throw new ConfigurationError('AWS 서버 실행에는 Node.js 24 이상이 필요합니다.');
  const port = Number(input.PORT || 4180);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new ConfigurationError('PORT 설정을 확인해 주세요.');
  let url;
  try { url = new URL(input.APP_ORIGIN || `http://127.0.0.1:${port}`); }
  catch { throw new ConfigurationError('APP_ORIGIN에 쇼핑몰의 전체 주소를 입력해 주세요.'); }
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      !(url.protocol === 'https:' || url.protocol === 'http:' && localHosts.has(url.hostname))) {
    throw new ConfigurationError('APP_ORIGIN은 경로 없는 HTTPS 주소여야 합니다. 로컬 주소만 HTTP를 허용합니다.');
  }
  if (typeof input.AUTH_SECRET !== 'string' || input.AUTH_SECRET.length < 32) {
    throw new ConfigurationError('AUTH_SECRET에 32자 이상의 무작위 인증 비밀값을 설정해 주세요.');
  }
  if (input.ADMIN_BOOTSTRAP_TOKEN && input.ADMIN_BOOTSTRAP_TOKEN.length < 32) {
    throw new ConfigurationError('ADMIN_BOOTSTRAP_TOKEN은 32자 이상이어야 합니다.');
  }
  if (input.AUTH_BASE_URL && input.AUTH_BASE_URL.replace(/\/$/, '') !== url.origin) {
    throw new ConfigurationError('AUTH_BASE_URL과 APP_ORIGIN은 같아야 합니다.');
  }
  const storage = input.MEDIA_STORAGE || (localHosts.has(url.hostname) ? 'local' : 's3');
  if (!['local', 's3'].includes(storage)) throw new ConfigurationError('MEDIA_STORAGE는 local 또는 s3여야 합니다.');
  if (storage === 'local' && !localHosts.has(url.hostname)) throw new ConfigurationError('공개 AWS 주소에서는 S3 이미지 저장소를 설정해 주세요.');
  if (storage === 's3' && (!input.S3_BUCKET || !input.AWS_REGION)) throw new ConfigurationError('S3_BUCKET과 AWS_REGION을 설정해 주세요.');
  const dataDirectory = resolve(root, input.DATA_DIRECTORY || '.aws-local');
  const paymentMode = input.PAYMENT_MODE || 'toss_test';
  if (!['test', 'toss_test', 'live'].includes(paymentMode)) throw new ConfigurationError('PAYMENT_MODE 설정을 확인해 주세요.');
  const maintenance = flag(input.APP_MAINTENANCE, true, 'APP_MAINTENANCE');
  if (paymentMode === 'live' && input.LIVE_PAYMENTS_ENABLED === 'true' && maintenance) {
    throw new ConfigurationError('이전 점검 모드에서는 실결제를 켤 수 없습니다.');
  }
  return {
    origin: url.origin,
    host: input.HOST || '127.0.0.1',
    port,
    trustProxy: flag(input.TRUST_PROXY, false, 'TRUST_PROXY'),
    maintenance,
    storage,
    databasePath: resolve(root, input.SQLITE_PATH || resolve(dataDirectory, 'store.sqlite')),
    mediaDirectory: resolve(root, input.MEDIA_DIRECTORY || resolve(dataDirectory, 'media')),
    staticDirectory: resolve(root, input.STATIC_DIRECTORY || 'public'),
    env: { ...input, AUTH_BASE_URL: url.origin, PAYMENT_MODE: paymentMode, LIVE_PAYMENTS_ENABLED: input.LIVE_PAYMENTS_ENABLED || 'false' },
  };
}
