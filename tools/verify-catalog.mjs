import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";
import { createHash } from "node:crypto";

// tools 폴더의 위치를 기준으로 검사할 프로젝트 파일을 찾습니다.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// 브라우저 전역 window를 흉내 내 데이터 파일을 Node에서도 읽을 수 있게 합니다.
const context = vm.createContext({ window: {} });
for (const file of ["js/site-content.js", "js/products.js", "js/fw26-products.js"]) {
  vm.runInContext(await readFile(path.join(root, file), "utf8"), context);
}
const { LUNA_CATALOG: products, LUNA_SITE: site, LUNA_SECTIONS: sections } = context.window;
assert.equal(products.length, 54);
const sourceData = JSON.parse(await readFile(path.join(root, "assets/catalog-source-data.json"), "utf8"));
assert.equal(sourceData.referenceOnlyEntries.length, 6);
const ids = new Set(products.map((item) => item.id));
assert.equal(ids.size, 54);
assert.ok(products.every((item) => !item.referenceOnly));
await access(path.join(root, site.brand.logo.src));
assert.ok(site.brand.logo.width > 0 && site.brand.logo.height > 0);
for (const item of products) {
  await access(path.join(root, item.image));
  assert.ok(item.source.deck && item.source.slide && item.source.label);
  assert.ok(Array.isArray(item.categories) && item.categories.length);
  assert.ok(Array.isArray(item.detailImages));
  for (const detail of item.detailImages) {
    await access(path.join(root, typeof detail === "string" ? detail : detail.src));
  }
  for (const photo of item.gallery || []) await access(path.join(root, photo.src));
  if (item.assetsConfirmed) {
    assert.ok(item.detailImages.length >= 2 && item.gallery.length === 5);
    assert.ok(item.providedSet && item.variantNames.length && item.facts.length);
    assert.ok(item.detailImages.every((image) => image.width > 0 && image.height > 0 && !image.src.includes('/common/')));
  }
  assert.ok(["pending", "confirmed"].includes(item.colors.status));
  if (item.colors.status === "confirmed") assert.ok(item.colors.items.length);
  for (const color of item.colors.items) assert.match(color.hex, /^#[0-9a-f]{6}$/i);
  if (item.channels.includes("homeshopping")) assert.equal(item.channelAsListed, "홈쇼핑 판매");
}
for (const itemIds of [...Object.values(sections), site.bestProductIds]) {
  assert.equal(new Set(itemIds).size, itemIds.length);
  for (const id of itemIds) assert.ok(products.some((item) => item.id === id));
}
for (const id of Object.values(sections).flat()) {
  const item = products.find((item) => item.id === id);
  assert.ok(!item.categories.includes("cooling"));
}
for (const [id, colors] of Object.entries(site.colorPreviews)) {
  assert.ok(ids.has(id));
  for (const color of colors) {
    assert.match(color.name, /^예시 /);
    assert.match(color.hex, /^#[0-9a-f]{6}$/i);
  }
}
// 배너와 타일이 참조하는 이미지 및 링크 파일이 실제로 있는지 확인합니다.
for (const banner of [...site.hero.slides, ...Object.values(site.categoryHeroes), ...site.categoryTiles]) {
  await access(path.join(root, banner.image));
  assert.ok(banner.title && banner.alt);
  if (banner.mobileImage) await access(path.join(root, banner.mobileImage));
  if (banner.href) await access(path.join(root, banner.href.split("?")[0]));
}
// 홈 배너의 개수와 첫 화면에서 넘기는 순서를 확인합니다.
assert.equal(site.hero.slides.length, 6);
assert.equal(new Set(site.hero.slides.map((slide) => slide.id)).size, site.hero.slides.length);
const cropManifest = JSON.parse(await readFile(path.join(root, "assets/campaign-detail/crop-manifest.json"), "utf8"));
for (const slide of site.hero.slides) {
  assert.ok(ids.has(slide.productId));
  assert.equal(slide.href, `product.html?id=${slide.productId}`);
  const cropped = cropManifest.images.find((image) => image.id === slide.id);
  assert.ok(cropped, `배너 추출 기록이 없습니다: ${slide.id}`);
  assert.equal(slide.image, cropped.output);
  assert.equal(slide.imageWidth, cropped.width);
  assert.equal(slide.imageHeight, cropped.height);
  const original = products.find((item) => item.id === slide.productId).detailImages.find((image) => image.src === cropped.source);
  assert.ok(original, `배너의 원본 상세사진을 찾을 수 없습니다: ${slide.id}`);
  assert.equal(cropped.sourceWidth, original.width);
  assert.equal(cropped.sourceHeight, original.height);
  assert.equal(createHash("sha256").update(await readFile(path.join(root, cropped.source))).digest("hex"), cropped.sourceSha256);
  const output = await readFile(path.join(root, cropped.output));
  assert.equal(createHash("sha256").update(output).digest("hex"), cropped.sha256);
  assert.ok(output.length < 200 * 1024, `배너 용량이 큽니다: ${slide.id}`);
  const { x, y, width, height } = cropped.crop;
  assert.ok([x, y, width, height].every(Number.isInteger));
  assert.ok(x >= 0 && y >= 0 && width > 0 && height > 0);
  assert.ok(x + width <= original.width && y + height <= original.height);
  assert.equal(width * 4, height * 3);
}
assert.equal(products.filter((item) => item.assetsConfirmed).length, 4);
const detailManifest = JSON.parse(await readFile(path.join(root, "assets/fw26/detail-manifest.json"), "utf8"));
const bannerManifest = JSON.parse(await readFile(path.join(root, "assets/fw26/banner-manifest.json"), "utf8"));
for (const supplied of detailManifest.products) {
  const product = products.find((item) => item.id === supplied.id);
  const expected = supplied.images.filter((image) => image.localPath.includes(`/${supplied.id}/`));
  assert.deepEqual(Array.from(product.detailImages.map((image) => image.src)), expected.map((image) => image.localPath));
  for (const image of supplied.images) {
    assert.equal(createHash("sha256").update(await readFile(path.join(root, image.localPath))).digest("hex"), image.sha256);
  }
}
for (const image of bannerManifest.files) {
  assert.equal(createHash("sha256").update(await readFile(path.join(root, image.file))).digest("hex"), image.sha256);
}
assert.ok(site.hero.slides.every((slide) => /^(product|products)\.html/.test(slide.href)));
assert.equal(new Set(site.homeSeries.map((series) => series.id)).size, site.homeSeries.length);
for (const series of site.homeSeries) {
  assert.ok(series.label && series.title && series.products.length > 0);
  await access(path.join(root, series.href.split("?")[0]));
  assert.equal(new Set(series.products.map((item) => item.id)).size, series.products.length);
  for (const item of series.products) {
    assert.ok(ids.has(item.id), `시리즈의 상품을 찾을 수 없습니다: ${item.id}`);
    assert.ok(item.tag && item.note);
    if (item.image) {
      await access(path.join(root, item.image));
      assert.ok(item.alt);
    }
  }
  if (series.texture) {
    await access(path.join(root, series.texture.image));
    assert.ok(ids.has(series.texture.productId));
  }
}
assert.ok(site.hero.intervalMs >= 5000 && site.hero.intervalMs <= 7000);
assert.equal(site.productRail.intervalMs, 0);
assert.equal(products.filter((item) => item.channels.includes("homeshopping")).length, 12);
assert.equal(products.filter((item) => item.materialTags.includes("microfiber")).length, 16);
console.log("검증 완료: 상품 54개·원문 보관 참고 6개, 26FW 공식 자료 4종·상세 순서·원본 해시, 사진·링크·겨울/홈쇼핑 분류·홈 구성.");
