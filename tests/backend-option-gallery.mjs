import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../server/runtime/sqlite.mjs';
import { saveProduct, getProduct, getProducts } from '../server/catalog.mjs';
import { handleRequest } from '../server/api.mjs';

const admin = { id:'gallery-admin', role:'admin' };
const full = 'assets/fw26/mink/detail-01.jpg';
const detail = 'assets/fw26/mink/detail-02.jpg';
async function fixture(t) {
  const db = await openDatabase({filename:':memory:'});
  t.after(()=>db.close());
  db.sqlite.prepare("INSERT INTO users(id,email,name,password_hash,role,created_at,terms_accepted_at) VALUES (?,?,?,?,?,1,1)").run(admin.id,'gallery-admin@example.test','사진 테스트 관리자','unused-test-hash','admin');
  const input = {id:'gallery-product',name:'옵션 사진 테스트',category:'blanket',status:'active',image:full,gallery:[{src:detail,alt:'공통 사진'}],variants:[
    {id:'navy',name:'네이비',price:20000,stock:4,image:full,gallery:[{src:detail,alt:'네이비 상세'}, {src:full,alt:'네이비 전체'}]},
    {id:'cream',name:'크림',price:null,stock:0,image:null},
  ]};
  return {db,input};
}

test('옵션 추가사진은 순서와 설명을 저장하고 대표사진·가격·재고와 독립적으로 유지된다',async t=>{
  const {db,input}=await fixture(t);
  const created=await saveProduct(db,admin,input,null,true);
  assert.deepEqual(created.variants[0].gallery,input.variants[0].gallery);
  assert.deepEqual(created.variants[1].gallery,[]);
  assert.equal(Object.hasOwn(created,'variantGalleries'),false);
  const oldClient={...created,description:'다른 항목 수정',variants:created.variants.map(({gallery,...variant})=>variant)};
  const kept=await saveProduct(db,admin,oldClient,created.id,false);
  assert.deepEqual(kept.variants[0].gallery,input.variants[0].gallery);
  assert.equal(kept.variants[0].image,full);assert.equal(kept.variants[0].price,20000);assert.equal(kept.variants[0].stock,4);
  const ordered={...kept,variants:kept.variants.map(v=>v.id==='navy'?{...v,gallery:[...v.gallery].reverse()}:v)};
  const saved=await saveProduct(db,admin,ordered,created.id,false);
  assert.equal(saved.variants[0].gallery[0].alt,'네이비 전체');
  assert.deepEqual((await getProducts(db))[0].variants[0].gallery,saved.variants[0].gallery);
  const cleared=await saveProduct(db,admin,{...saved,variants:saved.variants.map(v=>({...v,gallery:[]}))},created.id,false);
  assert.deepEqual(cleared.variants[0].gallery,[]);
  assert.equal(cleared.variants[0].image,full);
  assert.deepEqual(cleared.gallery,input.gallery);
});

test('잘못된 옵션 추가사진·외부 주소·최대9장 초과 요청은 저장 전에 차단한다',async t=>{
  const {db,input}=await fixture(t),created=await saveProduct(db,admin,input,null,true);
  for(const gallery of [null,{},[null],[42],[[]],[{}],[{src:'https://other.test/tracker.jpg'}],[{src:'assets/../secret.jpg'}],Array(10).fill({src:full})]) {
    await assert.rejects(saveProduct(db,admin,{...created,variants:[{...created.variants[0],gallery},created.variants[1]]},created.id,false),e=>e.status===400);
    assert.deepEqual(await getProduct(db,created.id),created);
  }
  const nine=await saveProduct(db,admin,{...created,variants:[{...created.variants[0],gallery:Array.from({length:9},(_,i)=>({src:full,alt:`사진 ${i+1}`}))},created.variants[1]]},created.id,false);
  assert.equal(nine.variants[0].gallery.length,9);
});

test('비활성 옵션과 구버전 데이터의 사진을 보존하고 충돌한 수정은 반영하지 않는다',async t=>{
  const {db,input}=await fixture(t),created=await saveProduct(db,admin,input,null,true);
  const updated=await saveProduct(db,admin,{...created,variants:[created.variants[1]]},created.id,false);
  const disabled=updated.variants.find(v=>v.id==='navy');
  assert.equal(disabled.active,false);assert.deepEqual(disabled.gallery,input.variants[0].gallery);
  assert.equal((await getProducts(db))[0].variants.length,1);
  assert.equal((await getProducts(db,true))[0].variants.length,2);
  await assert.rejects(saveProduct(db,admin,{...created,variants:created.variants.map(v=>({...v,gallery:[]}))},created.id,false),e=>e.code==='EDIT_CONFLICT');
  assert.deepEqual((await getProduct(db,created.id)).variants.find(v=>v.id==='navy').gallery,input.variants[0].gallery);
  const restored=await saveProduct(db,admin,{...updated,variants:updated.variants.map(v=>({...v,active:true}))},created.id,false);
  assert.deepEqual(restored.variants.find(v=>v.id==='navy').gallery,input.variants[0].gallery);
});

test('옵션 ID가 객체 속성명이어도 사진을 안전하게 분리하고 내부 저장 맵 입력을 무시한다',async t=>{
  const {db,input}=await fixture(t);
  input.variants=[{...input.variants[0],id:'__proto__'}, {...input.variants[1],id:'constructor'}];
  input.variantGalleries={constructor:[{src:'https://other.test/unsafe.jpg'}]};
  const saved=await saveProduct(db,admin,input,null,true);
  assert.deepEqual(saved.variants.find(v=>v.id==='__proto__').gallery,input.variants[0].gallery);
  assert.deepEqual(saved.variants.find(v=>v.id==='constructor').gallery,[]);
  assert.equal({}.gallery,undefined);
  const response=await handleRequest(new Request('https://shop.test/api/storefront'),{DB:db});
  const publicProduct=(await response.json()).products[0];
  assert.equal(Object.hasOwn(publicProduct,'variantGalleries'),false);
  assert.deepEqual(publicProduct.variants.find(v=>v.id==='__proto__').gallery,input.variants[0].gallery);
  const denied=await handleRequest(new Request('https://shop.test/api/admin/products/gallery-product',{method:'PUT',headers:{origin:'https://shop.test','x-luna-request':'1','content-type':'application/json'},body:JSON.stringify(saved)}),{DB:db});
  assert.equal(denied.status,401);
});
