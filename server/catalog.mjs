import seed from './catalog-seed.json' with { type: 'json' };
import { fail, text, integer, slug, safeImage, safeLink } from './security.mjs';
import { sanitizeDetailHtml } from './detail-html.mjs';

export const defaultSettings = {
  paymentMode:'test', storeName:'루나앤슬립', shippingFee:3000, freeShippingThreshold:50000,
  theme:{background:'#FAF9F6',text:'#333530',accent:'#626957'},
  sectionOrder:['hero','season','category','series','winter','story'], hiddenSections:[],
  businessInfo:{companyName:'',representative:'',businessNumber:'',onlineSalesNumber:'',address:'',phone:'',email:''},
  terms:'',privacyPolicy:'',refundPolicy:'',
};
export async function getContent(db) {
  const row = await db.prepare("SELECT value,revision FROM settings WHERE key='content'").first();
  if (!row) return {site:structuredClone(seed.site),settings:structuredClone(defaultSettings),revision:0};
  return {...JSON.parse(row.value),revision:row.revision};
}
export async function seedCatalog(db) {
  const now = Date.now(); let created = 0;
  for (const product of seed.products) {
    const result = await db.batch([
      db.prepare('INSERT OR IGNORE INTO products (id,data,status,created_at,updated_at) VALUES (?,?,?, ?,?)').bind(product.id,JSON.stringify(product),'active',now,now),
      db.prepare('INSERT OR IGNORE INTO variants (id,product_id,name,price,stock,active,sort_order) VALUES (?,?,?,NULL,0,1,0)').bind(`${product.id}-default`,product.id,'기본 구성'),
    ]);
    created += result[0].meta.changes || 0;
  }
  await db.prepare("INSERT OR IGNORE INTO settings (key,value,revision) VALUES ('content',?,1)").bind(JSON.stringify({site:seed.site,settings:defaultSettings})).run();
  return created;
}
export function variantDisplayImage(product, variant) {
  const galleries = product.variantGalleries || {};
  const gallery = Array.isArray(variant?.gallery) ? variant.gallery : Object.hasOwn(galleries,variant?.id) && Array.isArray(galleries[variant.id]) ? galleries[variant.id] : [];
  const firstPhoto = gallery[0];
  return variant?.image || (typeof firstPhoto === 'string' ? firstPhoto : firstPhoto?.src) || product.image;
}
function hydrate(row, rows) {
  const data = JSON.parse(row.data);
  const galleries = data.variantGalleries || {};
  const variants = rows.map(v => ({id:v.id,name:v.name,price:v.price,stock:v.stock,active:!!v.active,image:v.image || null,gallery:Object.hasOwn(galleries,v.id)&&Array.isArray(galleries[v.id])?galleries[v.id]:[]}));
  const available = variants.filter(v => v.active && v.price !== null);
  delete data._writeToken; delete data.variantGalleries;
  return {...data,id:row.id,status:row.status,price:available.length ? Math.min(...available.map(v=>v.price)) : null,variants,updatedAt:row.updated_at};
}
export async function getProducts(db, admin = false) {
  const rows = (await db.prepare(`SELECT * FROM products ${admin ? '' : "WHERE status='active'"} ORDER BY created_at,id`).all()).results;
  if (!rows.length && !(await db.prepare('SELECT id FROM products LIMIT 1').first())) return admin ? [] : seed.products.map(p=>({...p,price:null,status:'active',variants:[{id:`${p.id}-default`,name:'기본 구성',price:null,stock:0,active:true,gallery:[]}]}));
  const variants = (await db.prepare('SELECT * FROM variants ORDER BY sort_order,id').all()).results;
  return rows.map(row=>hydrate(row,variants.filter(v=>v.product_id===row.id && (admin || v.active))));
}
export async function getProduct(db, id) {
  const row = await db.prepare('SELECT * FROM products WHERE id=?').bind(id).first();
  if (!row) fail(404,'NOT_FOUND','상품을 찾을 수 없습니다.');
  return hydrate(row,(await db.prepare('SELECT * FROM variants WHERE product_id=? ORDER BY sort_order,id').bind(id).all()).results);
}
export function auditStatement(db, user, action, target) {
  return db.prepare('INSERT INTO audit (id,actor_id,action,target,created_at) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(),user.id,action,target,Date.now());
}
function cleanImageList(list, fallback, limit) {
  if (list === undefined) return fallback;
  if (!Array.isArray(list) || list.length > limit) fail(400,'INVALID_INPUT','사진 개수를 확인해 주세요.');
  return list.map(image => {
    if (typeof image === 'string') return {src:safeImage(image),alt:''};
    if (!image || typeof image !== 'object' || Array.isArray(image)) fail(400,'INVALID_INPUT','사진 정보를 확인해 주세요.');
    return {src:safeImage(image.src),alt:text(image.alt || '', '사진 설명',250,0),...(image.width ? {width:integer(image.width,'사진 너비',1,40000)} : {}),...(image.height ? {height:integer(image.height,'사진 높이',1,60000)} : {})};
  });
}
function enumList(value, fallback, allowed, label) {
  if (value === undefined) return fallback;
  if (!Array.isArray(value) || value.length > allowed.length || value.some(item=>!allowed.includes(item))) fail(400,'INVALID_INPUT',`${label}을 확인해 주세요.`);
  return [...new Set(value)];
}
export async function saveProduct(db, user, input, id, create) {
  const productId = slug(id || input.id,'상품 ID');
  const previous = await db.prepare('SELECT * FROM products WHERE id=?').bind(productId).first();
  if (create && previous) fail(409,'DUPLICATE','이미 사용 중인 상품 ID입니다.');
  if (!create && !previous) fail(404,'NOT_FOUND','상품을 찾을 수 없습니다.');
  if (previous && input.updatedAt !== previous.updated_at) fail(409,'EDIT_CONFLICT','상품이나 재고가 변경되었습니다. 새로고침 후 다시 저장해 주세요.');
  const old = previous ? JSON.parse(previous.data) : {};
  const categories = ['pillow','bedding','pad','mattress','sofa','blanket','rug','lifestyle','cooling','winter','living'];
  if (!categories.includes(input.category)) fail(400,'INVALID_INPUT','상품 카테고리를 선택해 주세요.');
  if (!['active','draft'].includes(input.status)) fail(400,'INVALID_INPUT','상품 공개 상태를 확인해 주세요.');
  const previousBrand=Object.hasOwn(old,'brand')?old.brand:'루나앤슬립',brand=input.brand===undefined?previousBrand:input.brand;
  const data = {storeBrand:'루나앤슬립',materialTags:[],seasons:[],channels:[],colors:{status:'pending',items:[]},facts:[],bestRank:null,...old,id:productId,name:text(input.name,'상품명',180),brand:brand===null?null:text(brand,'브랜드명',100,0),category:input.category,categories:[...new Set([input.category,...(old.categories || []).filter(c=>c!==old.category)])],description:text(input.description || '', '상품 설명',3000,0),image:safeImage(input.image),gallery:cleanImageList(input.gallery,old.gallery || [],20),detailImages:cleanImageList(input.detailImages,old.detailImages || [],30),collection:text(input.collection ?? old.collection ?? '', '컬렉션',80,0),badge:text(input.badge ?? old.badge ?? '', '배지',40,0),referenceOnly:false};
  data.materialTags=enumList(input.materialTags,data.materialTags,['cotton','microfiber','cooling'],'소재 분류');
  data.seasons=enumList(input.seasons,data.seasons,['autumn','winter','spring','summer','all'],'계절 분류');
  data.channels=enumList(input.channels,data.channels,['online','homeshopping'],'판매 채널');
  data.bestRank=input.bestRank===undefined?data.bestRank:input.bestRank===null?null:integer(input.bestRank,'BEST 순위',1,999);
  if(input.detailHtml!==undefined) {
    const detail=sanitizeDetailHtml(input.detailHtml);
    if(detail.missingImages.length)fail(400,'DETAIL_IMAGES_MISSING','상세 HTML 안의 이미지를 업로드해 연결한 뒤 저장해 주세요.');
    data.detailHtml=detail.html;
  }
  if (!Array.isArray(input.variants) || input.variants.length < 1 || input.variants.length > 100) fail(400,'INVALID_INPUT','상품 옵션을 1~100개 입력해 주세요.');
  const variantIds = new Set(); const prepared = [];
  const galleries = Object.assign(Object.create(null),old.variantGalleries || {});
  for (let index = 0; index < input.variants.length; index++) {
    const item = input.variants[index];
    if (!item || typeof item !== 'object' || Array.isArray(item)) fail(400,'INVALID_INPUT','상품 옵션 정보를 확인해 주세요.');
    const variantId = slug(item.id || `${productId}-${crypto.randomUUID()}`,'옵션 ID');
    if (variantIds.has(variantId)) fail(400,'INVALID_INPUT','중복 옵션 ID가 있습니다.'); variantIds.add(variantId);
    const owner = await db.prepare('SELECT product_id,image FROM variants WHERE id=?').bind(variantId).first();
    if (owner && owner.product_id !== productId) fail(409,'DUPLICATE','다른 상품의 옵션 ID입니다.');
    const gallery = cleanImageList(item.gallery,Object.hasOwn(galleries,variantId)?galleries[variantId]:[],9);
    if (gallery.length) galleries[variantId] = gallery;
    else delete galleries[variantId];
    prepared.push({id:variantId,name:text(item.name,'옵션명',150),price:item.price === null || item.price === '' ? null : integer(item.price,'판매가',1,10000000),stock:integer(item.stock,'재고',0,1000000),active:item.active !== false,image:item.image === undefined ? (owner?.image || null) : item.image === null || item.image === '' ? null : safeImage(item.image),index});
  }
  if (Object.keys(galleries).length) data.variantGalleries = galleries;
  else delete data.variantGalleries;
  data._writeToken = crypto.randomUUID();
  const now = Math.max(Date.now(), (previous?.updated_at || 0)+1); const write = previous ? db.prepare('UPDATE products SET data=?,status=?,updated_at=? WHERE id=? AND updated_at=?').bind(JSON.stringify(data),input.status,now,productId,input.updatedAt) : db.prepare('INSERT INTO products (id,data,status,created_at,updated_at) VALUES (?,?,?,?,?)').bind(productId,JSON.stringify(data),input.status,now,now);
  const statements = [write,db.prepare("UPDATE variants SET active=0 WHERE product_id=? AND EXISTS(SELECT 1 FROM products WHERE id=? AND json_extract(data,'$._writeToken')=?)").bind(productId,productId,data._writeToken)];
  for (const v of prepared) statements.push(db.prepare("INSERT INTO variants (id,product_id,name,price,stock,active,sort_order,image) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM products WHERE id=? AND json_extract(data,'$._writeToken')=?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,price=excluded.price,stock=excluded.stock,active=excluded.active,sort_order=excluded.sort_order,image=excluded.image WHERE variants.product_id=excluded.product_id").bind(v.id,productId,v.name,v.price,v.stock,v.active?1:0,v.index,v.image,productId,data._writeToken));
  statements.push(auditStatement(db,user,create?'product.create':'product.update',productId));
  const result = await db.batch(statements);
  if (!result[0].meta.changes) fail(409,'EDIT_CONFLICT','상품이나 재고가 변경되었습니다. 새로고침 후 다시 저장해 주세요.');
  return getProduct(db,productId);
}
function inspectSite(value, key = '', depth = 0) {
  if (depth > 12) fail(400,'INVALID_CONTENT','홈 화면 설정이 너무 복잡합니다.');
  if (typeof value === 'string') {
    if (value.length > 6000 || /[<>\u0000]/.test(value)) fail(400,'INVALID_CONTENT','홈 화면 문구에 HTML은 사용할 수 없습니다.');
    if (['image','mobileImage','src','productImage'].includes(key)) safeImage(value);
    if (['href','productHref'].includes(key)) safeLink(value);
    if (['hex','background','text','accent'].includes(key) && !/^#[a-f0-9]{6}$/i.test(value)) fail(400,'INVALID_CONTENT','색상은 HEX 코드로 입력해 주세요.');
    if (['position','photoPosition','objectPosition'].includes(key) && !/^(?:(?:left|right|top|bottom|center)|(?:\d{1,3}(?:\.\d+)?%))(?:\s+(?:(?:left|right|top|bottom|center)|(?:\d{1,3}(?:\.\d+)?%))){0,1}$/.test(value)) fail(400,'INVALID_CONTENT','사진 위치를 확인해 주세요.');
    return;
  }
  if (Array.isArray(value)) { if (value.length > 100) fail(400,'INVALID_CONTENT','목록이 너무 깁니다.'); for (const item of value) inspectSite(item,key,depth+1); return; }
  if (value && typeof value === 'object') { for (const [name,item] of Object.entries(value)) { if (['__proto__','constructor','prototype'].includes(name)) fail(400,'INVALID_CONTENT','허용되지 않는 설정입니다.'); inspectSite(item,name,depth+1); } return; }
  if (!['number','boolean'].includes(typeof value) && value !== null) fail(400,'INVALID_CONTENT','설정을 확인해 주세요.');
  if (typeof value === 'number' && !Number.isFinite(value)) fail(400,'INVALID_CONTENT','숫자를 확인해 주세요.');
}
export function validateContent(input) {
  if (!input.site || typeof input.site !== 'object' || !input.settings || typeof input.settings !== 'object') fail(400,'INVALID_CONTENT','홈 화면 설정을 확인해 주세요.');
  const allowedKeys = new Set([...Object.keys(seed.site),'homeCopy','productSections']);
  for (const key of Object.keys(input.site)) if (!allowedKeys.has(key)) fail(400,'INVALID_CONTENT','허용되지 않는 홈 화면 설정입니다.');
  inspectSite(input.site);
  const site = {...structuredClone(seed.site),...input.site};
  if (!site.hero || !Array.isArray(site.hero.slides) || site.hero.slides.length < 1 || site.hero.slides.length > 20 || !site.hero.slides.some(s=>s.enabled!==false)) fail(400,'INVALID_CONTENT','노출할 배너가 하나 이상 필요합니다.');
  integer(site.hero.intervalMs,'배너 전환 시간',3000,30000);
  const ids = new Set();
  for (const slide of site.hero.slides) {
    slug(slide.id,'배너 ID'); if (ids.has(slide.id)) fail(400,'INVALID_CONTENT','배너 ID가 중복되었습니다.'); ids.add(slide.id);
    safeImage(slide.image); safeLink(slide.href); text(slide.alt || '', '사진 설명',300,0); text(slide.linkLabel,'배너 링크 이름',300);
    integer(slide.imageWidth,'배너 너비',1,10000);integer(slide.imageHeight,'배너 높이',1,10000);
  }
  const incoming = input.settings; const settings = structuredClone(defaultSettings);
  settings.storeName = text(incoming.storeName || settings.storeName,'상호',100);
  settings.shippingFee = integer(incoming.shippingFee ?? settings.shippingFee,'배송비',0,100000);
  settings.freeShippingThreshold = integer(incoming.freeShippingThreshold ?? settings.freeShippingThreshold,'무료 배송 기준',0,10000000);
  for (const key of ['background','text','accent']) { const color = incoming.theme?.[key] || settings.theme[key]; if (!/^#[a-f0-9]{6}$/i.test(color)) fail(400,'INVALID_CONTENT','색상 코드를 확인해 주세요.'); settings.theme[key]=color; }
  const sectionKeys = defaultSettings.sectionOrder;
  if (incoming.sectionOrder) { if (!Array.isArray(incoming.sectionOrder) || incoming.sectionOrder.length !== sectionKeys.length || new Set(incoming.sectionOrder).size !== sectionKeys.length || incoming.sectionOrder.some(k=>!sectionKeys.includes(k))) fail(400,'INVALID_CONTENT','홈 구역 순서를 확인해 주세요.'); settings.sectionOrder=incoming.sectionOrder; }
  if (incoming.hiddenSections) { if (!Array.isArray(incoming.hiddenSections) || incoming.hiddenSections.some(k=>!sectionKeys.includes(k))) fail(400,'INVALID_CONTENT','숨김 구역을 확인해 주세요.'); settings.hiddenSections=[...new Set(incoming.hiddenSections)]; }
  for (const key of Object.keys(settings.businessInfo)) settings.businessInfo[key]=text(incoming.businessInfo?.[key] || '', '사업자 표시 정보',500,0);
  for (const key of ['terms','privacyPolicy','refundPolicy']) settings[key]=text(incoming[key] ?? '', '약관 및 운영 정책',20000,0);
  return {site,settings};
}
export async function saveContent(db,user,input) {
  const content = validateContent(input); const revision = integer(input.revision,'변경 버전',0,2147483647);
  const exists = await db.prepare("SELECT revision FROM settings WHERE key='content'").first();
  if ((exists?.revision || 0) !== revision) fail(409,'EDIT_CONFLICT','다른 곳에서 수정한 내용이 있습니다. 새로고침 후 다시 저장해 주세요.');
  const update = exists ? db.prepare("UPDATE settings SET value=?,revision=revision+1 WHERE key='content' AND revision=?").bind(JSON.stringify(content),revision) : db.prepare("INSERT INTO settings (key,value,revision) VALUES ('content',?,1)").bind(JSON.stringify(content));
  const result = await db.batch([update,auditStatement(db,user,'content.update','home')]);
  if (!result[0].meta.changes) fail(409,'EDIT_CONFLICT','다른 곳에서 수정한 내용이 있습니다.');
  return {...content,revision:revision+1};
}
