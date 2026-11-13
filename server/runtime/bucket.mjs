import { S3Client, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, open, realpath, rename, rm } from 'node:fs/promises';
import { dirname, join, resolve, relative, isAbsolute } from 'node:path';
import { Readable } from 'node:stream';

function safeKey(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,499}$/.test(value) || value.split('/').some(part => !part || part.endsWith('.') || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) {
    throw new Error('저장소 파일 경로가 올바르지 않습니다.');
  }
  return value;
}

function objectMetadata(object) {
  return {
    size: Number(object.ContentLength),
    etag: (object.ETag || '').replace(/^"|"$/g, ''),
    httpMetadata: { contentType: object.ContentType || 'application/octet-stream' },
    customMetadata: object.Metadata || {},
  };
}

function isMissing(error) {
  return error?.name === 'NoSuchKey' || error?.name === 'NotFound' || error?.$metadata?.httpStatusCode === 404;
}

function webStream(body) {
  if (!body) return new ReadableStream({ start(controller) { controller.close(); } });
  if (typeof body.getReader === 'function') return body;
  if (typeof body.transformToWebStream === 'function') return body.transformToWebStream();
  if (typeof body.pipe === 'function') return Readable.toWeb(body);
  if (body instanceof Uint8Array) return new Blob([body]).stream();
  throw new TypeError('S3 파일 응답 형식을 읽을 수 없습니다.');
}

export function createS3Bucket({ bucket, region, client } = {}) {
  if (typeof bucket !== 'string' || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) throw new Error('S3 버킷 이름을 지정해 주세요.');
  if (typeof region !== 'string' || !/^[a-z]{2}(?:-[a-z]+)+-\d$/.test(region)) throw new Error('AWS 리전을 지정해 주세요.');
  const connection = client || new S3Client({ region, maxAttempts: 3 });
  return {
    async head(key) {
      try { return objectMetadata(await connection.send(new HeadObjectCommand({ Bucket: bucket, Key: safeKey(key) }))); }
      catch (error) { if (isMissing(error)) return null; throw error; }
    },
    async get(key) {
      try {
        const result = await connection.send(new GetObjectCommand({ Bucket: bucket, Key: safeKey(key) }));
        return { ...objectMetadata(result), body: webStream(result.Body) };
      } catch (error) { if (isMissing(error)) return null; throw error; }
    },
    async put(key, value, options = {}) {
      const body = value instanceof ArrayBuffer ? new Uint8Array(value) : value;
      const result = await connection.send(new PutObjectCommand({
        Bucket: bucket, Key: safeKey(key), Body: body,
        ContentType: options.httpMetadata?.contentType || 'application/octet-stream',
        Metadata: options.customMetadata || {},
        ServerSideEncryption: 'AES256',
      }));
      return { etag: (result.ETag || '').replace(/^"|"$/g, '') };
    },
    close() { if (!client) connection.destroy(); },
  };
}

const magic = Buffer.from('LUNAOBJ1');
const headerLimit = 65536;

async function bytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (typeof value === 'string') return Buffer.from(value);
  if (value instanceof Blob) return new Uint8Array(await value.arrayBuffer());
  throw new TypeError('로컬 저장소에는 메모리의 파일 바이트를 전달해 주세요.');
}

export async function createLocalBucket(directory) {
  if (typeof directory !== 'string' || !directory.trim()) throw new Error('로컬 이미지 저장 경로를 지정해 주세요.');
  const configured = resolve(directory);
  await mkdir(configured, { recursive: true, mode: 0o700 });
  if ((await lstat(configured)).isSymbolicLink()) throw new Error('저장소 폴더에 링크를 사용할 수 없습니다.');
  const root = await realpath(configured);
  async function location(key, create = false) {
    const parts = safeKey(key).split('/');
    let current = root;
    for (const part of parts.slice(0, -1)) {
      current = join(current, part);
      if (create) await mkdir(current, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
      const info = await lstat(current);
      if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('저장소 폴더에 링크를 사용할 수 없습니다.');
    }
    const path = join(current, `${parts.at(-1)}.object`);
    const child = relative(root, path);
    if (isAbsolute(child) || child.startsWith('..')) throw new Error('파일이 저장소 폴더 밖을 가리킵니다.');
    const info = await lstat(path).catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
    if (info && (!info.isFile() || info.isSymbolicLink())) throw new Error('저장소 파일에 링크를 사용할 수 없습니다.');
    return path;
  }
  async function read(key, withBody) {
    let handle;
    try {
      handle = await open(await location(key), 'r');
      const prefix = Buffer.alloc(12);
      if ((await handle.read(prefix, 0, 12, 0)).bytesRead !== 12 || !prefix.subarray(0, 8).equals(magic)) throw new Error('저장소 파일 헤더가 손상되었습니다.');
      const length = prefix.readUInt32BE(8);
      if (length < 2 || length > headerLimit) throw new Error('저장소 파일 정보가 손상되었습니다.');
      const encoded = Buffer.alloc(length);
      if ((await handle.read(encoded, 0, length, 12)).bytesRead !== length) throw new Error('저장소 파일 정보를 읽지 못했습니다.');
      const metadata = JSON.parse(encoded.toString('utf8'));
      if (!Number.isSafeInteger(metadata.size) || metadata.size < 0 || (await handle.stat()).size !== 12 + length + metadata.size) throw new Error('저장소 파일 크기가 일치하지 않습니다.');
      if (!withBody) return metadata;
      const body = Readable.toWeb(handle.createReadStream({ start: 12 + length, autoClose: true }));
      handle = null;
      return { ...metadata, body };
    } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    finally { if (handle) await handle.close(); }
  }
  return {
    head(key) { return read(key, false); },
    get(key) { return read(key, true); },
    async put(key, value, options = {}) {
      const target = await location(key, true), data = await bytes(value);
      const metadata = { size: data.byteLength, etag: createHash('sha256').update(data).digest('hex'), httpMetadata: { contentType: options.httpMetadata?.contentType || 'application/octet-stream' }, customMetadata: options.customMetadata || {} };
      const encoded = Buffer.from(JSON.stringify(metadata));
      if (encoded.length > headerLimit) throw new Error('저장소 파일 정보가 너무 큽니다.');
      const prefix = Buffer.alloc(12); magic.copy(prefix); prefix.writeUInt32BE(encoded.length, 8);
      const temporary = join(dirname(target), `.${randomUUID()}.tmp`);
      let handle;
      try {
        handle = await open(temporary, 'wx', 0o600);
        await handle.writeFile(Buffer.concat([prefix, encoded, data]));
        await handle.sync();
        await handle.close(); handle = null;
        // 이미지와 정보는 한 파일로 원자적으로 교체하여 재시작 후 불일치를 막습니다. 스껄
        await rename(temporary, target);
        return metadata;
      } finally { if (handle) await handle.close(); await rm(temporary, { force: true }); }
    },
    close() {},
  };
}
