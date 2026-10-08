import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const context = vm.createContext({ window: {} });
for (const file of ["js/site-content.js", "js/products.js"]) {
  vm.runInContext(await readFile(path.join(root, file), "utf8"), context);
}
const { LUNA_CATALOG: products, LUNA_REFERENCES: references, LUNA_SITE: site, LUNA_SECTIONS: sections } = context.window;
assert.equal(products.length, 54);
assert.equal(references.length, 6);
const ids = new Set([...products, ...references].map((item) => item.id));
assert.equal(ids.size, 60);
await access(path.join(root, site.brand.logo.src));
assert.ok(site.brand.logo.width > 0 && site.brand.logo.height > 0);
for (const item of [...products, ...references]) {
  await access(path.join(root, item.image));
  assert.ok(item.source.deck && item.source.slide && item.source.label);
  if (item.referenceOnly) continue;
  assert.ok(Array.isArray(item.categories) && item.categories.length);
  assert.ok(Array.isArray(item.detailImages));
  for (const detail of item.detailImages) {
    await access(path.join(root, typeof detail === "string" ? detail : detail.src));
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
for (const banner of [...site.hero.slides, ...Object.values(site.categoryHeroes), ...site.categoryTiles]) {
  await access(path.join(root, banner.image));
  assert.ok(banner.title && banner.alt);
  if (banner.mobileImage) await access(path.join(root, banner.mobileImage));
  if (banner.href) await access(path.join(root, banner.href.split("?")[0]));
}
assert.equal(site.hero.slides.length, 3);
assert.ok(site.hero.slides.every((slide) => /^(product|products)\.html/.test(slide.href)));
for (const link of site.shoppingLinks) await access(path.join(root, link.href.split("?")[0]));
assert.ok(site.hero.intervalMs >= 5000 && site.hero.intervalMs <= 7000);
assert.equal(site.productRail.intervalMs, 0);
assert.equal(products.filter((item) => item.channels.includes("homeshopping")).length, 12);
assert.equal(products.filter((item) => item.materialTags.includes("microfiber")).length, 16);
console.log("검증 완료: 상품 54개·참고 6개, 이미지·링크, 겨울/홈쇼핑 분류, 색상 예시, 홈 시즌 구성.");
