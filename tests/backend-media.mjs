import test from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest } from '../server/api.mjs';

const key='12345678-1234-1234-1234-123456789abc.png';
const path=`https://shop.test/api/media/${key}`;
const read=(bucket,method='GET',url=path)=>handleRequest(new Request(url,{method}),{DB:{},BUCKET:bucket});

test('이미지 HEAD는 본문을 가져오지 않고 저장소 메타데이터만 조회한다',async()=>{
  const calls=[];
  const bucket={
    async head(value){calls.push(['HEAD',value]);return {size:3,httpMetadata:{contentType:'image/png'}};},
    async get(value){calls.push(['GET',value]);return {body:new Uint8Array([1,2,3]),httpMetadata:{contentType:'image/png'}};},
  };
  const head=await read(bucket,'HEAD');
  assert.equal(head.status,200);assert.equal(head.body,null);
  assert.equal(head.headers.get('content-type'),'image/png');
  assert.deepEqual(calls,[['HEAD',`media/${key}`]]);
  const get=await read(bucket);
  assert.equal(get.status,200);
  assert.deepEqual(new Uint8Array(await get.arrayBuffer()),new Uint8Array([1,2,3]));
  assert.equal(get.headers.get('cache-control'),'public,max-age=31536000,immutable');
  assert.match(get.headers.get('content-security-policy'),/sandbox/);
});

test('저장소가 누락을 확인한 이미지만 404를 반환하고 잘못된 경로는 조회하지 않는다',async()=>{
  let calls=0;
  const bucket={async get(){calls++;return null;},async head(){calls++;return null;}};
  for(const method of ['GET','HEAD']){
    const missing=await read(bucket,method);
    assert.equal(missing.status,404);
    assert.equal((await missing.json()).error.code,'NOT_FOUND');
  }
  assert.equal(calls,2);
  assert.equal((await read(bucket,'GET','https://shop.test/api/media/invalid.png')).status,404);
  assert.equal(calls,2);
});

test('S3 권한 거부와 연결 장애는 없는 이미지로 숨기지 않고 캐시되지 않는 503을 반환한다',async t=>{
  const logs=[];t.mock.method(console,'error',(...args)=>logs.push(args));
  for(const error of [Object.assign(new Error('private bucket details'),{name:'AccessDenied',$metadata:{httpStatusCode:403}}),Object.assign(new Error('private endpoint'),{name:'TimeoutError'})]){
    const bucket={async get(){throw error;},async head(){throw error;}};
    for(const method of ['GET','HEAD']){
      const response=await read(bucket,method);
      assert.equal(response.status,503);
      assert.equal(response.headers.get('cache-control'),'no-store');
      const result=await response.json();
      assert.equal(result.error.code,'MEDIA_UNAVAILABLE');
      assert.doesNotMatch(JSON.stringify(result),/private|AccessDenied|TimeoutError/);
    }
  }
  assert.deepEqual(logs.map(args=>args[1]),['AccessDenied','AccessDenied','TimeoutError','TimeoutError']);
  assert.doesNotMatch(JSON.stringify(logs),/private/);
});
