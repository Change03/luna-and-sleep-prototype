import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { resolve, relative, extname, isAbsolute } from 'node:path';
import { handleRequest } from '../api.mjs';

const pages = new Set(['index', 'products', 'product', 'brand', 'cart', 'checkout', 'payment', 'account', 'login', 'signup', 'orders', 'favorites', 'recent', 'search', 'customer', 'policy', 'admin']);
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2' };
const bodyLimit = 5 * 1024 * 1024 + 20000;
const securityHeaders = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN', 'Cache-Control': 'no-store' };

function inside(root, file) {
  const path = relative(root, file);
  return path !== '..' && !path.startsWith('..\\') && !path.startsWith('../') && !isAbsolute(path);
}
function address(request, trustProxy) {
  const peer = request.socket.remoteAddress || '127.0.0.1';
  const forwarded = String(request.headers['x-forwarded-for'] || '').split(',').at(-1).trim();
  return trustProxy && isIP(forwarded) ? forwarded : peer;
}
function reject(response, status, code, message) {
  response.writeHead(status, { ...securityHeaders, 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify({ error: { code, message } }));
}
function paused(path, method) {
  if (['GET', 'HEAD'].includes(method)) return false;
  return path === '/api/orders' || path === '/api/payments/prepare' || path === '/api/auth/register' ||
    path === '/api/auth/email/send' || path === '/api/auth/social/complete';
}

export function createShopServer({ config, env, apiHandler = handleRequest, onError = () => {} }) {
  const active = new Set();
  const handler = async (incoming, outgoing) => {
    let bodyStream;
    try {
      const base = new URL(config.origin);
      if (incoming.headers.host?.toLowerCase() !== base.host.toLowerCase()) {
        reject(outgoing, 421, 'HOST_NOT_ALLOWED', '등록된 쇼핑몰 주소로 접속해 주세요.'); return;
      }
      if (!incoming.url?.startsWith('/') || incoming.url.startsWith('//') || /[\\\u0000-\u001f]/.test(incoming.url)) {
        reject(outgoing, 400, 'INVALID_PATH', '요청 주소를 확인해 주세요.'); return;
      }
      const url = new URL(incoming.url, base), path = url.pathname.replace(/\/$/, '') || '/', method = incoming.method;
      if (path.startsWith('/api/')) {
        if (config.maintenance && paused(path, method)) {
          reject(outgoing, 503, 'STORE_PREPARING', '쇼핑몰 이전 점검 중입니다. 주문 접수는 준비가 끝난 뒤 시작합니다.'); return;
        }
        if (Number(incoming.headers['content-length'] || 0) > bodyLimit) {
          reject(outgoing, 413, 'TOO_LARGE', '입력 파일이 허용 크기를 초과했습니다.'); return;
        }
        const headers = new Headers();
        for (const [key, value] of Object.entries(incoming.headers)) {
          if (!value || /^(?:cf-|x-forwarded-|forwarded$|connection$|transfer-encoding$|host$)/i.test(key)) continue;
          headers.set(key, Array.isArray(value) ? value.join(', ') : value);
        }
        headers.set('cf-connecting-ip', address(incoming, config.trustProxy));
        const signal = new AbortController();
        incoming.once('aborted', () => signal.abort());
        let bytes = 0;
        if (!['GET', 'HEAD'].includes(method)) {
          bodyStream = new Transform({ transform(chunk, encoding, callback) {
            bytes += chunk.length;
            callback(bytes > bodyLimit ? Object.assign(new Error('TOO_LARGE'), { code: 'TOO_LARGE' }) : null, chunk);
          } });
          incoming.on('error', error => bodyStream.destroy(error));
          incoming.pipe(bodyStream);
        }
        const request = new Request(url, { method, headers, signal: signal.signal, ...(bodyStream ? { body: Readable.toWeb(bodyStream), duplex: 'half' } : {}) });
        const result = await apiHandler(request, env);
        const responseHeaders = { ...securityHeaders };
        for (const [key, value] of result.headers) if (key !== 'set-cookie') responseHeaders[key] = value;
        const cookies = result.headers.getSetCookie();
        if (cookies.length) responseHeaders['set-cookie'] = cookies;
        outgoing.writeHead(result.status, responseHeaders);
        if (!result.body || method === 'HEAD') { await result.body?.cancel(); outgoing.end(); }
        else await pipeline(Readable.fromWeb(result.body), outgoing);
        return;
      }
      if (!['GET', 'HEAD'].includes(method)) { reject(outgoing, 405, 'METHOD_NOT_ALLOWED', '지원하지 않는 요청입니다.'); return; }
      let decoded;
      try { decoded = decodeURIComponent(url.pathname); } catch { reject(outgoing, 400, 'INVALID_PATH', '요청 주소를 확인해 주세요.'); return; }
      if (decoded.includes('\\') || decoded.includes('\0') || decoded.split('/').some(part => part.startsWith('.'))) {
        reject(outgoing, 404, 'NOT_FOUND', '페이지를 찾을 수 없습니다.'); return;
      }
      let name = decoded === '/' ? 'index.html' : decoded.slice(1);
      if (pages.has(name)) name += '.html';
      const extension = extname(name).toLowerCase();
      if (!types[extension] || !(/^[a-z-]+\.(?:html|css)$/.test(name) || /^js\/[\w/-]+\.js$/.test(name) || name.startsWith('assets/'))) {
        reject(outgoing, 404, 'NOT_FOUND', '페이지를 찾을 수 없습니다.'); return;
      }
      const root = await realpath(config.staticDirectory), file = await realpath(resolve(root, name));
      if (!inside(root, file)) { reject(outgoing, 404, 'NOT_FOUND', '페이지를 찾을 수 없습니다.'); return; }
      const info = await stat(file);
      if (!info.isFile()) { reject(outgoing, 404, 'NOT_FOUND', '페이지를 찾을 수 없습니다.'); return; }
      outgoing.writeHead(200, { ...securityHeaders, 'Content-Type': types[extension], 'Content-Length': info.size, 'Cache-Control': extension === '.html' ? 'no-cache' : 'public,max-age=3600' });
      if (method === 'HEAD') outgoing.end();
      else await pipeline(createReadStream(file), outgoing);
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR', 'ERR_STREAM_PREMATURE_CLOSE', 'ABORT_ERR'].includes(error.code)) onError(error.code || error.name || 'REQUEST_FAILED');
      if (!outgoing.headersSent) reject(outgoing, ['ENOENT', 'ENOTDIR'].includes(error.code) ? 404 : 500, 'REQUEST_FAILED', '요청을 처리하지 못했습니다.');
      else outgoing.destroy();
    } finally {
      if (bodyStream && !bodyStream.readableEnded) { incoming.unpipe(bodyStream); bodyStream.destroy(); incoming.resume(); }
    }
  };
  const server = createServer({ requestTimeout: 120000, headersTimeout: 15000, keepAliveTimeout: 5000, maxHeaderSize: 16384 }, (incoming, outgoing) => {
    const work = handler(incoming, outgoing);
    active.add(work);
    work.finally(() => active.delete(work)).catch(() => {});
  });
  server.drainRequests = async () => {
    while (active.size) await Promise.allSettled([...active]);
  };
  return server;
}
