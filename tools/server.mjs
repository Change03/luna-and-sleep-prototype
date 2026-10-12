import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

// tools 폴더의 한 단계 위를 미리보기 사이트의 루트로 사용합니다.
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

// 허용한 HTML, CSS, JavaScript, 이미지 파일만 읽어 브라우저에 전달합니다.
const server = http.createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(
      new URL(request.url, "http://localhost").pathname,
    );
    const relativePath = pathname === "/" ? "index.html" : pathname.slice(1);
    // 요청 가능한 경로를 목록으로 제한해 프로젝트 밖 파일 접근을 막습니다.
    const allowed =
      /^[a-z-]+\.html$/.test(relativePath) ||
      [
        "styles.css",
        "pages.css",
        "navigation.css",
        "catalog.css",
        "feedback.css",
        "series.css",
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
