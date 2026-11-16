import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { unzipSync } from 'fflate';

const ZIP_LIMIT=32*1024*1024,JSON_LIMIT=4*1024*1024,MEDIA_LIMIT=24*1024*1024;
const mediaPattern=/^\/api\/media\/[a-f0-9-]{36}\.(jpg|png|webp)$/;
const assetPattern=/^assets\/[a-zA-Z0-9_./-]+\.(jpe?g|png|webp|svg|avif|gif)$/;
const idPattern=/^[a-zA-Z0-9_-]{1,100}$/;
const decoder=new TextDecoder('utf-8',{fatal:true});
class MigrationError extends Error {constructor(code,message){super(message);this.code=code;}}
function reject(code,message){throw new MigrationError(code,message);}
function origin(value){let parsed;try{parsed=new URL(value);}catch{reject('ORIGIN_REQUIRED','원본과 대상 사이트 주소를 확인해 주세요.');}if(parsed.username||parsed.password||parsed.pathname!=='/'||parsed.search||parsed.hash||!(parsed.protocol==='https:'||parsed.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(parsed.hostname)))reject('INVALID_ORIGIN','사이트 주소는 경로·계정 정보 없는 HTTPS 주소여야 합니다. 로컬 개발 주소만 HTTP를 허용합니다.');return parsed.origin;}
async function bytesLimited(response,limit){
  if(Number(response.headers.get('content-length')||0)>limit)reject('RESPONSE_TOO_LARGE','응답 파일이 이전 도구의 허용 크기를 초과했습니다.');
  const reader=response.body?.getReader();if(!reader)reject('EMPTY_RESPONSE','서버 응답이 비어 있습니다.');
  const chunks=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit)reject('RESPONSE_TOO_LARGE','응답 파일이 이전 도구의 허용 크기를 초과했습니다.');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.byteLength;}return bytes;
}
function object(value){return value!==null&&typeof value==='object'&&!Array.isArray(value);}
function crc32(bytes){let value=0xffffffff;for(const byte of bytes){value^=byte;for(let i=0;i<8;i++)value=value&1?0xedb88320^(value>>>1):value>>>1;}return (value^0xffffffff)>>>0;}
function checkedZip(bytes){
  if(bytes.length<22||bytes.length>ZIP_LIMIT)reject('INVALID_BACKUP','백업 ZIP 크기가 올바르지 않습니다.');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),end=bytes.length-22;
  if(view.getUint32(end,true)!==0x06054b50||view.getUint16(end+4,true)!==0||view.getUint16(end+6,true)!==0||view.getUint16(end+20,true)!==0)reject('INVALID_BACKUP','이전 도구가 지원하는 콘텐츠 백업 ZIP이 아닙니다.');
  const count=view.getUint16(end+10,true),centralSize=view.getUint32(end+12,true),centralStart=view.getUint32(end+16,true);
  if(count<2||count>302||view.getUint16(end+8,true)!==count||centralStart+centralSize!==end)reject('INVALID_BACKUP','백업 ZIP 파일 목록이 올바르지 않습니다.');
  const entries=new Map(),regions=[];let at=centralStart,total=0;
  for(let i=0;i<count;i++){
    if(at+46>end||view.getUint32(at,true)!==0x02014b50)reject('INVALID_BACKUP','백업 ZIP 파일 목록이 손상되었습니다.');
    const flags=view.getUint16(at+8,true),method=view.getUint16(at+10,true),crc=view.getUint32(at+16,true),compressed=view.getUint32(at+20,true),size=view.getUint32(at+24,true),nameLength=view.getUint16(at+28,true),extraLength=view.getUint16(at+30,true),commentLength=view.getUint16(at+32,true),local=view.getUint32(at+42,true);
    if(flags!==0x808||method!==0||compressed!==size||extraLength||commentLength||nameLength>200||at+46+nameLength>end)reject('INVALID_BACKUP','압축·암호화·확장 형식의 ZIP은 지원하지 않습니다. 관리자 콘텐츠 백업 파일을 사용해 주세요.');
    const name=decoder.decode(bytes.subarray(at+46,at+46+nameLength));
    if(!['content.json','백업-안내.txt'].includes(name)&&!/^media\/[a-f0-9-]{36}\.(jpg|png|webp)$/.test(name)||entries.has(name))reject('UNSAFE_BACKUP_PATH','백업에 허용되지 않거나 중복된 파일 경로가 있습니다.');
    total+=size;if(total>JSON_LIMIT+MEDIA_LIMIT+65536||name==='content.json'&&size>JSON_LIMIT)reject('BACKUP_TOO_LARGE','백업 내용이 허용 크기를 초과했습니다.');
    if(local+30>centralStart||view.getUint32(local,true)!==0x04034b50||view.getUint16(local+6,true)!==flags||view.getUint16(local+8,true)!==method||view.getUint16(local+26,true)!==nameLength||view.getUint16(local+28,true)!==0)reject('INVALID_BACKUP','백업 ZIP 파일 헤더가 손상되었습니다.');
    const dataStart=local+30+nameLength,dataEnd=dataStart+size;
    if(dataEnd+16>centralStart||decoder.decode(bytes.subarray(local+30,dataStart))!==name||view.getUint32(dataEnd,true)!==0x08074b50||view.getUint32(dataEnd+4,true)!==crc||view.getUint32(dataEnd+8,true)!==size||view.getUint32(dataEnd+12,true)!==size)reject('INVALID_BACKUP','백업 ZIP 본문 길이 또는 파일 이름이 일치하지 않습니다.');
    entries.set(name,{size,crc});regions.push([local,dataEnd+16]);at+=46+nameLength;
  }
  if(at!==end)reject('INVALID_BACKUP','백업 ZIP 파일 목록 길이가 일치하지 않습니다.');
  regions.sort((a,b)=>a[0]-b[0]);let boundary=0;for(const [start,finish] of regions){if(start!==boundary)reject('INVALID_BACKUP','백업 ZIP 파일 구간이 겹치거나 누락되었습니다.');boundary=finish;}if(boundary!==centralStart)reject('INVALID_BACKUP','백업 ZIP 데이터 구간이 일치하지 않습니다.');
  let files;try{files=unzipSync(bytes);}catch{reject('INVALID_BACKUP','백업 ZIP을 열 수 없습니다.');}
  for(const [name,entry] of entries){if(!files[name]||files[name].length!==entry.size||crc32(files[name])!==entry.crc)reject('INVALID_BACKUP','백업 ZIP 파일의 무결성 검사에 실패했습니다.');}
  return files;
}
export function parseContentBackup(bytes,sourceOrigin){
  const files=checkedZip(bytes);if(!files['content.json']||!files['백업-안내.txt'])reject('INVALID_BACKUP','필수 백업 파일이 없습니다.');let content;try{content=JSON.parse(decoder.decode(files['content.json']));}catch{reject('INVALID_BACKUP','content.json을 읽을 수 없습니다.');}
  if(!object(content)||content.format!=='luna-store-content'||content.formatVersion!==1||content.sourceOrigin!==sourceOrigin||!Array.isArray(content.products)||content.products.length>1000||!object(content.site)||!object(content.settings)||!Array.isArray(content.media)||content.media.length>300||!Array.isArray(content.sourceAssets)||content.sourceAssets.length>2000)reject('INVALID_BACKUP_SCHEMA','지원하지 않는 콘텐츠 백업 형식이거나 원본 주소가 다릅니다.');
  const ids=new Set(),variantIds=new Set();
  for(const product of content.products){
    if(!object(product)||!idPattern.test(product.id)||ids.has(product.id)||!Array.isArray(product.variants)||product.variants.length<1||product.variants.length>100||!['active','draft'].includes(product.status))reject('INVALID_PRODUCT','상품 코드·상태·옵션 개수를 확인해 주세요. 옵션은 상품당 100개까지 이전할 수 있습니다.');
    ids.add(product.id);
    for(const variant of product.variants){if(!object(variant)||!idPattern.test(variant.id)||variantIds.has(variant.id))reject('INVALID_VARIANT','옵션 코드가 올바르지 않거나 중복되었습니다.');variantIds.add(variant.id);}
  }
  const mediaUrls=new Set(),expectedFiles=new Set(['content.json','백업-안내.txt']);let total=0;
  for(const media of content.media){
    if(!object(media)||!mediaPattern.test(media.url)||media.path!==media.url.slice(5)||mediaUrls.has(media.url)||!Number.isSafeInteger(media.size)||media.size<12||media.size>5*1024*1024||files[media.path]?.byteLength!==media.size)reject('INVALID_MEDIA','업로드 이미지 경로·크기가 올바르지 않습니다. 이미지 한 개는 5MB 이하여야 합니다.');
    const bytes=files[media.path],extension=media.path.split('.').pop(),valid=extension==='jpg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:extension==='png'?[137,80,78,71,13,10,26,10].every((value,index)=>bytes[index]===value):decoder.decode(bytes.subarray(0,4))==='RIFF'&&decoder.decode(bytes.subarray(8,12))==='WEBP';
    if(!valid)reject('INVALID_MEDIA','백업 이미지의 확장자와 실제 형식이 다릅니다.');
    mediaUrls.add(media.url);expectedFiles.add(media.path);total+=media.size;
  }
  if(total>MEDIA_LIMIT||Object.keys(files).some(name=>!expectedFiles.has(name)))reject('INVALID_MEDIA','업로드 이미지 목록과 ZIP 내용이 일치하지 않습니다.');
  const assets=new Set();for(const path of content.sourceAssets){if(typeof path!=='string'||!assetPattern.test(path)||path.includes('..')||assets.has(path))reject('UNSAFE_ASSET_PATH','원본 이미지 경로가 올바르지 않거나 중복되었습니다.');assets.add(path);}
  function inspect(value,depth=0){if(depth>50)reject('INVALID_BACKUP_SCHEMA','백업 데이터가 지나치게 복잡합니다.');if(typeof value==='string'){for(const match of value.matchAll(/\/api\/media\/[a-f0-9-]{36}\.(jpg|png|webp)(?![a-zA-Z0-9_.-])/g))if(!mediaUrls.has(match[0]))reject('MISSING_MEDIA_MAPPING','백업에 포함되지 않은 업로드 이미지 참조가 있습니다.');}else if(Array.isArray(value))value.forEach(item=>inspect(item,depth+1));else if(object(value)){for(const [key,item] of Object.entries(value)){if(['__proto__','prototype','constructor'].includes(key))reject('INVALID_BACKUP_SCHEMA','백업에 허용되지 않는 키가 있습니다.');inspect(item,depth+1);}}}
  inspect({products:content.products,site:content.site,settings:content.settings});
  collectAssetPaths({products:content.products,site:content.site,settings:content.settings},sourceOrigin,assets);
  if(assets.size>2000)reject('BACKUP_TOO_LARGE','원본 이미지 경로가 2,000개를 초과했습니다.');
  content.sourceAssets=[...assets].sort();
  return {content,files};
}
function localizeImages(value,sourceOrigin){
  const escaped=sourceOrigin.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),host=new URL(sourceOrigin).host.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  return value.replace(new RegExp(`(?:${escaped}|//${host})(?=/(?:api/media/|assets/))`,'g'),'');
}
function collectAssetPaths(value,sourceOrigin,assets){
  if(typeof value==='string'){
    const localized=localizeImages(value,sourceOrigin);
    for(const match of localized.matchAll(/(?:^|[\s"'(=])\/?(assets\/[a-zA-Z0-9_./-]+\.(?:jpe?g|png|webp|svg|avif|gif))(?![a-zA-Z0-9_.-])/g)){
      if(!assetPattern.test(match[1])||match[1].includes('..'))reject('UNSAFE_ASSET_PATH','원본 이미지 경로가 올바르지 않습니다.');
      assets.add(match[1]);
    }
  }else if(Array.isArray(value))value.forEach(item=>collectAssetPaths(item,sourceOrigin,assets));
  else if(object(value))Object.values(value).forEach(item=>collectAssetPaths(item,sourceOrigin,assets));
}
function rewriteMedia(value,mapping,sourceOrigin){
  if(typeof value==='string'){
    const localized=localizeImages(value,sourceOrigin);
    if(/(?:https?:)?\/\/[^\s"'<>]+\/api\/media\/[a-f0-9-]{36}\.(?:jpg|png|webp)/.test(localized))reject('UNSUPPORTED_MEDIA_ORIGIN','다른 사이트의 업로드 이미지 주소는 자동 이전할 수 없습니다. 원본 관리자에서 이미지를 다시 등록해 주세요.');
    return localized.replace(/\/api\/media\/[a-f0-9-]{36}\.(?:jpg|png|webp)(?![a-zA-Z0-9_.-])/g,url=>{if(!mapping.has(url))reject('MISSING_MEDIA_MAPPING','옮기지 못한 업로드 이미지 참조가 있습니다.');return mapping.get(url);});
  }
  if(Array.isArray(value))return value.map(item=>rewriteMedia(item,mapping,sourceOrigin));
  if(object(value))return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,rewriteMedia(item,mapping,sourceOrigin)]));
  return value;
}
function cookieFrom(headers){return headers.getSetCookie?.().map(value=>value.split(';')[0]).join('; ')||headers.get('set-cookie')?.split(';')[0]||'';}
function checkProduct(actual,expected,publicView=false){
  const images=list=>(list||[]).map(item=>typeof item==='string'?{src:item,alt:''}:{src:item.src,alt:item.alt||'',...(item.width?{width:item.width}:{}),...(item.height?{height:item.height}:{})});
  if(!actual||['id','name','category','description','status','image'].some(key=>(actual[key]??'')!==(expected[key]??''))||(actual.detailHtml||'')!==(expected.detailHtml||''))reject('TARGET_VALIDATION_FAILED','대상에서 상품 수정 내용이 그대로 저장되지 않았습니다. 같은 버전의 관리자 API를 배포한 뒤 재실행해 주세요.');
  for(const key of ['brand','storeBrand'])if((actual[key]??null)!==(expected[key]??null))reject('TARGET_VALIDATION_FAILED','대상에서 원본 브랜드 정보가 달라졌습니다. 브랜드를 보존하는 대상 API인지 확인해 주세요.');
  for(const key of ['collection','badge'])if((actual[key]||'')!==(expected[key]||''))reject('TARGET_VALIDATION_FAILED','대상의 상품 컬렉션이나 배지가 원본과 다릅니다.');
  for(const key of ['materialTags','seasons','channels'])if(!isDeepStrictEqual(actual[key]||[],expected[key]||[]))reject('TARGET_VALIDATION_FAILED','대상의 소재·시즌·판매 채널 분류가 원본과 다릅니다.');
  if((actual.bestRank??null)!==(expected.bestRank??null))reject('TARGET_VALIDATION_FAILED','대상의 BEST 순위가 원본과 다릅니다.');
  for(const key of ['gallery','detailImages']){if(!isDeepStrictEqual(images(actual[key]),images(expected[key])))reject('TARGET_VALIDATION_FAILED','대상의 상품 이미지 목록·설명·크기가 원본과 다릅니다.');}
  const variants=new Map((actual.variants||[]).map(item=>[item.id,item]));
  const expectedVariants=expected.variants.filter(item=>!publicView||item.active!==false);
  if(!isDeepStrictEqual((actual.variants||[]).map(item=>item.id),expectedVariants.map(item=>item.id)))reject('TARGET_VALIDATION_FAILED','대상 상품의 옵션 개수나 표시 순서가 원본과 다릅니다.');
  for(const variant of expectedVariants){const saved=variants.get(variant.id);if(!saved||['id','name','price','stock','active','image'].some(key=>(saved[key]??null)!==(variant[key]??null))||!isDeepStrictEqual(images(saved.gallery),images(variant.gallery)))reject('TARGET_VALIDATION_FAILED','대상에서 옵션 정보나 옵션 사진 목록이 그대로 저장되지 않았습니다. 대상 API 버전을 확인해 주세요.');}
}
function checkContent(actual,expected){
  if(!isDeepStrictEqual(actual?.site,expected.site))reject('TARGET_VALIDATION_FAILED','대상에 저장된 배너와 디자인 설정이 원본과 다릅니다.');
  for(const key of ['storeName','shippingFee','freeShippingThreshold','theme','sectionOrder','hiddenSections','businessInfo','terms','privacyPolicy','refundPolicy'])if(!isDeepStrictEqual(actual.settings?.[key],expected.settings[key]))reject('TARGET_VALIDATION_FAILED','대상에 저장된 상점 설정이나 운영 정책이 원본과 다릅니다.');
}
export async function migrateContent(options){return runContentMigration(options,false);}
export async function migrateContentBackup(options){return runContentMigration(options,true);}
async function runContentMigration(options,fromBackup){
  const sourceOrigin=origin(options.sourceOrigin),targetOrigin=origin(options.targetOrigin);
  if(sourceOrigin===targetOrigin)reject('SAME_ORIGIN','원본과 대상 사이트는 서로 달라야 합니다.');
  if(fromBackup){if(typeof options.targetCookie!=='string'||!/^luna_session=[a-f0-9]{64}$/.test(options.targetCookie))reject('SESSION_REQUIRED','이전 작업 전용 대상 관리자 세션이 필요합니다.');}
  else for(const key of ['sourceEmail','sourcePassword','targetEmail','targetPassword'])if(typeof options[key]!=='string'||!options[key])reject('CREDENTIALS_REQUIRED','양쪽 관리자 이메일과 비밀번호를 환경 변수에 설정해 주세요.');
  const fetcher=options.fetchImpl||fetch,wait=options.wait||((ms)=>new Promise(resolve=>setTimeout(resolve,ms))),report=options.onProgress||(()=>{}),sessions=[];
  if(fromBackup)sessions.push({origin:targetOrigin,cookie:options.targetCookie});
  let phase='로그인';
  async function raw(session,path,{method='GET',body,upload=false,anonymous=false}={}){
    const headers={'Origin':session.origin,'X-Luna-Request':'1'};if(!anonymous&&session.cookie)headers.Cookie=session.cookie;if(body&&!upload)headers['Content-Type']='application/json';
    for(let attempt=0;;attempt++){
      let response;try{response=await fetcher(session.origin+path,{method,headers,body:body?(upload?body:JSON.stringify(body)):undefined,redirect:'error',signal:AbortSignal.timeout(90000)});}catch{reject('NETWORK_FAILED',`${phase} 중 서버 연결을 확인하지 못했습니다. 적용 중이었다면 재실행으로 이어갈 수 있습니다.`);}
      if(response.status===429&&attempt<2){await response.body?.cancel();const seconds=Number(response.headers.get('retry-after'));await wait(Math.min(60000,Math.max(1000,(Number.isFinite(seconds)?seconds:60)*1000)));continue;}
      if(!response.ok){let code='REQUEST_FAILED';try{const data=JSON.parse(decoder.decode(await bytesLimited(response,20000)));if(/^[A-Z0-9_]{1,60}$/.test(data.error?.code||''))code=data.error.code;}catch{}reject(code,`${phase} 요청을 완료하지 못했습니다 (${response.status}, ${code}). 적용된 자료는 유지됩니다. 원인을 해결한 뒤 재실행해 주세요.`);}
      return response;
    }
  }
  async function api(session,path,settings){const response=await raw(session,path,settings);try{return JSON.parse(decoder.decode(await bytesLimited(response,8*1024*1024)));}catch(error){if(error instanceof MigrationError)throw error;reject('INVALID_RESPONSE',`${phase} 응답 형식이 올바르지 않습니다.`);}}
  async function login(destination,email,password){const session={origin:destination,cookie:''},response=await raw(session,'/api/auth/login',{method:'POST',body:{email,password},anonymous:true}),data=JSON.parse(decoder.decode(await bytesLimited(response,20000)));session.cookie=cookieFrom(response.headers);if(session.cookie)sessions.push(session);if(data.user?.role!=='admin'||!session.cookie)reject('ADMIN_REQUIRED','양쪽 모두 관리자 계정으로 로그인해야 합니다.');if(data.user.mustChangePassword)reject('PASSWORD_CHANGE_REQUIRED','초기 관리자 비밀번호를 먼저 변경해 주세요.');return session;}
  try{
    let source,target,snapshot,sourceBackupSha256;
    if(fromBackup){
      phase='저장 백업 검증';
      if(!(options.sourceBackupBytes instanceof Uint8Array))reject('INVALID_BACKUP','관리자 콘텐츠 백업 ZIP 바이트가 필요합니다.');
      const backupBytes=Uint8Array.from(options.sourceBackupBytes);
      snapshot=parseContentBackup(backupBytes,sourceOrigin);sourceBackupSha256=createHash('sha256').update(backupBytes).digest('hex');
      source={origin:sourceOrigin,cookie:''};target=sessions[0];
      phase='대상 관리자 세션 확인';const session=await api(target,'/api/session');
      if(session.user?.role!=='admin')reject('ADMIN_REQUIRED','대상 관리자 권한이 있는 이전 전용 세션이 필요합니다.');
      if(session.user.mustChangePassword)reject('PASSWORD_CHANGE_REQUIRED','초기 관리자 비밀번호를 먼저 변경해 주세요.');
    }else{source=await login(sourceOrigin,options.sourceEmail,options.sourcePassword);target=await login(targetOrigin,options.targetEmail,options.targetPassword);}
    phase='대상 상점 확인';const dashboard=await api(target,'/api/admin/dashboard');if(!Number.isInteger(dashboard.orderCount)||dashboard.orderCount!==0)reject('TARGET_HAS_ORDERS','주문이 있는 대상 상점에는 콘텐츠를 덮어쓸 수 없습니다. 주문이 없는 새 대상 상점을 준비해 주세요.');
    if(!snapshot){phase='원본 콘텐츠 백업';const exportResponse=await raw(source,'/api/admin/content-export');if(!exportResponse.headers.get('content-type')?.startsWith('application/zip'))reject('INVALID_BACKUP','원본 서버가 콘텐츠 ZIP을 반환하지 않았습니다.');snapshot=parseContentBackup(await bytesLimited(exportResponse,ZIP_LIMIT),sourceOrigin);}
    const {content,files}=snapshot;
    const identityMapping=new Map(content.media.map(media=>[media.url,media.url]));
    rewriteMedia({products:content.products,site:content.site,settings:content.settings},identityMapping,sourceOrigin);
    async function assertSourceUnchanged(){
      if(fromBackup)return;
      phase='원본 변경 여부 확인';const latestProducts=(await api(source,'/api/admin/products')).products,latestContent=await api(source,'/api/admin/content');
      if(!isDeepStrictEqual(latestProducts,content.products)||latestContent.revision!==content.contentRevision)reject('SOURCE_CHANGED','백업 이후 원본 상품·재고·설정이 변경되었습니다. 양쪽 편집과 주문을 중단하고 다시 이전해 주세요. 이미 대상에 반영된 자료가 있을 수 있습니다.');
      try{checkContent(latestContent,content);}catch{reject('SOURCE_CHANGED','백업 이후 원본 배너·디자인이 변경되었습니다. 양쪽 편집을 중단하고 다시 이전해 주세요.');}
    }
    phase='대상 상품 확인';const targetProducts=(await api(target,'/api/admin/products')).products,targetContent=await api(target,'/api/admin/content');if(!Array.isArray(targetProducts)||!Number.isInteger(targetContent.revision))reject('INVALID_TARGET','대상 서버의 관리자 API 형식이 다릅니다.');
    const existing=new Map(targetProducts.map(item=>[item.id,item])),variantOwners=new Map(targetProducts.flatMap(product=>(product.variants||[]).map(variant=>[variant.id,product.id])));
    for(const product of content.products)for(const variant of product.variants)if(variantOwners.has(variant.id)&&variantOwners.get(variant.id)!==product.id)reject('VARIANT_ID_CONFLICT','같은 옵션 코드가 대상의 다른 상품에서 사용되고 있습니다.');
    for(const product of content.products){const ids=new Set(product.variants.map(variant=>variant.id));if(existing.get(product.id)?.variants?.some(variant=>!ids.has(variant.id)))reject('TARGET_VARIANT_CONFLICT','대상 상품에 원본에 없는 옵션이 있습니다. 옵션을 임의로 삭제하지 않습니다. 원본과 같은 초기 데이터의 새 대상 상점을 준비해 주세요.');}
    phase='Git 원본 이미지 확인';let assetBytes=0;
    for(let i=0;i<content.sourceAssets.length;i++){
      const path=content.sourceAssets[i],hashes=[];
      for(const session of [source,target]){const response=await raw(session,'/'+path,{anonymous:true});if(!response.headers.get('content-type')?.startsWith('image/'))reject('ASSET_MISSING','원본 이미지 경로가 이미지 파일을 반환하지 않습니다. 같은 Git 소스와 assets/를 먼저 배포해 주세요.');const data=await bytesLimited(response,32*1024*1024);assetBytes+=data.byteLength;if(assetBytes>512*1024*1024)reject('ASSET_CHECK_LIMIT','원본 이미지 확인 용량이 512MB를 초과했습니다.');hashes.push(createHash('sha256').update(data).digest('hex'));}
      if(hashes[0]!==hashes[1])reject('ASSET_MISMATCH','대상의 assets/ 원본 이미지가 다릅니다. 같은 Git 소스와 assets/를 먼저 배포해 주세요.');
      report({phase:'assets',completed:i+1,total:content.sourceAssets.length});
    }
    await assertSourceUnchanged();
    const summary={apply:options.apply===true,products:content.products.length,uploads:content.media.length,assetsVerified:content.sourceAssets.length,create:content.products.filter(item=>!existing.has(item.id)).length,update:content.products.filter(item=>existing.has(item.id)).length,retainedTargetExtras:targetProducts.filter(item=>!content.products.some(sourceProduct=>sourceProduct.id===item.id)).length,...(fromBackup?{sourceMode:'saved-backup',sourceFreshnessVerified:false,sourceExportedAt:content.exportedAt,sourceBackupSha256,sourceVerificationNotice:'저장된 ZIP 내용만 이전합니다. 원본의 실시간 변경은 확인하지 않았으므로 적용 전후 원본 관리자 백업을 별도로 비교해 주세요.'}:{})};
    if(options.apply!==true)return {...summary,completed:false,message:'점검만 완료했습니다. --apply로 실행하면 업로드 이미지와 상품·디자인 설정을 자동 반영합니다.'};
    phase='적용 전 대상 주문 재확인';if((await api(target,'/api/admin/dashboard')).orderCount!==0)reject('TARGET_HAS_ORDERS','점검 중 대상에 주문이 생겼습니다. 이전을 중단했습니다.');
    const mapping=new Map();
    for(let i=0;i<content.media.length;i++){
      phase='업로드 이미지 이전';const media=content.media[i],extension=media.path.split('.').pop(),type={jpg:'image/jpeg',png:'image/png',webp:'image/webp'}[extension],form=new FormData();form.set('file',new Blob([files[media.path]],{type}),media.path.split('/').pop());
      const uploaded=await api(target,'/api/admin/media',{method:'POST',body:form,upload:true});if(!mediaPattern.test(uploaded.url))reject('INVALID_UPLOAD_RESPONSE','대상 서버의 이미지 주소 형식이 다릅니다.');
      const storedResponse=await raw(target,uploaded.url,{anonymous:true});if(storedResponse.headers.get('content-type')?.split(';')[0]!==type)reject('MEDIA_VERIFICATION_FAILED','대상 업로드 이미지의 형식이 원본과 다릅니다.');
      const storedBytes=await bytesLimited(storedResponse,5*1024*1024),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
      if(storedBytes.byteLength!==media.size||hash(storedBytes)!==hash(files[media.path]))reject('MEDIA_VERIFICATION_FAILED','대상에 저장된 업로드 이미지가 원본과 다릅니다. 상품·배너 링크를 변경하기 전에 이전을 중단했습니다.');
      mapping.set(media.url,uploaded.url);report({phase:'media',completed:i+1,total:content.media.length});
    }
    await assertSourceUnchanged();
    const movedProducts=content.products.map(product=>rewriteMedia(product,mapping,sourceOrigin));
    for(let i=0;i<movedProducts.length;i++){
      const product=movedProducts[i],current=existing.get(product.id);phase=`상품 정보 이전 (${product.id})`;if(current)product.updatedAt=current.updatedAt;else delete product.updatedAt;
      const result=await api(target,current?`/api/admin/products/${encodeURIComponent(product.id)}`:'/api/admin/products',{method:current?'PUT':'POST',body:product});checkProduct(result.product,product);existing.set(product.id,result.product);report({phase:'products',completed:i+1,total:content.products.length});
    }
    phase='배너와 디자인 설정 이전';const movedContent={site:rewriteMedia(content.site,mapping,sourceOrigin),settings:rewriteMedia(content.settings,mapping,sourceOrigin),revision:targetContent.revision};checkContent(await api(target,'/api/admin/content',{method:'PUT',body:movedContent}),movedContent);
    phase='이전 결과 확인';const savedProducts=(await api(target,'/api/admin/products')).products,savedContent=await api(target,'/api/admin/content'),storefront=await api(target,'/api/storefront');checkContent(savedContent,movedContent);checkContent(storefront,movedContent);
    for(const product of movedProducts){checkProduct(savedProducts.find(item=>item.id===product.id),product);const publicProduct=storefront.products?.find(item=>item.id===product.id);if(product.status==='active')checkProduct(publicProduct,product,true);else if(publicProduct)reject('TARGET_VALIDATION_FAILED','숨김 상품이 대상 쇼핑몰에 노출되고 있습니다.');}
    await assertSourceUnchanged();
    report({phase:'complete',completed:1,total:1});return {...summary,completed:true,message:'관리자 수정 콘텐츠를 자동 반영했습니다. 대상 사이트의 이미지·상품·배너·운영 정책을 확인해 주세요.'};
  }catch(error){if(error instanceof MigrationError)throw error;reject('MIGRATION_FAILED',`${phase} 단계에서 이전을 중단했습니다. 일부 적용되었을 수 있으므로 대상 화면을 확인하고 재실행해 주세요.`);}
  finally{
    let cleanupFailed=false;
    for(const session of sessions){try{const response=await fetcher(session.origin+'/api/auth/logout',{method:'POST',headers:{Origin:session.origin,'X-Luna-Request':'1','Content-Type':'application/json',Cookie:session.cookie},body:'{}',redirect:'error',signal:AbortSignal.timeout(10000)});if(!response.ok)cleanupFailed=true;await response.body?.cancel();}catch{cleanupFailed=true;}}
    if(fromBackup&&cleanupFailed)reject('SESSION_CLEANUP_FAILED','이전 전용 세션을 종료하지 못했습니다. 자료가 반영되었을 수 있으므로 결과와 서버의 임시 세션 삭제를 확인해 주세요.');
  }
}
async function main(){
  if(process.argv.includes('--help')){console.log('콘텐츠 자동 이전: node tools/migrate-content.mjs [--apply]\n기본 실행은 점검만 합니다. 적용 전 양쪽 관리자 편집과 대상 주문 접수를 중단하세요.\n환경 변수: LUNA_MIGRATION_SOURCE_ORIGIN / SOURCE_EMAIL / SOURCE_PASSWORD, LUNA_MIGRATION_TARGET_ORIGIN / TARGET_EMAIL / TARGET_PASSWORD (모두 LUNA_MIGRATION_ 접두사).\n동일한 Git 소스와 assets/를 배포한 새 대상 상점이 필요합니다. 회원·주문·결제 키는 이전하지 않습니다.');return;}
  if(process.argv.slice(2).some(value=>value!=='--apply'))reject('INVALID_ARGUMENT','지원하는 옵션은 --apply와 --help뿐입니다. 비밀번호는 환경 변수로 설정해 주세요.');
  const env=process.env,result=await migrateContent({sourceOrigin:env.LUNA_MIGRATION_SOURCE_ORIGIN,sourceEmail:env.LUNA_MIGRATION_SOURCE_EMAIL,sourcePassword:env.LUNA_MIGRATION_SOURCE_PASSWORD,targetOrigin:env.LUNA_MIGRATION_TARGET_ORIGIN,targetEmail:env.LUNA_MIGRATION_TARGET_EMAIL,targetPassword:env.LUNA_MIGRATION_TARGET_PASSWORD,apply:process.argv.includes('--apply'),onProgress:step=>{if(step.completed===step.total||step.completed%20===0)console.log(`${step.phase}: ${step.completed}/${step.total}`);}});
  console.log(JSON.stringify(result,null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(error=>{console.error(`${error instanceof MigrationError?error.code:'MIGRATION_FAILED'}: ${error instanceof MigrationError?error.message:'이전을 완료하지 못했습니다. 환경 설정과 대상 상태를 확인해 주세요.'}`);process.exitCode=1;});
