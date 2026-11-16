import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { webcrypto } from 'node:crypto';
import vm from 'node:vm';

const source = await readFile(new URL('../js/admin.js', import.meta.url), 'utf8');
const productFixture = () => ({
  id: 'navy-test', name: '사진 시험 상품', category: 'blanket', description: '',
  image: 'assets/blanket.jpg', price: 39000, status: 'draft', gallery: [], detailImages: [],
  variants: [{ id: 'navy', name: '네이비', price: 39000, stock: 7, active: true, image: 'assets/navy.jpg', gallery: [] }],
});
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
const response = data => ({ ok: true, json: async () => data });

function harness() {
  let api;
  const state = { url: '', overrides: {}, notices: [], errors: [], requests: [], uploadCount: 0, failAfter: Infinity, fetchHook: null };
  const events = {}, dialogEvents = {}, submitButton = { disabled: false, textContent: '상품 저장' };
  const form = {
    dataset: { form: 'product' }, inert: false,
    elements: { namedItem: name => name === 'detailHtml' && api.state.detailMode === 'html' ? {} : null },
    closest: () => form,
    querySelector: selector => selector === '[type="submit"]' ? submitButton : null,
    querySelectorAll: () => [], append: () => {},
  };
  const dialog = {
    open: true, scrollTop: 0, innerHTML: '', attributes: {},
    querySelector(selector) {
      if (selector === '[data-form="product"]') return form;
      if (selector.startsWith('[name="variant-gallery-url-')) return { value: state.url };
      if (selector === '[name="detailHtml"]') return { value: api.state.editProduct.detailHtml };
      return null;
    },
    querySelectorAll: () => [],
    setAttribute(name, value) { this.attributes[name] = value; },
    removeAttribute(name) { delete this.attributes[name]; },
    addEventListener: (name, callback) => { dialogEvents[name] = callback; },
    close() { this.open = false; }, showModal() { this.open = true; },
  };
  const root = { querySelectorAll: () => [] };
  const document = {
    querySelector: selector => selector === '#admin-root' ? root : selector === '#editor-dialog' ? dialog : null,
    querySelectorAll: () => [],
    addEventListener: (name, callback) => { events[name] = callback; },
    createElement: () => ({ setAttribute: () => {}, remove: () => {}, focus: () => {} }),
  };
  class FormValues extends Map {
    constructor(target) {
      super();
      if (!target) return;
      const product = api.state.editProduct;
      for (const key of ['id', 'name', 'category', 'description', 'image', 'status', 'badge', 'collection', 'price', 'detailHtml']) this.set(key, product[key] ?? '');
      this.set('bestRank', '');
      product.variants.forEach((variant, index) => {
        this.set(`variant-name-${index}`, variant.name);
        this.set(`variant-price-${index}`, variant.price ?? '');
        this.set(`variant-stock-${index}`, variant.stock);
        if (variant.active !== false) this.set(`variant-active-${index}`, 'on');
        this.set(`variant-image-${index}`, variant.image || '');
        variant.gallery?.forEach((photo, photoIndex) => this.set(`variant-gallery-alt-${index}-${photoIndex}`, photo.alt || ''));
      });
      for (const [key, value] of Object.entries(state.overrides)) this.set(key, value);
    }
    append(key, value) { this.set(key, value); }
    getAll() { return []; }
  }
  class LoadedImage {
    set src(value) { this.naturalWidth = 1000; this.naturalHeight = 1000; queueMicrotask(() => this.onload?.()); }
  }
  const sandbox = {
    document, window: { addEventListener: () => {}, notices: state.notices, errors: state.errors },
    FormData: FormValues, URL, location: { origin: 'https://lunaandsleep.co.kr', href: 'https://lunaandsleep.co.kr/admin.html' },
    crypto: webcrypto, MutationObserver: class { observe() {} }, Image: LoadedImage,
    AbortController, TextEncoder, TextDecoder, setTimeout, clearTimeout, queueMicrotask, console, confirm: () => true,
    fetch: async (path, options) => {
      state.requests.push({ path, options });
      if (state.fetchHook) return state.fetchHook(path, options);
      if (path === '/api/admin/media') {
        assert.equal(api.state.detailBusy, true);
        assert.equal(form.inert, true);
        state.uploadCount++;
        return state.uploadCount > state.failAfter
          ? { ok: false, status: 503, json: async () => ({ error: { message: '일시적인 업로드 오류' } }) }
          : response({ url: `/api/media/${state.uploadCount.toString(16)}.jpg` });
      }
      return response({});
    },
  };
  const replacement = `
    window.testAdmin = {state, readProductForm, editVariantPhoto, upload, readDetailFile, uploadDetailImages, normalizeVariantPhotoUrl, closeDialog, openProduct, variantPreviewImage, variantPhotoSummary, variantImageControls};
    renderProductDialog = () => {};
    showPage = async () => {};
    toast = message => window.notices.push(message);
    formError = (_form, message) => window.errors.push(message);
  })();`;
  assert.match(source, /  init\(\);\s*\}\)\(\);\s*$/);
  vm.runInNewContext(source.replace(/  init\(\);\s*\}\)\(\);\s*$/, replacement), sandbox);
  api = sandbox.window.testAdmin;
  api.state.editProduct = productFixture();
  api.state.products = [productFixture()];
  api.state.productExists = true;
  const photoAction = (action, photoIndex, direction) => api.editVariantPhoto({ dataset: { variantPhotoAction: action, variantIndex: '0', photoIndex: String(photoIndex), direction: String(direction) } });
  const fileInput = count => ({
    dataset: { upload: 'variant-gallery', variantUpload: '0' },
    files: Array.from({ length: count }, (_, index) => ({ name: `image${index}.jpg`, size: 1024, type: 'image/jpeg' })),
    closest: () => ({ after: () => {} }), disabled: false, value: '',
  });
  const submit = () => events.submit({ target: form, preventDefault: () => {} });
  return { api, state, dialog, form, events, dialogEvents, submitButton, photoAction, fileInput, submit };
}

test('옵션 메인사진이 없을 때 관리자 미리보기는 첫 서브사진을 쓰고 공통사진과 구분한다', () => {
  const h = harness(), product = productFixture();
  const variant = { ...product.variants[0], image: null, gallery: [{ src: 'assets/navy-detail.jpg', alt: '네이비 상세' }] };
  assert.equal(h.api.variantPreviewImage(product, variant), 'assets/navy-detail.jpg');
  assert.match(h.api.variantPhotoSummary(variant), /공통사진은 섞이지/);
  const markup = h.api.variantImageControls(product, variant, 0);
  assert.match(markup, /data-variant-preview="0" src="assets\/navy-detail.jpg"/);
  assert.match(markup, /메인사진 \(대표사진\)/);
  assert.match(markup, /서브사진 \(추가사진\)/);
  assert.equal(h.api.variantPreviewImage(product, { ...variant, image: 'assets/navy.jpg' }), 'assets/navy.jpg');
  assert.equal(h.api.variantPreviewImage(product, { ...variant, gallery: [] }), product.image);
});

test('관리자 사진 업로드·주소 추가·설명·정렬·삭제 후 저장 요청에 사진과 기존 상품 값이 보존된다', async () => {
  const h = harness();
  await h.api.upload(h.fileInput(2));
  h.state.url = 'https://lunaandsleep.co.kr/assets/detail.jpg';
  h.photoAction('add-url');
  h.state.overrides = { 'variant-gallery-alt-0-2': '네이비 상세컷' };
  h.photoAction('move', 2, -1);
  h.state.overrides = {};
  h.photoAction('remove', 0);
  await h.submit();
  const save = h.state.requests.find(request => request.path === '/api/admin/products/navy-test');
  assert.ok(save);
  assert.equal(save.options.method, 'PUT');
  const payload = JSON.parse(save.options.body);
  assert.deepEqual(payload.variants[0].gallery, [{ src: '/assets/detail.jpg', alt: '네이비 상세컷' }, { src: '/api/media/2.jpg', alt: '' }]);
  assert.equal(payload.variants[0].image, 'assets/navy.jpg');
  assert.equal(payload.variants[0].price, 39000);
  assert.equal(payload.variants[0].stock, 7);
  assert.equal(h.api.state.productSaving, false);
  assert.equal(h.form.inert, false);
});

test('사진 최대9장과 중복 주소를 검사하고 잘못된 주소·경로를 허용하지 않는다', async () => {
  const h = harness();
  for (const value of ['https://other.test/detail.jpg', 'javascript:alert(1)', 'assets/../secret.jpg', 'https://lunaandsleep.co.kr/assets/a.jpg?tracking=1']) assert.throws(() => h.api.normalizeVariantPhotoUrl(value));
  h.state.url = 'assets/detail.jpg';
  h.photoAction('add-url');
  h.state.url = 'https://lunaandsleep.co.kr/assets/detail.jpg';
  h.photoAction('add-url');
  assert.equal(h.api.state.editProduct.variants[0].gallery.length, 1);
  h.api.state.editProduct.variants[0].gallery = Array.from({ length: 9 }, (_, index) => ({ src: `assets/${index}.jpg`, alt: '' }));
  h.state.url = 'assets/another.jpg';
  h.photoAction('add-url');
  await h.api.upload(h.fileInput(1));
  assert.equal(h.api.state.editProduct.variants[0].gallery.length, 9);
  assert.equal(h.state.requests.length, 0);
  assert.equal(h.api.state.detailBusy, false);
  assert.equal(h.form.inert, false);
});

test('여러 사진 중 업로드가 일부 실패해도 성공한 사진을 보존하고 편집 잠금을 해제한다', async () => {
  const h = harness();
  h.state.failAfter = 1;
  await h.api.upload(h.fileInput(2));
  assert.equal(h.api.state.editProduct.variants[0].gallery.length, 1);
  assert.equal(h.api.state.editProduct.variants[0].gallery[0].src, '/api/media/1.jpg');
  assert.ok(h.state.notices.some(notice => notice.includes('먼저 올린 1장')));
  assert.equal(h.api.state.detailBusy, false);
  assert.equal(h.form.inert, false);
  await h.submit();
  const save = h.state.requests.find(request => request.path === '/api/admin/products/navy-test');
  assert.equal(JSON.parse(save.options.body).variants[0].gallery[0].src, '/api/media/1.jpg');
});

async function assertSavingBlocksChanges(h) {
  assert.equal(h.api.state.productSaving, true);
  assert.equal(h.form.inert, true);
  assert.equal(h.dialog.attributes['aria-busy'], 'true');
  assert.equal(h.submitButton.disabled, true);
  const snapshot = JSON.stringify(h.api.state.editProduct), count = h.state.requests.length;
  await h.api.upload(h.fileInput(1));
  await h.api.readDetailFile(h.fileInput(1));
  await h.api.uploadDetailImages(h.fileInput(1));
  h.photoAction('move', 0, 1);
  h.photoAction('remove', 0);
  h.state.url = 'assets/new.jpg';
  h.photoAction('add-url');
  h.api.closeDialog();
  h.api.openProduct();
  h.dialogEvents.cancel({ preventDefault: () => {} });
  await h.events.click({ target: { closest: () => ({ dataset: { action: 'add-variant' } }) } });
  await h.submit();
  assert.equal(h.state.requests.length, count);
  assert.equal(JSON.stringify(h.api.state.editProduct), snapshot);
  assert.equal(h.dialog.open, true);
  assert.equal(h.form.inert, true);
}

test('HTML 확인과 상품 저장 대기 중 사진 추가·정렬·삭제·닫기·다른 상품 열기·중복 저장을 차단한다', async () => {
  const h = harness(), previewStarted = deferred(), previewRelease = deferred(), saveStarted = deferred(), saveRelease = deferred();
  h.api.state.detailMode = 'html';
  h.api.state.editProduct.detailHtml = '<p>네이비 상세</p>';
  h.api.state.editProduct.variants[0].gallery = [{ src: 'assets/full.jpg', alt: '전체' }, { src: 'assets/detail.jpg', alt: '상세' }];
  h.state.fetchHook = async path => {
    if (path === '/api/admin/detail-html/preview') { previewStarted.resolve(); await previewRelease.promise; return response({ html: '<p>네이비 상세</p>', missingImages: [], warnings: [] }); }
    assert.equal(path, '/api/admin/products/navy-test');
    saveStarted.resolve(); await saveRelease.promise; return response({});
  };
  const saving = h.submit();
  await previewStarted.promise;
  await assertSavingBlocksChanges(h);
  previewRelease.resolve();
  await saveStarted.promise;
  await assertSavingBlocksChanges(h);
  saveRelease.resolve();
  await saving;
  assert.equal(h.api.state.productSaving, false);
  assert.equal(h.form.inert, false);
  assert.equal(h.submitButton.disabled, false);
  assert.equal(h.submitButton.textContent, '상품 저장');
  assert.equal(h.dialog.open, false);
  assert.equal(h.state.requests.filter(request => request.path === '/api/admin/products/navy-test').length, 1);
});

test('상품 저장 실패 시 입력과 사진을 유지하며 잠금을 해제해 재수정·재저장할 수 있다', async () => {
  const h = harness();
  h.api.state.modalDirty = true;
  h.api.state.editProduct.variants[0].gallery = [{ src: 'assets/detail.jpg', alt: '상세' }];
  h.state.fetchHook = async () => ({ ok: false, status: 503, json: async () => ({ error: { message: '저장 실패' } }) });
  await h.submit();
  assert.equal(h.api.state.productSaving, false);
  assert.equal(h.form.inert, false);
  assert.equal(h.submitButton.disabled, false);
  assert.equal(h.dialog.open, true);
  assert.equal(h.api.state.modalDirty, true);
  assert.equal(h.api.state.editProduct.variants[0].gallery[0].src, 'assets/detail.jpg');
  assert.ok(h.state.errors.includes('저장 실패'));
  h.photoAction('remove', 0);
  h.state.fetchHook = async () => response({});
  await h.submit();
  assert.equal(h.dialog.open, false);
  const last = h.state.requests.at(-1);
  assert.deepEqual(JSON.parse(last.options.body).variants[0].gallery, []);
});
