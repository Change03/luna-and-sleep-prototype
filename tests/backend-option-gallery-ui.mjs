import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const pages = await readFile(new URL('../js/pages.js', import.meta.url), 'utf8');
const commerce = await readFile(new URL('../js/commerce.js', import.meta.url), 'utf8');
const galleryCode = pages.slice(pages.indexOf('  function productGalleryPhotos('), pages.indexOf('  function renderProduct('));
const bindCode = commerce.slice(commerce.indexOf('  async function bindProduct('), commerce.indexOf('  async function renderCart('));
const escapeHtml = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const product = { id: 'blanket', name: '밍크 담요', image: '/base.jpg', gallery: [{ src: '/base-detail.jpg', alt: '공통 상세' }], status: 'active' };
const navy = { id: 'navy', name: '네이비', image: '/navy.jpg', gallery: [{ src: '/navy-detail.jpg', alt: '네이비 상세컷' }], price: 39000, stock: 5, active: true };
const pink = { id: 'pink', name: '핑크', image: '/pink.jpg', gallery: [{ src: '/pink-detail.jpg' }], price: null, stock: 5, active: true };

class Element {
  constructor() { this.hidden = false; this.attributes = {}; this.dataset = {}; this.listeners = {}; this.textContent = ''; this.disabled = false; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  removeAttribute(name) { delete this.attributes[name]; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
}
class Thumbnails extends Element {
  set innerHTML(value) {
    this.html = value;
    this.buttons = [...value.matchAll(/data-gallery-index="(\d+)" aria-label="([^"]*)" aria-pressed="(true|false)"/g)].map(match => {
      const button = new Element(); button.dataset.galleryIndex = match[1]; button.setAttribute('aria-pressed', match[3]); button.closest = () => button; return button;
    });
  }
  querySelectorAll() { return this.buttons; }
  contains(button) { return this.buttons.includes(button); }
}
function galleryFixture() {
  const photo = new Element(), thumbnails = new Thumbnails(), status = new Element(), placeholder = new Element(), pending = [];
  photo.src = product.image;
  const nodes = { '#product-main-photo': photo, '.product-thumbnails': thumbnails, '#gallery-status': status, '.product-photo-status': placeholder };
  const root = { querySelector: selector => nodes[selector] };
  const context = vm.createContext({ URL, location: { href: 'https://shop.test/product.html?id=blanket' }, escapeHtml, Image: class {
    decode() { return new Promise((resolve, reject) => pending.push({ src: this.src, resolve, reject })); }
  } });
  vm.runInContext(galleryCode, context);
  const gallery = context.mountProductGallery(product, root);
  return { ...nodes, photo, thumbnails, status, placeholder, pending, gallery, photos: context.productGalleryPhotos };
}

test('옵션을 선택하면 해당 대표·추가 사진만 구성하고 공통 사진과 다른 색상을 섞지 않는다', () => {
  const { photos } = galleryFixture();
  assert.deepEqual(Array.from(photos(product, navy), value => value.src), ['/navy.jpg', '/navy-detail.jpg']);
  assert.deepEqual(Array.from(photos(product, { ...navy, gallery: [] }), value => value.src), ['/navy.jpg']);
  assert.deepEqual(Array.from(photos(product, { name: '기본', image: null, gallery: [] }), value => value.src), ['/base.jpg', '/base-detail.jpg']);
  const duplicated = { ...navy, gallery: [{ src: 'https://shop.test/navy.jpg' }, ...navy.gallery] };
  assert.deepEqual(Array.from(photos(product, duplicated), value => value.src), ['/navy.jpg', '/navy-detail.jpg']);
});

test('대표 사진이 자동이면 첫 추가 사진을 상세·장바구니에 표시하고 공통 사진과 섞지 않는다', async () => {
  const variant = { ...navy, image: null, gallery: [{ src: '/navy-full.jpg', alt: '네이비 전체샷' }, ...navy.gallery] };
  const item = { ...product, variants: [variant] };
  const line = { productId: item.id, variantId: variant.id, quantity: 1 };
  const context = vm.createContext({ byId: new Map([[item.id, item]]) });
  vm.runInContext(commerce.slice(commerce.indexOf('  function resolveLine('), commerce.indexOf('  function amounts(')), context);
  const { gallery, pending, photo, thumbnails, photos } = galleryFixture();
  const selected = gallery.setVariant(variant);
  assert.equal(pending[0].src, '/navy-full.jpg');
  assert.doesNotMatch(thumbnails.html, /base/);
  pending[0].resolve(); await selected;
  assert.equal(photo.src, '/navy-full.jpg'); assert.equal(photo.alt, '네이비 전체샷');
  assert.equal(context.resolveLine(line).image, '/navy-full.jpg');
  assert.equal(variant.image, null);
  variant.gallery.reverse();
  assert.equal(context.resolveLine(line).image, '/navy-detail.jpg');
  assert.equal(photos(item, variant)[0].src, '/navy-detail.jpg');
  variant.image = '/navy-main.jpg';
  assert.equal(context.resolveLine(line).image, '/navy-main.jpg');
  assert.equal(photos(item, variant)[0].src, '/navy-main.jpg');
  variant.image = null; variant.gallery = [];
  assert.equal(context.resolveLine(line).image, '/base.jpg');
  assert.deepEqual(Array.from(photos(item, variant), value => value.src), ['/base.jpg', '/base-detail.jpg']);
});

test('옵션의 상세컷 썸네일 선택과 공통 갤러리 복귀가 사진과 접근성 상태를 함께 바꾼다', async () => {
  const { gallery, pending, photo, thumbnails } = galleryFixture();
  const selected = gallery.setVariant(navy);
  assert.equal(photo.hidden, true); assert.equal(thumbnails.buttons.length, 2);
  pending[0].resolve(); assert.equal(await selected, true);
  assert.equal(photo.src, '/navy.jpg'); assert.equal(photo.hidden, false);
  assert.equal(thumbnails.buttons[0].attributes['aria-pressed'], 'true');
  thumbnails.listeners.click({ target: thumbnails.buttons[1] });
  assert.equal(pending[1].src, '/navy-detail.jpg');
  pending[1].resolve(); await new Promise(setImmediate);
  assert.equal(photo.src, '/navy-detail.jpg'); assert.equal(photo.alt, '네이비 상세컷');
  assert.equal(thumbnails.buttons[0].attributes['aria-pressed'], 'false'); assert.equal(thumbnails.buttons[1].attributes['aria-pressed'], 'true');
  const reset = gallery.reset(); pending[2].resolve(); await reset;
  assert.equal(photo.src, '/base.jpg'); assert.match(thumbnails.html, /base-detail\.jpg/); assert.doesNotMatch(thumbnails.html, /navy/);
});

test('빠른 옵션 전환에서 늦게 도착한 이전 옵션 사진이 현재 옵션을 덮어쓰지 않는다', async () => {
  const { gallery, pending, photo, thumbnails } = galleryFixture();
  const first = gallery.setVariant(navy), second = gallery.setVariant(pink);
  assert.equal(photo.hidden, true); assert.match(thumbnails.html, /pink-detail/); assert.doesNotMatch(thumbnails.html, /navy/);
  pending[1].resolve(); assert.equal(await second, true); assert.equal(photo.src, '/pink.jpg');
  pending[0].resolve(); assert.equal(await first, null); assert.equal(photo.src, '/pink.jpg');
  assert.equal(photo.hidden, false); assert.equal(photo.attributes['aria-busy'], undefined);
});

test('사진 실패 시 이전 색상을 숨기고 현재 옵션의 다른 사진으로 다시 선택할 수 있다', async () => {
  const { gallery, pending, photo, placeholder, status, thumbnails } = galleryFixture();
  const first = gallery.setVariant(navy); pending[0].resolve(); await first;
  const failed = gallery.setVariant(pink); pending[1].reject(new Error('missing')); assert.equal(await failed, false);
  assert.equal(photo.hidden, true); assert.equal(placeholder.hidden, false); assert.match(status.textContent, /불러오지 못/);
  assert.doesNotMatch(thumbnails.html, /navy/);
  const retried = gallery.selectPhoto(1); pending[2].resolve(); await retried;
  assert.equal(photo.src, '/pink-detail.jpg'); assert.equal(photo.hidden, false); assert.equal(placeholder.hidden, true);
});

test('늦게 실패한 이전 사진이 새 옵션의 로딩 상태나 안내를 바꾸지 않는다', async () => {
  const { gallery, pending, photo, status } = galleryFixture();
  const first = gallery.setVariant(navy), second = gallery.setVariant(pink);
  pending[0].reject(new Error('old failure')); assert.equal(await first, null);
  assert.equal(photo.hidden, true); assert.equal(photo.attributes['aria-busy'], 'true'); assert.match(status.textContent, /불러오고/);
  pending[1].resolve(); await second; assert.equal(photo.src, '/pink.jpg'); assert.doesNotMatch(status.textContent, /못/);
});

async function purchaseFixture() {
  const select = new Element(), quantity = new Element(), stock = new Element(), imageNote = new Element(), price = new Element(), note = new Element();
  const cartButton = new Element(), buyButton = new Element(), selectedVariants = [];
  select.value = ''; quantity.value = '1';
  const nodes = { select, input: quantity, '#purchase-stock': stock, '#variant-image-note': imageNote, '#add-to-cart': cartButton, '#buy-now': buyButton };
  const options = new Element(); options.querySelector = selector => nodes[selector]; options.querySelectorAll = () => [cartButton, buyButton];
  const purchase = { querySelector: () => null, before() {} };
  const outOfStock = { id: 'sold-out', name: '품절', image: '/sold.jpg', price: 39000, stock: 0, active: true };
  const item = { ...product, variants: [navy, pink, outOfStock] };
  const document = { createElement: () => options, addEventListener() {}, querySelector: selector => ({ '.purchase-actions': purchase, '.availability-note': note, '.detail-price strong': price })[selector] };
  const context = vm.createContext({ document, state: { online: true }, byId: new Map([[item.id, item]]), params: new URLSearchParams('id=blanket'), esc: escapeHtml, isLive: () => false, money: value => `${Number(value)}원`, priceLabel: () => '39000원', window: { LunaProductGallery: { async setVariant(variant) { selectedVariants.push(variant?.id || null); return true; } } } });
  vm.runInContext(bindCode, context); await context.bindProduct();
  return { options, select, quantity, stock, price, cartButton, buyButton, selectedVariants };
}

test('가격 미정·품절 옵션도 사진 선택은 허용하지만 장바구니와 구매는 차단한다', async () => {
  const { options, select, quantity, price, stock, cartButton, buyButton, selectedVariants } = await purchaseFixture();
  assert.doesNotMatch(options.innerHTML.match(/<select[\s\S]*?<\/select>/)[0], /disabled/);
  select.value = 'navy'; select.listeners.change();
  assert.equal(cartButton.disabled, false); assert.equal(buyButton.disabled, false); assert.equal(quantity.disabled, false);
  select.value = 'pink'; select.listeners.change();
  assert.equal(cartButton.disabled, true); assert.equal(buyButton.disabled, true); assert.equal(quantity.disabled, true); assert.equal(price.textContent, '판매가 미정');
  select.value = 'sold-out'; select.listeners.change();
  assert.equal(cartButton.disabled, true); assert.equal(buyButton.disabled, true); assert.match(stock.textContent, /품절/);
  assert.deepEqual(selectedVariants, ['navy', 'pink', 'sold-out']);
  select.value = ''; select.listeners.change(); assert.equal(selectedVariants.at(-1), null);
});
