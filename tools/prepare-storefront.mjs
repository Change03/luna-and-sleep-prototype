import { cp, mkdir, readdir, lstat, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.resolve(root, "public");
if (path.dirname(output) !== root || path.basename(output) !== "public") throw new Error("잘못된 게시 폴더입니다.");
const existing = await lstat(output).catch(() => null);
if (existing?.isSymbolicLink()) throw new Error("게시 폴더에 링크를 사용할 수 없습니다.");
if (existing) await rm(output, { recursive: true });
await mkdir(output);
for (const name of await readdir(root)) {
  if (/^[a-z-]+\.(html|css)$/.test(name)) await cp(path.join(root, name), path.join(output, name));
}
await cp(path.join(root, "js"), path.join(output, "js"), { recursive: true });
await cp(path.join(root, "assets"), path.join(output, "assets"), {
  recursive: true,
  filter: async (source) => {
    const relative = path.relative(path.join(root, "assets"), source).replaceAll(path.sep, "/");
    if (relative === "fw26/common" || relative.startsWith("fw26/common/")) return false;
    if (/^catalog\/cat-s12-0[1-6]\.webp$/.test(relative)) return false;
    const stat = await lstat(source);
    if (stat.isSymbolicLink()) throw new Error("이미지 폴더에 링크를 사용할 수 없습니다.");
    return stat.isDirectory() || /\.(png|jpe?g|webp|svg|ico|woff2?)$/i.test(source);
  },
});
console.log("기존 쇼핑몰 화면을 서버 게시 폴더에 준비했습니다.");
