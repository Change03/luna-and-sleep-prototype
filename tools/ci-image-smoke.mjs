import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve(stdout.trim()) : reject(new Error(`실행 이미지 검사 실패: ${stderr.slice(-1800)}`)));
  });
}

export function imageSmokeProbe() {
  return String.raw`
      const assert = require('node:assert/strict');
      const origin = 'http://127.0.0.1:3000';
      async function check() {
        let response;
        for (let attempt = 0; attempt < 40; attempt++) {
          try { response = await fetch(origin + '/api/health', {signal:AbortSignal.timeout(2000)}); if(response.ok) break; } catch {}
          await new Promise(resolve=>setTimeout(resolve,500));
        }
        assert.equal(response?.status,200,'서버 시작');
        const health = await response.json();
        assert.equal(health.ok,true);
        assert.equal(health.sourceRevision,process.env.SOURCE_REVISION);
        assert.equal(health.paymentMode,'toss_test');
        for(const path of ['/','/admin.html','/product.html?id=mink']) assert.equal((await fetch(origin+path)).status,200,path);
        assert.equal((await fetch(origin+'/.env')).status,404);
        assert.equal((await fetch(origin+'/api/admin/products')).status,401);
        const store=await(await fetch(origin+'/api/storefront')).json();
        assert.ok(store.products.length>0);
        const image=new URL(store.products[0].image,origin);
        assert.equal(image.origin,origin);
        const photo=await fetch(image);
        assert.equal(photo.status,200);
        assert.match(photo.headers.get('content-type'),/^image\//);
        assert.ok((await photo.arrayBuffer()).byteLength>0);
      }
      check().then(()=>console.log('실행 이미지·정적 파일·인증 경계 검사 통과')).catch(e=>{console.error(e.message);process.exitCode=1});
  `;
}

export async function smokeImage(image, revision) {
  if (!/^[a-f0-9]{40}$/.test(revision) || !/^[a-zA-Z0-9][a-zA-Z0-9._:/@-]{0,250}$/.test(image)) throw new Error('이미지 또는 코드 버전 형식이 잘못됐습니다.');
  const label = await run(['image', 'inspect', '--format', '{{index .Config.Labels "org.opencontainers.image.revision"}}', image]);
  if (label !== revision) throw new Error('실행 이미지의 코드 버전이 검사 대상과 다릅니다.');
  let container;
  try {
    container = await run(['run', '--detach', '--network', 'none', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
      '--tmpfs', '/data:rw,noexec,nosuid,size=128m,uid=1000,gid=1000,mode=700', '--tmpfs', '/tmp:rw,noexec,nosuid,size=32m',
      '--env', `AUTH_SECRET=${randomBytes(32).toString('hex')}`, '--env', 'APP_ORIGIN=http://127.0.0.1:3000',
      '--env', 'MEDIA_STORAGE=local', '--env', 'MEDIA_DIRECTORY=/data/media', '--env', 'APP_MAINTENANCE=true',
      '--env', 'PAYMENT_MODE=toss_test', '--env', 'LIVE_PAYMENTS_ENABLED=false', '--env', `SOURCE_REVISION=${revision}`, image]);
    const probe = imageSmokeProbe();
    await run(['exec', container, 'node', '-e', probe]);
    console.log('독립된 임시 저장소에서 실제 배포 이미지 실행 검사를 통과했습니다.');
  } finally {
    if (container) await run(['rm', '--force', '--volumes', container]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  smokeImage(process.argv[2], process.argv[3]).catch(error => { console.error(error.message); process.exitCode = 1; });
}
