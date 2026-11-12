import { parseFragment } from 'parse5';
import { fail, safeImage } from './security.mjs';
import detailManifest from '../assets/fw26/detail-manifest.json' with { type: 'json' };

const htmlNamespace = 'http://www.w3.org/1999/xhtml';
const allowedTags = new Set('div section article p span h1 h2 h3 h4 h5 h6 strong b em i u s small br hr ul ol li table thead tbody tfoot tr th td figure figcaption img blockquote center'.split(' '));
const discardedTags = new Set('script style link meta base title iframe frame frameset object embed applet form input button textarea select option video audio source track canvas svg math template noscript xmp plaintext'.split(' '));
const voidTags = new Set(['br','hr','img']);
const allowedCss = {
  'text-align': /^(left|right|center|justify)$/,
  'font-weight': /^(normal|bold|[1-9]00)$/,
  'font-style': /^(normal|italic)$/,
  'text-decoration': /^(none|underline|line-through)$/,
  'color': /^(#[a-f0-9]{3,8}|black|white|gray|grey|red|blue|green|transparent)$/,
  'background-color': /^(#[a-f0-9]{3,8}|black|white|gray|grey|transparent)$/,
  'font-size': /^(?:[1-9]\d?(?:\.\d{1,2})?(?:px|rem|em)|100%)$/,
  'line-height': /^(?:[1-3](?:\.\d{1,2})?|normal)$/,
  'width': /^(?:\d{1,4}(?:px|%)|auto)$/,
  'max-width': /^(?:\d{1,4}(?:px|%)|none)$/,
  'height': /^(?:\d{1,5}px|auto)$/,
  'margin': /^(?:0|auto|\d{1,3}px)(?:\s+(?:0|auto|\d{1,3}px)){0,3}$/,
  'margin-top': /^(?:0|\d{1,3}px)$/,
  'margin-bottom': /^(?:0|\d{1,3}px)$/,
  'padding': /^(?:0|\d{1,3}px)(?:\s+(?:0|\d{1,3}px)){0,3}$/,
  'border-collapse': /^(collapse|separate)$/,
  'border': /^(?:0|[1-5]px solid #[a-f0-9]{3,8})$/,
  'vertical-align': /^(top|middle|bottom|baseline)$/,
};
function escape(value) { return String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'); }
function imagePath(value) {
  try { const path=safeImage(value); return path.startsWith('/')?path:`/${path}`; } catch { return null; }
}
function normalizeReference(value) {
  let result=value.trim().replaceAll('\\','/');
  try { result=decodeURIComponent(result); } catch {}
  while(result.startsWith('./'))result=result.slice(2);
  return result;
}
const archivedImages = new Map(detailManifest.products.flatMap(product => product.images.flatMap(image => [
  [normalizeReference(image.originalUrl), imagePath(image.localPath)],
  [normalizeReference(image.downloadUrl), imagePath(image.localPath)],
])));
function cleanStyle(value) {
  const values=[];
  for(const declaration of value.split(';').slice(0,40)) {
    const colon=declaration.indexOf(':');if(colon<0)continue;
    const key=declaration.slice(0,colon).trim().toLowerCase(), content=declaration.slice(colon+1).trim().toLowerCase();
    if(Object.hasOwn(allowedCss,key)&&allowedCss[key].test(content))values.push(`${key}:${content}`);
  }
  return values.join(';');
}
export function sanitizeDetailHtml(input, assets={}) {
  if(typeof input!=='string'||new TextEncoder().encode(input).length>500000||input.includes('\u0000'))fail(400,'INVALID_DETAIL_HTML','상세 HTML은 500KB 이하의 UTF-8 텍스트로 올려 주세요.');
  if(!assets||typeof assets!=='object'||Array.isArray(assets)||Object.keys(assets).length>100)fail(400,'INVALID_DETAIL_ASSETS','상세 이미지 연결 정보를 확인해 주세요.');
  const imageMap=new Map();
  for(const [key,value] of Object.entries(assets)) {
    if(key.length>2000||!imagePath(value))fail(400,'INVALID_DETAIL_ASSETS','상세 이미지는 업로드한 이미지 주소로 연결해 주세요.');
    imageMap.set(normalizeReference(key),imagePath(value));
  }
  const missing=new Set();let removed=0,nodes=0,archived=0,legacyInfo=false;
  const tree=parseFragment(input,{scriptingEnabled:true});
  function render(node,depth=0) {
    if(++nodes>15000||depth>80)fail(400,'DETAIL_HTML_COMPLEX','상세 HTML이 너무 복잡합니다. 불필요한 태그를 줄여 주세요.');
    if(node.nodeName==='#text')return escape(node.value);
    if(node.nodeName==='#comment')return '';
    if(node.namespaceURI&&node.namespaceURI!==htmlNamespace){removed++;return '';}
    const tag=node.tagName;
    if(discardedTags.has(tag)){removed++;return '';}
    if(!tag)return (node.childNodes||[]).map(child=>render(child,depth+1)).join('');
    if(!allowedTags.has(tag)){removed++;return (node.childNodes||[]).map(child=>render(child,depth+1)).join('');}
    const attributes=new Map((node.attrs||[]).filter(a=>!a.namespace&&!a.prefix).map(a=>[a.name,a.value]));
    const retained=[];
    if(tag==='img') {
      const original=attributes.get('src')||attributes.get('data-src')||'';
      const reference=normalizeReference(original), local=archivedImages.get(reference);
      const src=imageMap.get(reference)||imagePath(original)||local;
      if(!src){if(original)missing.add(original.slice(0,2000));removed++;return '';}
      if(local&&src===local)archived++;
      if(src==='/assets/fw26/common/info.jpg')legacyInfo=true;
      retained.push(`src="${escape(src)}"`,`alt="${escape((attributes.get('alt')||'').slice(0,500))}"`,'decoding="async"');
      for(const key of ['width','height']) {const value=attributes.get(key);if(value&&/^\d{1,5}$/.test(value)&&Number(value)>0)retained.push(`${key}="${value}"`);}
    }
    if(attributes.has('title'))retained.push(`title="${escape(attributes.get('title').slice(0,500))}"`);
    if(['td','th'].includes(tag))for(const key of ['colspan','rowspan']) {const value=attributes.get(key);if(value&&/^\d{1,2}$/.test(value)&&Number(value)>0)retained.push(`${key}="${value}"`);}
    let style=cleanStyle(attributes.get('style')||'');
    const align=attributes.get('align');if(['left','center','right','justify'].includes(align))style+=`${style?';':''}text-align:${align}`;
    if(style)retained.push(`style="${escape(style)}"`);
    const allowedAttrs=new Set(['src','data-src','alt','width','height','title','colspan','rowspan','style','align']);
    if([...attributes.keys()].some(key=>!allowedAttrs.has(key)))removed++;
    const opening=`<${tag}${retained.length?' '+retained.join(' '):''}>`;
    return voidTags.has(tag)?opening:opening+(node.childNodes||[]).map(child=>render(child,depth+1)).join('')+`</${tag}>`;
  }
  const html=render(tree).trim();
  const warnings=[];
  if(removed)warnings.push('스크립트·폼·외부 스타일·이벤트 속성 등 상세 설명에 필요하지 않은 항목을 제거했습니다.');
  if(archived)warnings.push('제공된 26FW HTML의 이미지 주소를 보관 중인 원본 이미지로 연결했습니다. 외부 서버에 의존하지 않습니다.');
  if(legacyInfo)warnings.push('공통 안내 이미지에는 기존 연락처·계좌·배송 및 반품 안내가 포함되어 있습니다. 현재 운영 정책과 맞는지 확인한 뒤 저장해 주세요.');
  if(missing.size)warnings.push('연결되지 않은 이미지를 함께 업로드한 뒤 다시 미리보기해 주세요.');
  return {html,warnings,missingImages:[...missing]};
}

export function detailDocument(html) {
  return '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;padding:0;background:#fff;color:#333530;font-family:Arial,"Malgun Gothic",sans-serif;overflow-wrap:anywhere}body{max-width:100%;display:flow-root;}*{box-sizing:border-box;max-width:100%;}img{display:block;max-width:100%!important;height:auto!important;margin-left:auto;margin-right:auto}table{max-width:100%;border-collapse:collapse}p{line-height:1.7}figure{margin:0}td,th{overflow-wrap:anywhere}</style></head><body data-luna-detail="1">'+html+'</body></html>';
}
