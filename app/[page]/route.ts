const pages = new Set(["index", "products", "product", "brand", "cart", "checkout", "payment", "account", "login", "signup", "orders", "favorites", "recent", "search", "customer", "policy", "admin"]);

export async function GET(request: Request, { params }: { params: Promise<{ page: string }> }) {
  const { page } = await params;
  if (!pages.has(page)) return new Response("페이지를 찾을 수 없습니다.", { status: 404 });
  const url = new URL(request.url);
  url.pathname = `/${page}.html`;
  return Response.redirect(url, 302);
}
