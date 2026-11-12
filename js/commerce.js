(() => {
  "use strict";
  const state = window.LUNA_COMMERCE;
  const { page, byId, escapeHtml: esc, priceLabel } = window.Luna;
  const main = document.querySelector("#main");
  const params = new URLSearchParams(location.search);
  const money = (value) => `${Number(value || 0).toLocaleString("ko-KR")}원`;
  const date = (value) => {
    const parsed = new Date(typeof value === "number" && value < 1e12 ? value * 1000 : value);
    return Number.isNaN(parsed.getTime()) ? "" : parsed.toLocaleString("ko-KR");
  };
  const statusNames = { test_paid: "테스트 주문 완료", awaiting_payment: "결제 대기", paid: "결제 완료", payment_review: "결제 확인 중", payment_failed: "결제 미완료", cancellation_pending: "취소 확인 중", shipped: "배송 중", delivered: "배송 완료", cancelled: "취소 완료" };
  const guestKey = "luna-guest-cart-v1";
  const safeNext = (value) => /^(?:index|products|product|cart|checkout|payment|orders|account|customer|favorites|recent)\.html(?:\?[^#]*)?$/.test(value || "") ? value : "account.html";
  const isLive = () => state.settings.paymentMode === "live";
  const paymentLabel = (mode) => mode === "live" ? "카드·간편결제" : mode === "toss_test" ? "토스 테스트 결제 · 실제 청구 없음" : "테스트 주문 · 실제 청구 없음";
  const noticeFor = (mode) => mode === "live" ? "" : testNotice;
  const testNotice = '<p class="test-notice"><strong>테스트 주문 안내</strong><br>실제 결제·출금·상품 배송은 이루어지지 않습니다. 주문 흐름을 확인하는 용도로 이용해주세요.</p>';
  const heading = (title, description = "") => `<p class="eyebrow">LUNA AND SLEEP</p><h1>${esc(title)}</h1>${description ? `<p class="store-intro">${esc(description)}</p>` : ""}`;
  const field = (label, name, type = "text", extra = "") => type === "password" ? `<div class="store-field"><label for="store-${name}">${esc(label)}</label><div class="store-password"><input id="store-${name}" name="${name}" type="password" ${extra}><button type="button" data-password-toggle aria-controls="store-${name}" aria-pressed="false" aria-label="${esc(label)} 표시">보기</button></div></div>` : `<label class="store-field">${esc(label)}<input name="${name}" type="${type}" ${extra}></label>`;
  const message = (form, text, error = false) => {
    const target = form.querySelector(".auth-form-message") || form.querySelector(".store-message");
    if (!target) return;
    target.textContent = text;
    target.classList.toggle("error", error);
  };
  const setBusy = (element, busy) => {
    element.setAttribute("aria-busy", String(busy));
    element.querySelectorAll('button[type="submit"]').forEach((button) => { button.disabled = busy; });
  };
  async function api(path, options = {}) {
    if (!state.online) throw new Error("상점 연결이 끊겼어요. 새로고침 후 다시 이용해주세요.");
    let response;
    try {
      response = await fetch(`/api${path}`, {
        credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(45000), ...options,
        headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), "X-Luna-Request": "1", ...options.headers },
      });
    } catch { throw new Error("서버 응답을 확인하지 못했어요. 연결 상태를 확인하고 다시 시도해주세요."); }
    let data;
    try { data = await response.json(); } catch { throw new Error("서버 응답을 확인하지 못했어요. 잠시 후 다시 시도해주세요."); }
    if (!response.ok) {
      const error = new Error(data.error?.message || "요청을 처리하지 못했어요.");
      error.status = response.status;
      error.code = data.error?.code;
      if (response.status === 401 && state.user && !document.querySelector(".store-session-expired")) {
        state.user = null;
        const note = document.createElement("div");
        note.className = "store-offline store-session-expired";
        note.setAttribute("role", "alert");
        note.textContent = "로그인이 만료됐어요. 다시 로그인한 뒤 계속해주세요. ";
        const link = document.createElement("a");
        const current = location.pathname.split("/").pop().replace(/^(checkout|payment|orders|account|cart|customer|product)$/, "$1.html") + location.search;
        link.href = `login.html?next=${encodeURIComponent(safeNext(current))}`;
        link.className = "store-inline-link";
        link.textContent = "다시 로그인";
        note.append(link); main.prepend(note);
      }
      throw error;
    }
    return data;
  }
  const send = (path, data, method = "POST") => api(path, { method, body: JSON.stringify(data), ...(path === "/cart" && method === "PUT" ? { keepalive: true } : {}) });
  function cleanLines(lines) {
    return (Array.isArray(lines) ? lines : []).slice(0, 30).filter((line) => line && typeof line.productId === "string" && typeof line.variantId === "string" && Number.isInteger(line.quantity) && line.quantity >= 1 && line.quantity <= 99).map(({ productId, variantId, quantity }) => ({ productId, variantId, quantity }));
  }
  function guestCart() {
    try { return cleanLines(JSON.parse(localStorage.getItem(guestKey) || "[]")); } catch { return []; }
  }
  function saveGuest(lines) {
    try { localStorage.setItem(guestKey, JSON.stringify(cleanLines(lines))); } catch { throw new Error("이 브라우저에 장바구니를 저장할 수 없어요. 로그인 후 이용해주세요."); }
  }
  async function getCart() { return state.user ? cleanLines((await api("/cart")).items) : guestCart(); }
  async function saveCart(items) {
    if (state.user) await send("/cart", { items }, "PUT");
    else saveGuest(items);
    updateCartBadge(items);
  }
  function updateCartBadge(items) {
    const link = document.querySelector('.header-tools a[aria-label="장바구니"]');
    if (!link) return;
    link.querySelector(".cart-count")?.remove();
    const count = items.reduce((sum, line) => sum + line.quantity, 0);
    if (count) {
      const badge = document.createElement("span");
      badge.className = "cart-count";
      badge.textContent = String(count);
      badge.setAttribute("aria-label", `${count}개 상품`);
      link.append(badge);
    }
  }
  function resolveLine(line) {
    const product = byId.get(line.productId);
    const variant = product?.variants?.find((entry) => entry.id === line.variantId);
    const available = !!(product && variant && variant.active !== false && product.status !== "draft" && Number.isFinite(variant.price) && variant.price > 0 && variant.stock >= line.quantity);
    return { ...line, product, variant, available, price: variant?.price ?? null, image: variant?.image || product?.image };
  }
  function amounts(items) {
    const lines = items.map(resolveLine);
    const subtotal = lines.reduce((sum, line) => sum + (Number.isFinite(line.price) ? line.price * line.quantity : 0), 0);
    const threshold = Number(state.settings.freeShippingThreshold) || 0;
    const shippingFee = items.length && !(threshold > 0 && subtotal >= threshold) ? Number(state.settings.shippingFee) || 0 : 0;
    return { lines, subtotal, shippingFee, total: subtotal + shippingFee, valid: items.length > 0 && lines.every((line) => line.available) };
  }
  function totalsMarkup(totals) {
    return `<dl class="store-totals"><div><dt>상품 금액</dt><dd>${money(totals.subtotal)}</dd></div><div><dt>배송비</dt><dd>${money(totals.shippingFee)}</dd></div><div class="total"><dt>총 주문 금액</dt><dd>${money(totals.total)}</dd></div></dl>`;
  }
  function lineMarkup(line, index, editable = false) {
    const product = line.product;
    return `<div class="cart-line">${line.image ? `<a href="product.html?id=${encodeURIComponent(product.id)}"><img src="${esc(line.image)}" data-line-photo data-base-image="${esc(product?.image || "")}" alt="${esc(product.name)} · ${esc(line.variant?.name || "")}"></a>` : '<span aria-hidden="true"></span>'}<div><h3>${esc(product?.name || "판매 중지된 상품")}</h3><p>${esc(line.variant?.name || "판매 중지된 옵션")}</p>${!line.available ? '<p class="store-message error">가격·재고 또는 판매 상태를 확인해주세요.</p>' : ""}${editable ? `<div class="cart-quantity"><button type="button" data-cart-delta="-1" data-index="${index}" aria-label="${esc(product?.name || "상품")} 수량 줄이기" ${line.quantity <= 1 ? "disabled" : ""}>−</button><output>${line.quantity}</output><button type="button" data-cart-delta="1" data-index="${index}" aria-label="${esc(product?.name || "상품")} 수량 늘리기" ${line.quantity >= Math.min(line.variant?.stock || 99, 99) ? "disabled" : ""}>+</button></div><button type="button" class="cart-line-remove" data-cart-remove="${index}">삭제</button>` : `<p>수량 ${line.quantity}개</p>`}</div><div class="cart-price"><strong>${line.price === null ? "판매가 미정" : money(line.price * line.quantity)}</strong></div></div>`;
  }
  function empty(title, description, href = "products.html", label = "상품 둘러보기") {
    return `<div class="store-panel"><h2>${esc(title)}</h2><p>${esc(description)}</p><div class="store-actions"><a href="${esc(href)}">${esc(label)}</a></div></div>`;
  }
  function requireLogin(title) {
    if (state.user?.mustChangePassword) { location.replace("admin.html"); return false; }
    if (state.user) return true;
    const next = safeNext(location.pathname.split("/").pop()?.replace(/^(checkout|payment|orders|account|customer)$/, "$1.html") + location.search);
    main.innerHTML = `<div class="store-shell narrow">${heading(title)}${empty("로그인이 필요해요", "회원으로 로그인하면 다른 기기에서도 주문과 장바구니를 확인할 수 있어요.", `login.html?next=${encodeURIComponent(next)}`, "로그인")}</div>`;
    return false;
  }
  function updateMemberMenu() {
    const nav = document.querySelector(".utility-nav");
    if (!nav || !state.user) return;
    nav.innerHTML = `<a href="account.html">${esc(state.user.name)} 님</a><button type="button" data-logout>로그아웃</button><a href="orders.html">주문조회</a><a href="recent.html">최근 본 상품</a><a href="customer.html">고객센터</a>${state.user.role === "admin" ? '<a href="admin.html">관리자</a>' : ""}`;
    nav.querySelector("[data-logout]").addEventListener("click", async (event) => {
      event.target.disabled = true;
      try { await send("/auth/logout", {}); location.assign("index.html"); }
      catch (error) { event.target.disabled = false; window.Luna.showToast(error.message); event.target.textContent = "로그아웃 재시도"; }
    });
  }
  async function renderAuth(signup) {
    const title = signup ? "회원가입" : "로그인";
    let next = safeNext(params.get("next"));
    const continueAfterLogin = (user) => location.assign(user?.mustChangePassword ? "admin.html" : guestCart().length ? `cart.html?merge=1&next=${encodeURIComponent(next)}` : next);
    if (state.user) {
      if (params.get("social") === "success") { continueAfterLogin(state.user); return; }
      main.innerHTML = `<div class="store-shell narrow">${heading(title)}${empty(`${state.user.name} 님, 이미 로그인되어 있어요`, "마이페이지에서 내 정보와 주문을 확인하세요.", next, "계속하기")}</div>`;
      return;
    }
    main.innerHTML = `<div class="store-shell narrow">${heading(title)}<p role="status">로그인 방법을 확인하고 있어요.</p></div>`;
    let options = { emailVerification: { ready: false, message: "이메일 인증 서비스를 준비 중입니다." }, providers: [] }, optionError = "", pending = null;
    try { options = await api("/auth/options"); } catch (error) { optionError = error.message; }
    if (signup && params.get("social") === "1") {
      pending = (await api("/auth/social/pending")).pending;
      if (!pending) { main.innerHTML = `<div class="store-shell narrow">${heading("가입 확인 시간이 지났어요")}${empty("간편 로그인을 다시 시작해주세요", "계정 확인부터 안전하게 이어갈게요.", "login.html", "로그인으로 돌아가기")}</div>`; return; }
      next = safeNext(pending.next || next);
    }
    const providerNames = { kakao: "카카오", google: "Google", naver: "네이버" };
    const needsVerification = signup && (!pending || pending.needsEmailVerification);
    const agreements = '<label class="store-check"><input type="checkbox" name="acceptTerms" required><span>[필수] <a href="policy.html?type=terms" target="_blank" rel="noopener">이용약관</a>을 확인하고 동의합니다.</span></label><label class="store-check"><input type="checkbox" name="acceptPrivacy" required><span>[필수] <a href="policy.html?type=privacy" target="_blank" rel="noopener">개인정보 처리 안내</a>를 확인하고 동의합니다.</span></label>';
    const socialButtons = ["kakao", "google", "naver"].map((id) => {
      const ready = state.online && options.providers?.some((entry) => entry.id === id && entry.ready);
      return `<button type="button" class="social-login ${id}" data-social-login="${id}" ${ready ? "" : "disabled"}><span>${id === "google" ? "Google로 계속하기" : `${providerNames[id]} 로그인`}</span>${ready ? "" : '<small>준비 중</small>'}</button>`;
    }).join("");
    main.innerHTML = `<div class="store-shell narrow auth-shell">${heading(pending ? "간편 가입 마무리" : title, pending ? `${providerNames[pending.provider] || "간편 로그인"} 계정을 확인했어요. 가입 정보를 확인해주세요.` : signup ? "일상에 편안함을 더하는 첫 만남." : "루나앤슬립에 오신 것을 환영해요.")}<div class="store-panel auth-panel">${!pending ? `<section class="social-auth" aria-label="간편 로그인"><div class="social-login-list">${socialButtons}</div><p class="auth-hint">이미 가입한 이메일은 기존 로그인 방법을 이용해주세요.<br>간편 로그인 계정과 자동으로 연결되지 않아요.</p><p id="social-message" class="store-message" role="status"></p></section><div class="auth-divider"><span>이메일로 ${signup ? "가입" : "로그인"}</span></div>` : ""}<form class="store-form" id="auth-form">${signup ? field("이름", "name", "text", `required maxlength="60" autocomplete="name" value="${esc(pending?.name || "")}"`) : ""}<div class="store-field"><label for="auth-email">이메일</label><div class="auth-input-action"><input id="auth-email" name="email" type="email" required maxlength="254" autocomplete="username" value="${esc(pending?.email || "")}" ${pending ? "readonly" : ""}>${needsVerification ? '<button type="button" id="check-email" class="auth-outline">중복 확인</button>' : ""}</div>${needsVerification ? '<p id="email-message" class="store-message" role="status">이메일 중복 확인 후 인증번호를 받아주세요.</p>' : pending ? '<small>간편 로그인에서 확인한 이메일이에요.</small>' : ""}</div>${needsVerification ? `<section class="auth-verification" aria-label="이메일 인증"><button type="button" id="send-code" class="auth-outline" disabled>인증번호 받기</button><div id="verification-fields" hidden><label class="store-field" for="auth-code">인증번호</label><div class="auth-input-action"><input id="auth-code" name="verificationCode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" placeholder="숫자 6자리" aria-describedby="code-expiry"><button type="button" id="verify-code" class="auth-outline" disabled>인증 확인</button></div><p id="code-expiry" class="auth-hint"></p></div><p id="verification-message" class="store-message" role="status">${esc(options.emailVerification?.ready ? pending ? "안전한 가입을 위해 이메일 소유자를 한 번 더 확인해요." : "인증을 완료해야 회원가입할 수 있어요." : options.emailVerification?.message || "이메일 인증 서비스를 준비 중입니다.")}</p></section>` : ""}${!pending ? `${field("비밀번호", "password", "password", `required minlength="${signup ? 10 : 1}" maxlength="128" autocomplete="${signup ? "new-password" : "current-password"}"`)}${signup ? `${field("비밀번호 확인", "confirmPassword", "password", 'required minlength="10" maxlength="128" autocomplete="new-password"')}<p class="auth-hint">비밀번호는 10자 이상으로 입력해주세요.</p>` : ""}` : ""}${signup ? agreements : ""}<p class="store-message auth-form-message" role="status"></p><button class="solid-button" type="submit" ${!state.online || needsVerification ? "disabled" : ""}>${pending ? "동의하고 가입 완료" : title}</button></form><div class="store-actions">${pending ? '<button type="button" id="cancel-social-signup">가입 취소하고 로그인</button>' : `<a href="${signup ? "login" : "signup"}.html?next=${encodeURIComponent(next)}">${signup ? "이미 회원이신가요? 로그인" : "처음이신가요? 회원가입"}</a>`}</div></div></div>`;
    const form = document.querySelector("#auth-form");
    let formBusy = false;
    const verification = { email: "", checked: false, challengeId: "", expiresAt: 0, resendAt: 0, token: "", tokenExpiresAt: 0, revision: 0, busy: null };
    const emailInput = form.elements.email;
    const codeInput = form.elements.verificationCode;
    const normalizedEmail = () => emailInput.value.trim().toLowerCase();
    const note = (id, text, error = false) => { const target = document.getElementById(id); if (target) { target.textContent = text; target.classList.toggle("error", error); } };
    const validProof = () => !needsVerification || verification.email === normalizedEmail() && verification.token && verification.tokenExpiresAt > Date.now();
    const refresh = () => {
      const now = Date.now();
      form.querySelector('[type="submit"]').disabled = formBusy || !state.online || !validProof();
      if (!needsVerification) return;
      const working = !!verification.busy || formBusy, proved = !!validProof();
      document.querySelector("#check-email").disabled = working || !state.online || proved;
      const sendButton = document.querySelector("#send-code"), wait = Math.max(0, Math.ceil((verification.resendAt - now) / 1000));
      sendButton.disabled = working || !state.online || !options.emailVerification?.ready || !verification.checked || proved || wait > 0;
      sendButton.textContent = proved ? "이메일 인증 완료" : wait ? `${wait}초 후 재발송` : verification.challengeId ? "인증번호 다시 받기" : "인증번호 받기";
      document.querySelector("#verify-code").disabled = working || proved || !verification.challengeId || verification.expiresAt <= now || !/^\d{6}$/.test(codeInput.value);
      codeInput.disabled = working || proved;
      if (verification.challengeId && !proved) {
        const remaining = Math.max(0, Math.ceil((verification.expiresAt - now) / 1000));
        document.querySelector("#code-expiry").textContent = remaining ? `유효 시간 ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}` : "인증번호가 만료됐어요. 다시 받아주세요.";
      } else document.querySelector("#code-expiry").textContent = "";
      if (verification.token && verification.tokenExpiresAt <= now) { verification.token = ""; note("verification-message", "인증 확인 시간이 지났어요. 인증번호를 다시 받아주세요.", true); }
    };
    if (needsVerification) {
      emailInput.addEventListener("input", () => {
        verification.revision++; Object.assign(verification, { email: "", checked: false, challengeId: "", expiresAt: 0, resendAt: 0, token: "", tokenExpiresAt: 0, busy: null });
        codeInput.value = ""; document.querySelector("#verification-fields").hidden = true;
        note("email-message", "변경한 이메일의 중복 확인을 다시 해주세요."); note("verification-message", options.emailVerification?.ready ? "인증을 완료해야 회원가입할 수 있어요." : options.emailVerification?.message || "이메일 인증 서비스를 준비 중입니다."); refresh();
      });
      const runVerification = async (action) => {
        if (verification.busy || formBusy || !emailInput.reportValidity()) return;
        const request = { revision: verification.revision, email: normalizedEmail() };
        verification.busy = request; refresh();
        try { await action(request, () => verification.revision === request.revision && normalizedEmail() === request.email); }
        catch (error) { if (verification.revision === request.revision && normalizedEmail() === request.email) note("verification-message", error.message, true); }
        finally { if (verification.busy === request) verification.busy = null; refresh(); }
      };
      document.querySelector("#check-email").addEventListener("click", () => runVerification(async (request, current) => {
        note("email-message", "이메일을 확인하고 있어요."); const result = await send("/auth/email/check", { email: request.email }); if (!current()) return;
        verification.email = request.email; verification.checked = result.available === true;
        note("email-message", result.message || (result.available ? "사용할 수 있는 이메일이에요." : "이미 가입한 이메일이에요. 기존 로그인 방법을 이용해주세요."), !result.available);
      }));
      document.querySelector("#send-code").addEventListener("click", () => runVerification(async (request, current) => {
        if (!verification.checked || verification.email !== request.email || Date.now() < verification.resendAt) return;
        note("verification-message", "인증번호를 보내고 있어요."); const result = await send("/auth/email/send", { email: request.email }); if (!current()) return;
        verification.challengeId = result.challengeId; verification.expiresAt = result.expiresAt; verification.resendAt = Date.now() + Number(result.resendAfter || 60) * 1000; verification.token = "";
        codeInput.value = ""; document.querySelector("#verification-fields").hidden = false;
        note("verification-message", "인증번호를 보냈어요. 메일함과 스팸함을 확인해주세요.");
      }));
      document.querySelector("#verify-code").addEventListener("click", () => runVerification(async (request, current) => {
        if (!verification.challengeId || !/^\d{6}$/.test(codeInput.value)) return;
        const result = await send("/auth/email/verify", { email: request.email, challengeId: verification.challengeId, code: codeInput.value }); if (!current()) return;
        verification.token = result.verificationToken; verification.tokenExpiresAt = result.expiresAt;
        codeInput.value = ""; note("verification-message", "이메일 인증을 완료했어요. 가입 정보를 입력하고 회원가입을 눌러주세요.");
      }));
      codeInput.addEventListener("input", () => { codeInput.value = codeInput.value.replace(/\D/g, "").slice(0, 6); refresh(); });
      const timer = setInterval(() => { if (!form.isConnected) clearInterval(timer); else refresh(); }, 1000);
      window.addEventListener("pagehide", () => clearInterval(timer), { once: true });
    }
    const authErrors = { ACCOUNT_EXISTS: "이미 가입한 이메일이에요. 기존 이메일·비밀번호 또는 처음 가입한 간편 로그인으로 이용해주세요. 계정은 자동으로 연결되지 않아요.", SOCIAL_UNAVAILABLE: "이 간편 로그인은 준비 중이에요. 이메일 로그인을 이용해주세요.", SOCIAL_CANCELLED: "간편 로그인을 취소했어요. 원할 때 다시 시작해주세요.", SOCIAL_EXPIRED: "로그인 확인 시간이 지났어요. 간편 로그인을 다시 시작해주세요.", SOCIAL_EMAIL_REQUIRED: "이메일 정보가 필요해요. 간편 로그인에서 이메일 제공에 동의하거나 이메일로 가입해주세요.", ALREADY_SIGNED_IN: "이미 로그인한 계정이 있어요. 로그아웃 후 다시 시도해주세요.", SOCIAL_FAILED: "간편 로그인을 완료하지 못했어요. 잠시 후 다시 시도해주세요." };
    if (params.has("authError")) note("social-message", authErrors[params.get("authError")] || authErrors.SOCIAL_FAILED, true);
    else if (optionError) note("social-message", "간편 로그인 설정을 불러오지 못했어요. 이메일 로그인은 이용할 수 있어요.", true);
    main.querySelectorAll("[data-social-login]").forEach((button) => button.addEventListener("click", async () => {
      if (formBusy) return;
      const buttons = [...main.querySelectorAll("[data-social-login]")], enabled = buttons.filter((node) => !node.disabled);
      formBusy = true; buttons.forEach((node) => { node.disabled = true; }); refresh(); note("social-message", "로그인 페이지로 이동하고 있어요.");
      try {
        const result = await send(`/auth/social/${button.dataset.socialLogin}/start`, { next });
        const url = new URL(result.url);
        if (url.protocol !== "https:" || !["accounts.google.com", "kauth.kakao.com", "nid.naver.com"].includes(url.hostname)) throw new Error("로그인 페이지 주소를 확인하지 못했어요.");
        location.assign(url.href);
      } catch (error) { note("social-message", error.message, true); formBusy = false; enabled.forEach((node) => { node.disabled = false; }); refresh(); }
    }));
    document.querySelector("#cancel-social-signup")?.addEventListener("click", async (event) => {
      if (formBusy) return;
      const button = event.currentTarget; button.disabled = true; formBusy = true; refresh();
      try { await send("/auth/social/cancel", {}); location.assign(`login.html?next=${encodeURIComponent(next)}`); }
      catch (error) { message(form, error.message, true); formBusy = false; button.disabled = false; refresh(); }
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (formBusy) return;
      const data = Object.fromEntries(new FormData(form));
      if (signup && !pending && data.password !== data.confirmPassword) { message(form, "비밀번호가 서로 다릅니다.", true); return; }
      if (!validProof()) { message(form, "이메일 인증을 먼저 완료해주세요.", true); refresh(); return; }
      formBusy = true; refresh(); message(form, "확인하고 있어요.");
      try {
        const authenticated = await send(pending ? "/auth/social/complete" : `/auth/${signup ? "register" : "login"}`, { name: data.name, ...(!pending ? { email: data.email.trim(), password: data.password } : {}), ...(signup ? { acceptTerms: data.acceptTerms === "on", acceptPrivacy: data.acceptPrivacy === "on", ...(needsVerification ? { emailVerificationToken: verification.token } : {}) } : {}) });
        continueAfterLogin(authenticated.user);
      } catch (error) { message(form, error.message, true); formBusy = false; refresh(); }
    });
    refresh();
  }
  async function bindProduct() {
    const product = byId.get(params.get("id"));
    const purchase = document.querySelector(".purchase-actions");
    if (!product || !purchase) return;
    const variants = (product.variants || []).filter((variant) => variant.active !== false);
    const options = document.createElement("div");
    options.className = "commerce-options";
    const enabled = state.online && product.status !== "draft" && variants.some((variant) => Number.isFinite(variant.price) && variant.price > 0 && variant.stock > 0);
    options.innerHTML = `<label>상품 옵션<select id="purchase-variant" aria-label="상품 옵션" ${!variants.length ? "disabled" : ""}><option value="">옵션을 선택해주세요</option>${variants.map((variant) => `<option value="${esc(variant.id)}" ${!Number.isFinite(variant.price) || variant.price <= 0 || variant.stock <= 0 ? "disabled" : ""}>${esc(variant.name)} · ${variant.price === null ? "가격 준비 중" : money(variant.price)}${variant.stock <= 0 ? " · 품절" : ""}</option>`).join("")}</select></label><label class="quantity-field">수량<input id="purchase-quantity" type="number" min="1" max="99" value="1" inputmode="numeric" ${!enabled ? "disabled" : ""}></label><p class="variant-image-note" id="variant-image-note" role="status" hidden></p><p class="stock-note" id="purchase-stock">${!state.online ? "상점 연결 후 주문할 수 있어요." : enabled ? "선택한 옵션의 금액과 재고를 확인하세요." : "판매 가격과 재고를 준비하고 있어요."}</p><div class="commerce-buy-row"><button id="add-to-cart" type="button" disabled>장바구니</button><button id="buy-now" type="button" disabled>${isLive() ? "구매하기" : "테스트 주문"}</button></div><p class="store-message" role="status"></p>`;
    purchase.querySelector(".purchase-pending")?.remove();
    purchase.before(options);
    const note = document.querySelector(".availability-note");
    if (note) note.textContent = isLive() ? "선택한 옵션과 배송비는 주문서에서 최종 확인할 수 있습니다." : "현재 테스트 주문으로 이용할 수 있으며 실제 결제와 배송은 이루어지지 않습니다.";
    const select = options.querySelector("select");
    const quantity = options.querySelector("input");
    const buttons = [...options.querySelectorAll("button")];
    let saving = false;
    let pendingNavigation = null;
    document.addEventListener("click", (event) => {
      if (!saving || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const link = event.target.closest("a[href]");
      if (!link || link.target || link.hasAttribute("download")) return;
      const destination = new URL(link.href);
      if (destination.origin !== location.origin || destination.pathname === location.pathname && destination.search === location.search) return;
      event.preventDefault();
      pendingNavigation = destination.href;
      message(options, "장바구니에 저장한 다음 이동할게요.");
    }, true);
    function refresh() {
      const variant = variants.find((entry) => entry.id === select.value);
      quantity.max = String(Math.min(99, variant?.stock || 99));
      const valid = enabled && variant && Number.isInteger(Number(quantity.value)) && Number(quantity.value) >= 1 && Number(quantity.value) <= Math.min(99, variant.stock);
      buttons.forEach((button) => { button.disabled = !valid; });
      if (variant) {
        options.querySelector("#purchase-stock").textContent = `재고 ${variant.stock}개 · 선택 금액 ${money(variant.price * (Number(quantity.value) || 1))}`;
        document.querySelector(".detail-price strong").textContent = money(variant.price);
      } else {
        options.querySelector("#purchase-stock").textContent = "선택한 옵션의 금액과 재고를 확인하세요.";
        document.querySelector(".detail-price strong").textContent = priceLabel(product);
      }
    }
    let imageRequest = 0;
    async function showVariantImage() {
      const request = ++imageRequest, variant = variants.find((entry) => entry.id === select.value), gallery = window.LunaProductGallery;
      const imageNote = options.querySelector("#variant-image-note"); imageNote.hidden = true; imageNote.textContent = "";
      if (!gallery) return;
      const result = await gallery.setImage(variant?.image || product.image, variant?.image ? `${product.name} · ${variant.name}` : product.name);
      if (request !== imageRequest || result) return;
      const restored = await gallery.reset(); if (request !== imageRequest) return;
      imageNote.hidden = false; imageNote.textContent = restored ? "옵션 사진을 불러오지 못해 상품 대표사진을 보여드려요." : "상품 사진을 불러오지 못했어요. 잠시 후 다시 선택해주세요.";
    }
    select.addEventListener("change", () => { refresh(); showVariantImage(); }); quantity.addEventListener("input", refresh);
    if (variants.length === 1 && enabled) { select.value = variants[0].id; refresh(); showVariantImage(); }
    async function add(buy) {
      if (saving) return;
      saving = true;
      buttons.forEach((button) => { button.disabled = true; }); message(options, "상품을 확인하고 있어요.");
      try {
        const line = { productId: product.id, variantId: select.value, quantity: Number(quantity.value) };
        if (!resolveLine(line).available || !Number.isInteger(line.quantity) || line.quantity < 1) throw new Error("옵션과 수량을 확인해주세요.");
        if (buy) {
          sessionStorage.setItem("luna-buy-now", JSON.stringify([line]));
          location.assign(state.user ? "checkout.html?buy=1" : "login.html?next=checkout.html%3Fbuy%3D1");
          return;
        }
        const cart = await getCart();
        const existing = cart.find((item) => item.variantId === line.variantId && item.productId === line.productId);
        if (existing) {
          if (existing.quantity + line.quantity > Math.min(99, resolveLine(line).variant.stock)) throw new Error("장바구니에 담긴 수량을 포함하면 재고를 초과합니다.");
          existing.quantity += line.quantity;
        } else { if (cart.length >= 30) throw new Error("장바구니는 최대 30개 옵션까지 담을 수 있어요."); cart.push(line); }
        await saveCart(cart);
        message(options, "장바구니에 담았어요.");
        if (pendingNavigation) { location.assign(pendingNavigation); return; }
        if (!options.querySelector(".store-inline-link")) {
          const link = document.createElement("a"); link.href = "cart.html"; link.className = "store-inline-link"; link.textContent = "장바구니 보기"; options.append(link);
        }
      } catch (error) { pendingNavigation = null; message(options, error.message, true); }
      finally { saving = false; refresh(); }
    }
    options.querySelector("#add-to-cart").addEventListener("click", () => add(false));
    options.querySelector("#buy-now").addEventListener("click", () => add(true));
  }
  async function renderCart() {
    const items = await getCart();
    updateCartBadge(items);
    const guest = state.user ? guestCart() : [];
    const totals = amounts(items);
    main.innerHTML = `<div class="store-shell">${heading("장바구니", state.user ? "회원님의 장바구니를 안전하게 보관하고 있어요." : "로그인 전 장바구니는 현재 브라우저에 저장됩니다.")}${guest.length ? `<div class="store-panel" id="merge-cart"><h2>이 브라우저에 담아둔 상품 ${guest.length}개</h2><p>회원 장바구니에 합칠까요? 옵션이 같으면 수량을 더합니다.</p><div class="store-actions"><button type="button" id="merge-guest">회원 장바구니에 합치기</button><button type="button" id="discard-guest">브라우저 장바구니 비우기</button></div><p class="store-message" role="status"></p></div>` : ""}${items.length ? `<div class="store-columns"><div class="store-panel" id="cart-lines">${totals.lines.map((line, index) => lineMarkup(line, index, true)).join("")}<p class="store-message" role="status"></p></div><aside class="store-panel store-summary"><h2>주문 예상 금액</h2>${totalsMarkup(totals)}<p class="store-note">최종 가격과 재고는 주문 접수 시 서버에서 다시 확인합니다.</p>${!totals.valid ? '<p class="store-message error">판매가·재고를 확인할 수 없는 상품을 삭제하거나 수량을 줄여주세요.</p>' : ""}<a class="solid-button" ${totals.valid && state.online ? `href="${state.user ? "checkout.html" : "login.html?next=checkout.html"}"` : 'aria-disabled="true" tabindex="-1"'}>${state.user ? "테스트 주문하기" : "로그인하고 주문하기"}</a></aside></div>` : empty("장바구니가 비어 있어요", "마음에 드는 상품의 옵션을 선택하고 담아보세요.")}</div>`;
    if (guest.length) {
      document.querySelector("#merge-guest").addEventListener("click", async (event) => {
        event.target.disabled = true;
        try {
          const combined = [...items.map((line) => ({ ...line }))];
          for (const line of guest) {
            const existing = combined.find((entry) => entry.productId === line.productId && entry.variantId === line.variantId);
            if (existing) existing.quantity = Math.min(99, existing.quantity + line.quantity); else combined.push(line);
          }
          if (combined.length > 30) throw new Error("합친 상품이 30개 옵션을 초과합니다. 브라우저 장바구니를 비우거나 회원 장바구니를 먼저 정리해주세요.");
          await saveCart(combined); saveGuest([]); await renderCart();
        } catch (error) { message(document.querySelector("#merge-cart"), error.message, true); event.target.disabled = false; }
      });
      document.querySelector("#discard-guest").addEventListener("click", () => { saveGuest([]); renderCart().catch(renderError); });
    }
    const list = document.querySelector("#cart-lines");
    list?.addEventListener("click", async (event) => {
      const button = event.target.closest("button");
      if (!button || button.disabled) return;
      const updated = items.map((line) => ({ ...line }));
      if (button.hasAttribute("data-cart-remove")) updated.splice(Number(button.dataset.cartRemove), 1);
      else if (button.hasAttribute("data-cart-delta")) updated[Number(button.dataset.index)].quantity += Number(button.dataset.cartDelta);
      else return;
      list.querySelectorAll("button").forEach((entry) => { entry.disabled = true; });
      try { await saveCart(updated); await renderCart(); }
      catch (error) { message(list, error.message, true); list.querySelectorAll("button").forEach((entry) => { entry.disabled = false; }); }
    });
  }
  async function renderCheckout() {
    if (!requireLogin("주문서 작성")) return;
    const config = await api("/payments/config");
    if (!config.ready) { main.innerHTML = `<div class="store-shell narrow">${heading("결제 준비 중")}${empty("아직 결제를 시작할 수 없어요", config.message || "결제 서비스 설정을 확인하고 있습니다.", "cart.html", "장바구니로 돌아가기")}</div>`; return; }
    let items;
    try { items = params.get("buy") === "1" ? cleanLines(JSON.parse(sessionStorage.getItem("luna-buy-now") || "[]")) : await getCart(); } catch { items = []; }
    const totals = amounts(items);
    if (!totals.valid) {
      main.innerHTML = `<div class="store-shell">${heading("주문서 작성")}${empty("주문 가능한 상품을 확인해주세요", "장바구니가 비어 있거나 상품의 가격·재고가 변경되었어요.", "cart.html", "장바구니 확인")}</div>`;
      return;
    }
    main.innerHTML = `<div class="store-shell">${heading("주문서 작성", "상품과 배송 정보를 확인해주세요.")}${noticeFor(config.mode)}<form id="checkout-form" class="store-columns"><div><section class="store-panel"><h2>주문 상품</h2>${totals.lines.map((line, index) => lineMarkup(line, index)).join("")}</section><section class="store-panel store-form"><h2>배송 정보</h2><p class="store-note">${config.mode === "live" ? "상품을 받을 주소와 연락처를 정확히 입력해주세요." : "테스트 주문에는 테스트용 주소와 연락처를 입력해주세요."}</p>${field("받는 분", "name", "text", `required maxlength="60" autocomplete="shipping name" value="${esc(state.user.name)}"`)}${field("연락처", "phone", "tel", 'required minlength="8" maxlength="20" autocomplete="shipping tel" placeholder="010-0000-0000"')}${field("우편번호", "postcode", "text", 'required pattern="[0-9]{5}" maxlength="5" inputmode="numeric" autocomplete="shipping postal-code" placeholder="우편번호 5자리"')}${field("주소", "address", "text", 'required minlength="3" maxlength="200" autocomplete="shipping address-line1"')}${field("상세주소", "addressDetail", "text", 'maxlength="100" autocomplete="shipping address-line2"')}${field("배송 요청사항 (선택)", "memo", "text", 'maxlength="200" placeholder="공동현관 비밀번호 등 민감한 정보는 입력하지 마세요."')}</section></div><aside class="store-panel store-summary"><h2>주문 금액</h2>${totalsMarkup(totals)}<p class="store-note">결제 수단: ${esc(paymentLabel(config.mode))}<br>${config.mode === "test" ? "카드 정보나 계좌 정보는 입력하지 않습니다." : "카드 정보는 토스페이먼츠 결제창에서 입력합니다."}</p><label class="store-check"><input name="acceptPayment" type="checkbox" required><span>${config.mode === "live" ? "상품·옵션·금액·배송지와 구매 조건을 확인했으며 결제에 동의합니다." : "실제 결제와 배송이 없는 테스트 주문임을 확인했습니다."} <a href="policy.html?type=terms" target="_blank" rel="noopener">이용약관</a></span></label><p class="store-message" role="status"></p><button type="submit" class="solid-button">${money(totals.total)} ${config.mode === "live" ? "결제하기" : "테스트 주문"}</button></aside></form></div>`;
    const form = document.querySelector("#checkout-form");
    form.addEventListener("submit", async (event) => {
      event.preventDefault(); setBusy(form, true); message(form, "주문을 확인하고 있어요. 창을 닫지 마세요.");
      try {
        const fields = Object.fromEntries(new FormData(form));
        const shipping = Object.fromEntries(["name", "phone", "postcode", "address", "addressDetail", "memo"].map((key) => [key, String(fields[key] || "").trim()]));
        const signature = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify({ items, shipping, total: totals.total, mode: config.mode }))))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
        let attempt;
        try { attempt = JSON.parse(sessionStorage.getItem("luna-checkout-attempt") || "null"); } catch { attempt = null; }
        if (attempt?.signature !== signature) attempt = { signature, key: crypto.randomUUID() };
        sessionStorage.setItem("luna-checkout-attempt", JSON.stringify(attempt));
        const input = { items, shipping, expectedTotal: totals.total, idempotencyKey: attempt.key };
        const order = config.mode === "test" ? (await send("/orders", { ...input, acceptTest: true })).order : await window.LunaPayments.request(api, input);
        if (!order) return;
        sessionStorage.removeItem("luna-checkout-attempt"); sessionStorage.removeItem("luna-buy-now");
        location.assign(`orders.html?id=${encodeURIComponent(order.id)}&complete=1`);
      } catch (error) {
        message(form, `${error.message || "결제창을 닫았거나 연결이 끊겼어요."} 주문 내역을 먼저 확인한 뒤 다시 시도해주세요.`, true);
        if (error.status === 409 && !form.querySelector(".checkout-refresh")) {
          const refresh = document.createElement("a");
          refresh.href = location.pathname + location.search;
          refresh.className = "store-inline-link checkout-refresh";
          refresh.textContent = "금액·재고를 다시 불러오기";
          form.querySelector(".store-summary").append(refresh);
        }
        setBusy(form, false);
      }
    });
  }
  function orderItemsMarkup(items) {
    return (items || []).map((line) => `<div class="cart-line">${line.image ? `<img src="${esc(line.image)}" data-line-photo data-base-image="${esc(byId.get(line.productId)?.image || "")}" alt="${esc(line.name)} · ${esc(line.variantName || "")}">` : '<span></span>'}<div><h3>${esc(line.name)}</h3><p>${esc(line.variantName)} · ${Number(line.quantity)}개</p></div><strong>${money(line.unitPrice * line.quantity)}</strong></div>`).join("");
  }
  async function renderOrders() {
    if (!requireLogin("주문조회")) return;
    const id = params.get("id");
    if (!id) {
      const { orders } = await api("/orders");
      main.innerHTML = `<div class="store-shell">${heading("주문조회", "주문 상품과 배송 상태를 확인하세요.")}${noticeFor(state.settings.paymentMode)}${orders.length ? orders.map((order) => `<article class="order-card"><div class="order-card-header"><div><p>${esc(date(order.createdAt))}</p><a href="orders.html?id=${encodeURIComponent(order.id)}">주문번호 ${esc(order.number)}</a></div><span class="order-status ${order.status === "cancelled" ? "cancelled" : ""}">${esc(statusNames[order.status] || order.status)}</span></div>${orderItemsMarkup(order.items)}<div class="store-actions"><strong>합계 ${money(order.total)}</strong><a href="orders.html?id=${encodeURIComponent(order.id)}">주문 상세</a></div></article>`).join("") : empty("아직 주문 내역이 없어요", "주문이 접수되면 이곳에 표시됩니다.")}</div>`;
      return;
    }
    const { order } = await api(`/orders/${encodeURIComponent(id)}`);
    const settled = ["paid", "test_paid", "shipped", "delivered"].includes(order.status) && order.payment?.status !== "review";
    const pendingPayment = window.LunaPayments.pending();
    if (pendingPayment?.id === order.id && (["cancelled", "payment_failed"].includes(order.status) || settled)) window.LunaPayments.clear();
    main.innerHTML = `<div class="store-shell">${params.get("complete") === "1" && settled ? `<div class="order-success"><span class="order-check" aria-hidden="true">✓</span><h1>${order.paymentMode === "live" ? "결제가 완료됐어요" : "테스트 주문이 완료됐어요"}</h1><p>${order.paymentMode === "live" ? "주문과 배송 상태를 이곳에서 확인하세요." : "실제 결제와 배송은 진행되지 않습니다."}</p></div>` : heading("주문 상세")}${noticeFor(order.paymentMode)}${order.payment?.status === "review" ? '<p class="test-notice" role="alert">결제 또는 환불 내역을 확인 중입니다. 배송 상태와 별도로 고객센터에서 결제 내역을 확인해주세요. 중복 결제를 하지 마세요.</p>' : ""}<div class="store-columns"><div><section class="store-panel"><div class="order-card-header"><div><p>${esc(date(order.createdAt))}</p><strong>주문번호 ${esc(order.number)}</strong></div><span class="order-status ${order.status === "cancelled" ? "cancelled" : ""}">${esc(statusNames[order.status] || order.status)}</span></div>${orderItemsMarkup(order.items)}</section><section class="store-panel"><h2>배송 정보</h2><address class="order-address">${esc(order.shipping.name)} · ${esc(order.shipping.phone)}<br>(${esc(order.shipping.postcode)}) ${esc(order.shipping.address)}<br>${esc(order.shipping.addressDetail)}${order.shipping.memo ? `<br>요청사항: ${esc(order.shipping.memo)}` : ""}</address>${order.tracking?.number ? `<p>택배사: ${esc(order.tracking.carrier)}<br>송장번호: <strong>${esc(order.tracking.number)}</strong></p>` : '<p class="store-intro">등록된 운송장이 없습니다.</p>'}</section></div><aside class="store-panel store-summary" id="order-summary"><h2>결제 내역</h2>${totalsMarkup(order)}<p class="store-note">${esc(paymentLabel(order.paymentMode))}</p>${["test_paid", "paid", "awaiting_payment", "payment_review", "cancellation_pending"].includes(order.status) ? `<button id="cancel-order" type="button" class="outline-button">${order.paymentMode === "live" ? "주문 취소·전액 환불" : "주문 취소"}</button>` : ""}${order.paymentMode !== "test" ? '<button id="reconcile-order" type="button" class="outline-button">결제 상태 다시 확인</button>' : ""}<p class="store-message" role="status"></p><div class="store-actions"><a href="orders.html">전체 주문</a><a href="customer.html">문의하기</a></div></aside></div></div>`;
    document.querySelector("#reconcile-order")?.addEventListener("click", async (event) => {
      event.target.disabled = true;
      try { await send(`/orders/${encodeURIComponent(id)}/reconcile`, {}); await renderOrders(); }
      catch (error) { message(document.querySelector("#order-summary"), error.message, true); event.target.disabled = false; }
    });
    document.querySelector("#cancel-order")?.addEventListener("click", async (event) => {
      const button = event.target;
      if (!button.dataset.confirm) { button.dataset.confirm = "true"; button.textContent = "취소 확정하기"; message(document.querySelector("#order-summary"), "한 번 더 누르면 취소를 요청합니다. 결제가 완료된 주문은 결제사 확인 후 전액 취소되며, 카드사 반영까지 시간이 걸릴 수 있습니다."); return; }
      button.disabled = true;
      try { await send(`/orders/${encodeURIComponent(id)}/cancel`, { reason: "고객 주문 취소 요청" }); params.delete("complete"); await renderOrders(); }
      catch (error) { message(document.querySelector("#order-summary"), error.message, true); button.disabled = false; }
    });
  }
  async function renderAccount() {
    if (!requireLogin("마이페이지")) return;
    main.innerHTML = `<div class="store-shell">${heading(`${state.user.name} 님의 루나앤슬립`, "나의 정보와 쇼핑 기록을 관리하세요.")}<nav class="store-account-links" aria-label="회원 메뉴"><a href="orders.html">주문조회</a><a href="cart.html">장바구니</a><a href="customer.html">나의 문의</a></nav><div class="store-columns"><section class="store-panel"><h2>회원 정보</h2><form class="store-form" id="profile-form">${field("이메일", "email", "email", `readonly value="${esc(state.user.email)}"`)}${field("이름", "name", "text", `required maxlength="60" autocomplete="name" value="${esc(state.user.name)}"`)}<p class="store-message" role="status"></p><button type="submit" class="solid-button">정보 저장</button></form></section><section class="store-panel"><h2>비밀번호 변경</h2><form class="store-form" id="password-form">${field("현재 비밀번호", "currentPassword", "password", 'required autocomplete="current-password" maxlength="128"')}${field("새 비밀번호", "newPassword", "password", 'required autocomplete="new-password" minlength="10" maxlength="128"')}${field("새 비밀번호 확인", "confirmPassword", "password", 'required autocomplete="new-password" minlength="10" maxlength="128"')}<p class="store-note">변경하면 모든 기기에서 로그아웃되며 다시 로그인해야 합니다.</p><p class="store-message" role="status"></p><button class="solid-button" type="submit">비밀번호 변경</button></form></section></div>${state.user.role === "admin" ? '<div class="store-actions"><a href="admin.html">관리자 화면 열기</a></div>' : ""}</div>`;
    const profile = document.querySelector("#profile-form");
    profile.addEventListener("submit", async (event) => {
      event.preventDefault(); setBusy(profile, true);
      try { const data = await send("/account", { name: new FormData(profile).get("name").trim() }, "PATCH"); state.user = data.user; updateMemberMenu(); message(profile, "회원 정보를 저장했어요."); }
      catch (error) { message(profile, error.message, true); }
      setBusy(profile, false);
    });
    const password = document.querySelector("#password-form");
    if (state.user.authMethod && state.user.authMethod !== "email") {
      const provider = { google: "Google", kakao: "카카오", naver: "네이버" }[state.user.authMethod] || "간편 로그인";
      password.closest("section").innerHTML = `<h2>로그인 방법</h2><p>${esc(provider)} 계정으로 가입했어요.</p><p class="auth-hint">비밀번호는 해당 서비스에서 관리해주세요. 이메일이 같은 다른 계정과 자동으로 연결되지 않아요.</p>`;
      return;
    }
    password.addEventListener("submit", async (event) => {
      event.preventDefault(); const data = Object.fromEntries(new FormData(password));
      if (data.newPassword !== data.confirmPassword) { message(password, "새 비밀번호가 서로 다릅니다.", true); return; }
      setBusy(password, true);
      try { await send("/auth/password", { currentPassword: data.currentPassword, newPassword: data.newPassword }); location.assign("login.html"); }
      catch (error) { message(password, error.message, true); setBusy(password, false); }
    });
  }
  async function renderCustomer() {
    const settings = state.settings;
    main.innerHTML = `<div class="store-shell">${heading("고객센터", "상품과 주문에 대해 궁금한 내용을 남겨주세요.")}<div class="store-panel"><h2>쇼핑 안내</h2><details class="faq-item"><summary>지금 결제와 배송이 진행되나요?</summary><p>${isLive() ? "결제창 연결이 준비된 상품은 카드·간편결제로 구매할 수 있습니다. 결제 준비 중이면 주문서에서 안내합니다." : "현재는 테스트 운영입니다. 실제 청구나 배송은 발생하지 않습니다."}</p></details><details class="faq-item"><summary>배송비는 어떻게 계산되나요?</summary><p>현재 설정된 기본 배송비는 ${money(settings.shippingFee)}${Number(settings.freeShippingThreshold) > 0 ? `, ${money(settings.freeShippingThreshold)} 이상은 무료` : ""}입니다. 최종 금액은 주문서에서 확인할 수 있습니다.</p></details><details class="faq-item"><summary>주문 취소는 어떻게 하나요?</summary><p>주문 상세에서 배송 전 주문의 취소를 요청할 수 있습니다. 실결제 주문은 결제사 확인 후 전액 취소됩니다. 배송 상태가 변경된 주문은 아래 문의로 접수해주세요.</p></details><details class="faq-item"><summary>관심상품은 어디에 저장되나요?</summary><p>관심상품과 최근 본 상품은 현재 브라우저에 저장됩니다. 회원 장바구니와 주문은 로그인한 계정에 저장됩니다.</p></details></div>${state.user ? `<div class="store-columns"><section class="store-panel"><h2>1:1 문의</h2><form id="inquiry-form" class="store-form">${field("문의 제목", "subject", "text", 'required maxlength="120"')}<label class="store-field">문의 내용<textarea name="message" required minlength="5" maxlength="4000" placeholder="주문 문의는 주문번호를 함께 적어주세요. 비밀번호·카드번호 등은 입력하지 마세요."></textarea></label><p class="store-message" role="status"></p><button type="submit" class="solid-button">문의 접수</button></form></section><section class="store-panel"><h2>나의 문의</h2><div id="inquiry-list" class="inquiry-list" aria-live="polite">문의 내역을 불러오고 있어요.</div></section></div>` : empty("로그인하고 문의를 남겨주세요", "답변은 로그인 후 이 화면에서 확인할 수 있어요.", "login.html?next=customer.html", "로그인")}</div>`;
    if (!state.user) return;
    async function loadInquiries() {
      const { inquiries } = await api("/inquiries");
      document.querySelector("#inquiry-list").innerHTML = inquiries.length ? inquiries.map((item) => `<details><summary>${esc(item.subject)} · ${item.reply ? "답변 완료" : "답변 대기"}</summary><small>${esc(date(item.createdAt))}</small><p>${esc(item.message)}</p>${item.reply ? `<p class="inquiry-answer">${esc(item.reply)}</p>` : ""}</details>`).join("") : "아직 접수한 문의가 없습니다.";
    }
    loadInquiries().catch((error) => { document.querySelector("#inquiry-list").textContent = error.message; });
    const form = document.querySelector("#inquiry-form");
    form.addEventListener("submit", async (event) => {
      event.preventDefault(); setBusy(form, true);
      try { await send("/inquiries", Object.fromEntries(new FormData(form))); form.reset(); message(form, "문의가 접수됐어요. 답변은 나의 문의에서 확인해주세요."); await loadInquiries(); }
      catch (error) { message(form, error.message, true); }
      setBusy(form, false);
    });
  }
  function renderPolicy() {
    const type = ["terms", "privacy", "refund"].includes(params.get("type")) ? params.get("type") : "terms";
    const title = { terms: "이용약관", privacy: "개인정보 처리 안내", refund: "배송·교환·반품 안내" }[type];
    const official = state.settings[{ terms: "terms", privacy: "privacyPolicy", refund: "refundPolicy" }[type]];
    main.innerHTML = '<div class="store-shell">' + heading(title) + '<section class="store-panel">' + (official ? '<p class="policy-copy">' + esc(official) + '</p>' : '<h2>운영 정책을 준비하고 있습니다</h2><p>회사가 확정한 정책을 등록한 뒤 정식 판매를 시작합니다. 현재 안내만으로 실제 구매 조건이 확정되지는 않습니다.</p>' + (type === "privacy" ? '<p>현재 회원 이름·이메일·비밀번호 해시, 로그인 세션, 장바구니와 주문 정보, 배송지와 문의를 서버에 저장합니다. 카드번호는 쇼핑몰 서버에 저장하지 않습니다. 보유기간과 담당 연락처 등 회사 정책은 정식 운영 전에 게시되어야 합니다.</p>' : '<p>테스트 주문은 실제 출금이나 배송이 없습니다. 실결제 전에는 최종 상품 가격·배송·교환·반품 조건을 반드시 확인해주세요.</p>')) + '<div class="store-actions"><a href="policy.html?type=terms">이용약관</a><a href="policy.html?type=privacy">개인정보 처리 안내</a><a href="policy.html?type=refund">배송·교환·반품 안내</a><a href="customer.html">고객센터</a></div></section></div>';
    document.title = title + " | 루나앤슬립";
  }
  function applyHomeSettings() {
    if (page !== "home") return;
    const sections = { hero: document.querySelector(".campaign-hero"), season: document.querySelector("#season"), category: document.querySelector(".category-section"), series: document.querySelector("#series"), winter: document.querySelector("#md-pick"), story: document.querySelector("#brand-story") };
    const copy = window.LUNA_SITE.homeCopy || {};
    const copyTargets = { seasonTitle: "#season-title", seasonDescription: "#season .section-heading > div > p:last-child", categoryTitle: "#category-title", seriesTitle: "#series-title", seriesDescription: "#series .section-heading > div > p:last-child", winterTitle: "#md-title", winterDescription: "#md-pick .section-heading > div > p:last-child", storyTitle: "#brand-title", storyBody: ".brand-copy > p:not(.eyebrow)" };
    if (copy.brandTitle && !copy.storyTitle) copy.storyTitle = copy.brandTitle;
    if (copy.brandDescription && !copy.storyBody) copy.storyBody = copy.brandDescription;
    for (const [key, selector] of Object.entries(copyTargets)) {
      if (typeof copy[key] !== "string") continue;
      const targets = document.querySelectorAll(selector);
      if (targets[0]) targets[0].textContent = copy[key];
      if (key === "storyBody") [...targets].slice(1).forEach((node) => node.remove());
    }
    const order = state.settings.sectionOrder || [];
    for (const key of [...new Set([...order, ...Object.keys(sections)])]) {
      const section = sections[key === "brand" ? "story" : key];
      if (section) main.append(section);
    }
    for (const key of state.settings.hiddenSections || []) {
      const section = sections[key === "brand" ? "story" : key];
      if (section) section.hidden = true;
    }
  }
  function applyBusinessInfo() {
    const footer = document.querySelector(".footer-bottom");
    if (footer) footer.lastElementChild.textContent = isLive() ? "루나앤슬립 · 편안함을 누구나 일상으로" : "테스트 운영 중 · 실제 결제와 배송은 진행되지 않습니다.";
    const info = state.settings.businessInfo;
    const labels = { companyName: "상호", representative: "대표", businessNumber: "사업자등록번호", onlineSalesNumber: "통신판매업 신고번호", address: "주소", phone: "연락처", email: "이메일" };
    const text = typeof info === "string" ? info : Object.entries(info || {}).filter(([key, value]) => labels[key] && value).map(([key, value]) => `${labels[key]}: ${value}`).join("\n");
    if (text) {
      const paragraph = document.createElement("p"); paragraph.className = "footer-business-info"; paragraph.textContent = text;
      document.querySelector(".footer-brand")?.append(paragraph);
    }
  }
  function renderError(error) {
    main.innerHTML = `<div class="store-shell narrow">${heading("잠시 연결을 확인해주세요")}<div class="store-panel"><p role="alert">${esc(error.message)}</p><div class="store-actions"><button id="retry-store" type="button">다시 시도</button><a href="login.html?next=${encodeURIComponent(safeNext(location.pathname.split("/").pop() + location.search))}">로그인</a></div></div></div>`;
    document.querySelector("#retry-store").addEventListener("click", () => location.reload());
  }
  main.addEventListener("error", (event) => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.hasAttribute("data-line-photo")) return;
    const fallback = image.dataset.baseImage;
    if (!image.dataset.fallbackAttempt && fallback && new URL(fallback, location.href).href !== image.src) { image.dataset.fallbackAttempt = "1"; image.src = fallback; image.alt += " (상품 대표사진)"; }
    else { image.removeAttribute("data-line-photo"); image.classList.add("store-image-unavailable"); image.removeAttribute("src"); image.alt = "상품 사진 준비 중"; }
  }, true);
  main.addEventListener("click", (event) => {
    const button = event.target.closest("[data-password-toggle]");
    if (!button) return;
    const input = document.getElementById(button.getAttribute("aria-controls"));
    if (!input) return;
    const visible = input.type === "password";
    input.type = visible ? "text" : "password";
    button.textContent = visible ? "숨기기" : "보기";
    button.setAttribute("aria-pressed", String(visible));
    const label = input.labels?.[0]?.textContent || "비밀번호";
    button.setAttribute("aria-label", `${label} ${visible ? "숨기기" : "표시"}`);
  });
  updateMemberMenu(); applyBusinessInfo(); applyHomeSettings();
  const routes = { login: () => renderAuth(false), signup: () => renderAuth(true), account: renderAccount, cart: renderCart, checkout: renderCheckout, payment: () => window.LunaPayments.render({ api, main, esc, requireLogin, heading }), orders: renderOrders, customer: renderCustomer, policy: renderPolicy, product: bindProduct };
  Promise.resolve(routes[page]?.()).catch(renderError);
  if (!["cart", "checkout"].includes(page)) getCart().then(updateCartBadge).catch(() => {});
  window.LunaCommerce = { api, getCart, saveCart };
})();
