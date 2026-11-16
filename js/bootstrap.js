(async () => {
  "use strict";
  const assetVersion = new URL(document.currentScript?.src || location.href).searchParams.get("v");
  const state = window.LUNA_COMMERCE = { online: false, user: null, settings: { paymentMode: "test", shippingFee: 0, freeShippingThreshold: 0 } };
  const load = (src) => new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = assetVersion ? `${src}?v=${encodeURIComponent(assetVersion)}` : src;
    script.onload = resolve;
    script.onerror = () => reject(new Error("화면 파일을 불러오지 못했습니다."));
    document.head.append(script);
  });
  function merge(base, change) {
    const output = { ...base };
    for (const [key, value] of Object.entries(change || {})) {
      if (["__proto__", "constructor", "prototype"].includes(key)) continue;
      output[key] = value && typeof value === "object" && !Array.isArray(value) ? merge(base?.[key] || {}, value) : value;
    }
    return output;
  }
  const loading = document.createElement("p");
  loading.className = "store-loading";
  loading.setAttribute("role", "status");
  loading.textContent = "상품 정보를 불러오고 있어요.";
  document.body.prepend(loading);
  try {
    for (const file of ["site-content", "products", "fw26-products"]) await load(`js/${file}.js`);
    try {
      const response = await fetch("/api/storefront", { credentials: "same-origin", signal: AbortSignal.timeout(12000), cache: "no-store" });
      if (!response.ok) throw new Error("상점 연결을 확인해주세요.");
      const data = await response.json();
      if (!Array.isArray(data.products) || !data.site) throw new Error("상품 정보를 확인해주세요.");
      window.LUNA_CATALOG = data.products;
      window.LUNA_SITE = merge(window.LUNA_SITE, data.site);
      state.settings = { ...state.settings, ...data.settings };
      state.online = true;
      if (data.site.productSections) window.LUNA_SECTIONS = data.site.productSections;
    } catch {
      state.online = false;
    }
    try {
      const response = await fetch("/api/session", { credentials: "same-origin", signal: AbortSignal.timeout(8000), cache: "no-store" });
      if (response.ok) state.user = (await response.json()).user;
    } catch { state.user = null; }
    const theme = state.settings.theme || {};
    for (const [key, variable] of Object.entries({ background: "--store-background", text: "--ink", accent: "--olive" })) {
      if (/^#[\da-f]{6}$/i.test(theme[key] || "")) document.documentElement.style.setProperty(variable, theme[key]);
    }
    if (window.LUNA_SITE.hero?.slides) window.LUNA_SITE.hero.slides = window.LUNA_SITE.hero.slides.filter((slide) => slide.enabled !== false);
    for (const file of ["layout", "promotions", "app", ...(document.body.dataset.page === "home" ? ["series"] : []), "pages", "payments", "commerce"]) await load(`js/${file}.js`);
    if (!state.online) {
      const note = document.createElement("div");
      note.className = "store-offline";
      note.setAttribute("role", "status");
      note.textContent = "상점에 연결하지 못해 보관된 상품을 보여드리고 있어요. 주문·회원 기능은 연결 후 이용해주세요. ";
      const retry = document.createElement("button");
      retry.type = "button";
      retry.textContent = "다시 연결";
      retry.addEventListener("click", () => location.reload());
      note.append(retry);
      document.querySelector("#main").prepend(note);
    }
  } catch {
    loading.textContent = "화면을 불러오지 못했어요. 새로고침 후 다시 이용해주세요.";
    return;
  }
  loading.remove();
})();
