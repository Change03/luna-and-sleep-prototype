import { cp, mkdir, readdir, readFile, lstat, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.resolve(root, "dist");
if (path.dirname(output) !== root || path.basename(output) !== "dist") throw new Error("게시 폴더 경로를 확인하세요.");
const existing = await lstat(output).catch((error) => {
  if (error.code !== "ENOENT") throw error;
  return null;
});
if (existing?.isSymbolicLink()) throw new Error("게시 폴더는 심볼릭 링크일 수 없습니다.");
if (existing) await rm(output, { recursive: true });
await mkdir(output);
const pages = (await readdir(root)).filter((name) => /\.(html|css)$/.test(name));
await Promise.all(pages.map((name) => cp(path.join(root, name), path.join(output, name))));
await cp(path.join(root, "js"), path.join(output, "js"), { recursive: true });
await cp(path.join(root, "assets"), path.join(output, "assets"), {
  recursive: true,
  filter: async (source) => {
    const relative = path.relative(path.join(root, "assets"), source).replaceAll(path.sep, "/");
    if (relative === "fw26/common" || relative.startsWith("fw26/common/")) return false;
    if (/^catalog\/cat-s12-0[1-6]\.webp$/.test(relative)) return false;
    const stat = await lstat(source);
    if (stat.isSymbolicLink()) throw new Error("이미지 폴더의 심볼릭 링크를 확인하세요.");
    return stat.isDirectory() || /\.(png|jpe?g|webp|svg|ico|woff2?)$/i.test(source);
  },
});
for (const name of pages.filter((name) => name.endsWith(".html"))) {
  const html = await readFile(path.join(output, name), "utf8");
  for (const match of html.matchAll(/(?:src|href)="([^"#?]+)(?:[?#][^"]*)?"/g)) {
    const reference = match[1];
    if (/^(?:https?:|data:|mailto:|tel:)/.test(reference)) continue;
    await lstat(path.join(output, reference));
  }
}
console.log(`게시 파일 준비 완료: HTML ${pages.filter((name) => name.endsWith(".html")).length}개, 공통 스타일·상품 이미지·기능 포함`);
