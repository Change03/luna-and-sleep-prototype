import { getContent, getProducts } from './catalog.mjs';
import { fail } from './security.mjs';

const encoder = new TextEncoder();
const JSON_LIMIT = 4 * 1024 * 1024;
const MEDIA_LIMIT = 24 * 1024 * 1024;
const FILE_LIMIT = 300;
const crcTable = Uint32Array.from({length:256},(_,value)=>{
  for(let bit=0;bit<8;bit++)value=(value&1)?0xedb88320^(value>>>1):value>>>1;
  return value>>>0;
});
function crcUpdate(crc,bytes){for(const byte of bytes)crc=crcTable[(crc^byte)&255]^(crc>>>8);return crc>>>0;}
function packet(size){const bytes=new Uint8Array(size),view=new DataView(bytes.buffer);return {bytes,u16:(at,value)=>view.setUint16(at,value,true),u32:(at,value)=>view.setUint32(at,value>>>0,true)};}
function dosDate(now){const date=new Date(now),year=Math.max(1980,Math.min(2107,date.getUTCFullYear()));return {time:(date.getUTCHours()<<11)|(date.getUTCMinutes()<<5)|(date.getUTCSeconds()>>1),date:((year-1980)<<9)|((date.getUTCMonth()+1)<<5)|date.getUTCDate()};}
function localHeader(name,time){const p=packet(30+name.length);p.u32(0,0x04034b50);p.u16(4,20);p.u16(6,0x808);p.u16(8,0);p.u16(10,time.time);p.u16(12,time.date);p.u16(26,name.length);p.bytes.set(name,30);return p.bytes;}
function descriptor(crc,size){const p=packet(16);p.u32(0,0x08074b50);p.u32(4,crc);p.u32(8,size);p.u32(12,size);return p.bytes;}
function centralHeader(entry,time){const p=packet(46+entry.name.length);p.u32(0,0x02014b50);p.u16(4,20);p.u16(6,20);p.u16(8,0x808);p.u16(10,0);p.u16(12,time.time);p.u16(14,time.date);p.u32(16,entry.crc);p.u32(20,entry.size);p.u32(24,entry.size);p.u16(28,entry.name.length);p.u32(42,entry.offset);p.bytes.set(entry.name,46);return p.bytes;}
function endRecord(count,size,offset){const p=packet(22);p.u32(0,0x06054b50);p.u16(8,count);p.u16(10,count);p.u32(12,size);p.u32(16,offset);return p.bytes;}
async function* chunks(bytes){for(let at=0;at<bytes.length;at+=65536)yield bytes.subarray(at,Math.min(at+65536,bytes.length));}
async function* mediaChunks(bucket,file){
  const object=await bucket.get(file.path);
  if(!object?.body||object.size!==file.size||(file.etag&&object.etag!==file.etag))throw new Error('CONTENT_MEDIA_CHANGED');
  const reader=object.body.getReader();
  let count=0;
  try {
    for(;;){const {done,value}=await reader.read();if(done)break;count+=value.byteLength;if(count>file.size)throw new Error('CONTENT_MEDIA_CHANGED');for(let at=0;at<value.byteLength;at+=65536)yield value.subarray(at,Math.min(at+65536,value.byteLength));}
    if(count!==file.size)throw new Error('CONTENT_MEDIA_CHANGED');
  } finally {await reader.cancel().catch(()=>{});reader.releaseLock();}
}
async function* zipFiles(files,now){
  const time=dosDate(now),entries=[];let offset=0;
  for(const file of files){
    const name=encoder.encode(file.path),start=offset,header=localHeader(name,time);yield header;offset+=header.length;
    let crc=0xffffffff,size=0;
    for await(const bytes of file.read()){size+=bytes.byteLength;if(size>file.size)throw new Error('CONTENT_EXPORT_SIZE_CHANGED');crc=crcUpdate(crc,bytes);yield bytes;offset+=bytes.byteLength;}
    if(size!==file.size)throw new Error('CONTENT_EXPORT_SIZE_CHANGED');
    crc=(crc^0xffffffff)>>>0;const ending=descriptor(crc,size);yield ending;offset+=ending.length;entries.push({name,crc,size,offset:start});
  }
  const centralOffset=offset;
  for(const entry of entries){const header=centralHeader(entry,time);yield header;offset+=header.length;}
  yield endRecord(entries.length,offset-centralOffset,centralOffset);
}
function collectReferences(value,media,assets,sourceOrigin){
  if(typeof value==='string'){
    const escaped=sourceOrigin.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),host=new URL(sourceOrigin).host.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    value=value.replace(new RegExp(`(?:${escaped}|//${host})(?=/(?:api/media/|assets/))`,'g'),'');
    for(const match of value.matchAll(/\/api\/media\/[a-f0-9-]{36}\.(?:jpg|png|webp)(?![a-zA-Z0-9_.-])/g))media.add(match[0]);
    for(const match of value.matchAll(/(?:^|[\s"'(=])\/?(assets\/[a-zA-Z0-9_./-]+\.(?:jpe?g|png|webp|svg|avif|gif))(?![a-zA-Z0-9_.-])/g)){if(!match[1].includes('..'))assets.add(match[1]);}
  }else if(Array.isArray(value)){for(const item of value)collectReferences(item,media,assets,sourceOrigin);}
  else if(value&&typeof value==='object'){for(const item of Object.values(value))collectReferences(item,media,assets,sourceOrigin);}
}
export async function contentExport(request,env){
  const db=env.DB,now=Date.now();
  const catalogSize=await db.prepare('SELECT COUNT(*) count,COALESCE(SUM(length(CAST(data AS BLOB))),0) bytes FROM products').first();
  const contentSize=await db.prepare("SELECT length(CAST(value AS BLOB)) bytes FROM settings WHERE key='content'").first();
  const variantSize=await db.prepare('SELECT COALESCE(SUM(length(CAST(name AS BLOB))+length(id)+length(product_id)+160),0) bytes FROM variants').first();
  if(catalogSize.count>1000||Number(catalogSize.bytes)+Number(contentSize?.bytes||0)+Number(variantSize.bytes)>JSON_LIMIT)fail(413,'CONTENT_EXPORT_TOO_LARGE','콘텐츠 백업은 상품 1,000개·설정과 상품 정보 4MB까지 지원합니다.');
  const products=await getProducts(db,true),content=await getContent(db),media=new Set(),assets=new Set();
  const data={products,site:content.site,settings:content.settings};collectReferences(data,media,assets,new URL(request.url).origin);
  if(media.size>FILE_LIMIT)fail(413,'CONTENT_EXPORT_TOO_LARGE','한 번에 백업할 수 있는 업로드 이미지는 300개까지입니다.');
  if(media.size&&!env.BUCKET)fail(503,'CONTENT_MEDIA_UNAVAILABLE','이미지 저장소에 연결할 수 없어 백업을 만들지 못했습니다.');
  const mediaManifest=[],urls=[...media].sort();let totalMediaBytes=0;
  for(let at=0;at<urls.length;at+=4){
    const batch=await Promise.all(urls.slice(at,at+4).map(async url=>{
      const path=url.slice(5);let object;
      try{object=await env.BUCKET.head(path);}catch{fail(503,'CONTENT_MEDIA_UNAVAILABLE','업로드 이미지 상태를 확인하지 못했습니다. 잠시 후 다시 백업해 주세요.');}
      if(!object||!Number.isSafeInteger(object.size)||object.size<0)fail(409,'CONTENT_MEDIA_MISSING',`참조 중인 업로드 이미지가 없습니다: ${path}. 이미지를 다시 등록한 뒤 백업해 주세요.`);
      return {url,path,size:object.size,etag:object.etag||null,contentType:object.httpMetadata?.contentType||'application/octet-stream'};
    }));
    for(const file of batch){totalMediaBytes+=file.size;if(totalMediaBytes>MEDIA_LIMIT)fail(413,'CONTENT_EXPORT_TOO_LARGE','한 번에 백업할 수 있는 업로드 이미지의 합계는 24MB까지입니다.');mediaManifest.push(file);}
  }
  const manifest={format:'luna-store-content',formatVersion:1,exportedAt:new Date(now).toISOString(),sourceOrigin:new URL(request.url).origin,contentRevision:content.revision,snapshot:{atomic:false,description:'상품·옵션·설정을 순차 조회했습니다. 백업하는 동안 편집과 주문 처리를 중단해야 같은 시점에 가까운 자료를 얻을 수 있습니다. 재고는 참고용입니다.'},...data,media:mediaManifest,sourceAssets:[...assets].sort()};
  const json=encoder.encode(JSON.stringify(manifest,null,2)+'\n');
  if(json.byteLength>JSON_LIMIT)fail(413,'CONTENT_EXPORT_TOO_LARGE','상품과 설정 정보가 4MB를 초과해 백업할 수 없습니다.');
  const readme=encoder.encode('루나앤슬립 콘텐츠 백업\n\ncontent.json: 상품(숨김 포함), 가격·옵션·참고 재고, 상세 HTML, 배너·로고·테마·운영 정책과 사이트 설정입니다.\nmedia/: 현재 상품·설정에서 참조하는 관리자 업로드 이미지 원본입니다. content.json의 media 항목에서 원래 URL과 백업 경로를 확인하세요.\nsourceAssets: 기존 assets/ 이미지는 Git 저장소에 있으므로 이 ZIP에 중복 포함하지 않았습니다. 저장소의 assets/ 디렉터리도 함께 보관하세요.\n\n회원·주문·배송지·로그인 세션·API 키·결제 키·관리자 비밀번호는 이 백업에 포함되지 않습니다.\n삭제되었거나 더 이상 참조하지 않는 업로드 이미지는 포함하지 않습니다.\n\n이 파일은 AWS 또는 다른 서버로 옮길 자료입니다. 전체 데이터베이스 백업은 아닙니다. 동일한 관리자 API와 Git assets/를 배포한 새 대상 상점에는 tools/migrate-content.mjs를 실행하여 상품·배너·설정과 업로드 이미지를 자동 이전할 수 있습니다. AWS 서버·DB·이미지 저장소와 관리자 계정은 먼저 준비해야 합니다. 도구는 기본 점검 모드이며 --apply에서 실제로 반영합니다. 실패 시 부분 반영될 수 있으므로 안내 문서를 확인하세요.\n백업은 상품·옵션·설정을 순차 읽으므로 모든 값이 완전히 동일한 시점의 스냅샷은 아닙니다. 백업 중 편집·주문 처리를 멈추고, 재고와 운영 정책을 옮긴 뒤 별도로 확인하세요.\n\n제한: 상품 1,000개, JSON 4MB, 업로드 이미지 300개·합계 24MB.\n');
  const files=[{path:'content.json',size:json.byteLength,read:()=>chunks(json)},{path:'백업-안내.txt',size:readme.byteLength,read:()=>chunks(readme)},...mediaManifest.map(file=>({path:file.path,size:file.size,read:()=>mediaChunks(env.BUCKET,file)}))];
  const iterator=zipFiles(files,now);
  const stream=new ReadableStream({async pull(controller){try{const {done,value}=await iterator.next();if(done)controller.close();else controller.enqueue(value);}catch(error){controller.error(error);await iterator.return();}},async cancel(){await iterator.return();}});
  const timestamp=new Date(now).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
  return new Response(stream,{headers:{'Content-Type':'application/zip','Content-Disposition':`attachment; filename="luna-content-backup-${timestamp}.zip"`,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'}});
}
