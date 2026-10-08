import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.LUNA_PORT || 4178);
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".webp": "image/webp",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
};

const server = http.createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(
      new URL(request.url, "http://localhost").pathname,
    );
    const relativePath = pathname === "/" ? "index.html" : pathname.slice(1);
    const allowed =
      /^[a-z-]+\.html$/.test(relativePath) ||
      [
        "styles.css",
        "pages.css",
        "navigation.css",
        "catalog.css",
        "feedback.css",
      ].includes(relativePath) ||
      relativePath.startsWith("assets/") ||
      relativePath.startsWith("js/");
    const target = path.resolve(root, relativePath);
    const extension = path.extname(target).toLowerCase();
    if (
      !allowed ||
      !target.startsWith(root + path.sep) ||
      !types[extension] ||
      !["GET", "HEAD"].includes(request.method)
    ) {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("페이지를 찾을 수 없습니다.");
      return;
    }
    const body = await readFile(target);
    response.writeHead(200, {
      "Content-Type": types[extension],
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    response.end(request.method === "HEAD" ? undefined : body);
  } catch {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("파일을 찾을 수 없습니다.");
  }
});

server.on("error", (error) => {
  console.error(
    error.code === "EADDRINUSE"
      ? `${port}번 포트가 사용 중입니다. 이미 실행한 루나앤슬립 미리보기를 확인하세요.`
      : error.message,
  );
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () =>
  console.log(`루나앤슬립 미리보기: http://127.0.0.1:${port}`),
);
