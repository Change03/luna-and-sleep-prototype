(() => {
  "use strict";
  const root = document.querySelector("#admin-root");
  const dialog = document.querySelector("#editor-dialog");
  const state = { user: null, page: "dashboard", products: [], orders: [], inquiries: [], content: null, dirty: false, modalDirty: false, editProduct: null, editOrder: null, search: "", productFilter: "all", orderFilter: "all", viewVersion: 0, payment: null, detailAssets: {}, detailFiles: [], detailPreview: null, detailMode: "images", detailBusy: false, productSaving: false, batchNotice: "", batchBusy: false, backupBusy: false, backupMessage: "", backupError: false };
  const categories = { bedding: "이불·침구", blanket: "담요", sofa: "소파패드", rug: "카페트·매트", pad: "침대패드", pillow: "베개·베개커버", mattress: "매트리스", lifestyle: "생활소품", cooling: "여름 냉감", winter: "겨울 극세사" };
  const sections = { hero: "메인 배너", season: "가을·겨울 추천", category: "품목별·소재별", series: "시리즈 추천", winter: "겨울 극세사", story: "브랜드 스토리" };
  const orderNames = { awaiting_payment: "결제 대기", paid: "결제 완료", payment_review: "결제 확인 필요", cancellation_pending: "환불 확인 중", test_paid: "테스트 주문 완료", shipped: "배송 중", delivered: "배송 완료", cancelled: "취소 완료" };
  const auditNames = { "admin.bootstrap": "첫 관리자 등록", "catalog.seed": "카탈로그 가져오기", "product.create": "상품 등록", "product.update": "상품·재고 수정", "content.update": "홈·상점 설정 수정", "media.upload": "이미지 업로드", "inquiry.reply": "고객 문의 답변", "order.shipped": "배송 시작", "order.delivered": "배송 완료", "order.cancelled": "주문 취소" };
  const menus = [["dashboard", "운영 현황", "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z"], ["products", "상품·재고", "m3 7 9-4 9 4v11l-9 4-9-4z M3 7l9 4 9-4 M12 11v11"], ["orders", "주문·배송", "M4 3h16v19l-4-2-4 2-4-2-4 2z M8 8h8 M8 12h8"], ["banners", "배너 관리", "M3 4h18v16H3z M3 15l5-5 4 4 4-6 5 7 M7 8h.01"], ["design", "디자인·문구", "M4 4h16v16H4z M4 10h16 M10 10v10"], ["inquiries", "고객 문의", "M3 4h18v13H8l-5 4z M7 8h10 M7 12h7"], ["settings", "상점 설정", "M4 7h16 M4 17h16 M8 4v6 M16 14v6"], ["audit", "변경 기록", "M6 3h12v19H6z M9 7h6 M9 12h6 M9 17h4"]];
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const safeImage = (value) => /^(?:\/?assets\/[a-zA-Z0-9_./-]+|\/api\/media\/[a-zA-Z0-9_.-]+)$/.test(String(value)) && !String(value).includes("..") ? value : "assets/logo-horizontal.jpg";
  const won = (value) => Number.isFinite(value) ? `${value.toLocaleString("ko-KR")}원` : "미정";
  const date = (value) => value ? new Date(typeof value === "number" && value < 1e12 ? value * 1000 : value).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" }) : "—";
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const icon = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
  let toastTimer;
  function toast(message, error = false) { const box = document.querySelector("#admin-toast"); box.textContent = message; box.className = `show${error ? " error" : ""}`; clearTimeout(toastTimer); toastTimer = setTimeout(() => { box.className = ""; }, 4500); }
  async function api(path, options = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeout ?? (options.body instanceof FormData ? 60000 : 20000));
    try {
      const method = options.method || "GET";
      const headers = { ...(method !== "GET" ? { "X-Luna-Request": "1" } : {}), ...(options.body && !(options.body instanceof FormData) ? { "Content-Type": "application/json" } : {}) };
      const response = await fetch(`/api${path}`, { method, headers, credentials: "same-origin", cache: "no-store", signal: controller.signal, ...(options.body ? { body: options.body instanceof FormData ? options.body : JSON.stringify(options.body) } : {}) });
      let data;
      try { data = await response.json(); } catch { throw new Error(response.status === 413 ? "업로드 용량이 서버 제한을 넘었습니다. 이미지 한 장은 5MB 이하, HTML은 500KB 이하로 올려 주세요." : "서버 응답을 읽지 못했어요. 잠시 후 다시 시도해 주세요."); }
      if (!response.ok) { const error = new Error(data.error?.message || "요청을 처리하지 못했어요."); error.status = response.status; error.code = data.error?.code; throw error; }
      return data;
    } catch (error) { if (error.name === "AbortError") throw new Error("서버 응답이 지연되고 있어요. 연결 상태를 확인하고 다시 시도해 주세요."); throw error; } finally { clearTimeout(timeout); }
  }
  function markDirty() { state.dirty = true; const node = document.querySelector(".save-state"); if (node) { node.textContent = "저장하지 않은 변경사항"; node.classList.add("dirty"); } }
  function formError(form, message) { let box = form.querySelector(".form-error"); if (!box) { box = document.createElement("p"); box.className = "form-error"; box.setAttribute("role", "alert"); form.append(box); } box.textContent = message; box.tabIndex = -1; box.focus(); }
  function pageHead(title, subtitle, actions = "") { return `<header class="page-head"><div><p class="eyebrow">LUNA AND SLEEP · ADMIN</p><h1>${title}</h1><p>${subtitle}</p></div><div class="actions">${actions}</div></header>`; }
  function saveDock() { return `<div class="save-dock"><span class="save-state ${state.dirty ? "dirty" : ""}">${state.dirty ? "저장하지 않은 변경사항" : "저장된 내용을 보고 있어요"}</span><div class="actions"><button class="btn" type="button" data-action="reload-content">되돌리기</button><button class="btn primary" type="button" data-action="save-content">변경사항 저장</button></div></div>`; }
  function authView(initialized = true, message = "") {
    state.user = null;
    root.innerHTML = `<main class="auth-page"><aside class="auth-aside"><a href="index.html" class="wordmark">LUNA AND SLEEP</a><div><h1>브랜드의 일상을<br>관리하는 공간.</h1><p>상품 한 장부터 고객의 주문까지.<br>루나앤슬립의 새로운 계절을 준비하세요.</p></div><p class="small">루나앤슬립 공식몰 · 운영 관리</p></aside><section class="auth-body"><div class="auth-card"><p class="eyebrow">STORE MANAGEMENT</p><h2>${initialized ? "관리자 로그인" : "첫 관리자 등록"}</h2><p class="muted">${initialized ? "운영 권한이 있는 계정으로 로그인해 주세요." : "사이트 소유자에게 전달된 초기 설정 키가 필요해요."}</p>${message ? `<div class="notice error" role="alert">${esc(message)}</div>` : ""}<form data-form="${initialized ? "login" : "bootstrap"}" class="field-grid">${initialized ? "" : '<label class="field">초기 설정 키<input type="password" name="setupToken" required autocomplete="off"><small>서버에 등록된 키는 첫 관리자 생성 후 다시 사용할 수 없어요.</small></label><label class="field">관리자 이름<input name="name" maxlength="80" required autocomplete="name"></label>'}<label class="field">이메일<input type="email" name="email" autocomplete="username" maxlength="254" required></label><label class="field">비밀번호<input type="password" name="password" ${initialized ? "" : 'minlength="10"'} maxlength="128" autocomplete="${initialized ? "current-password" : "new-password"}" required>${initialized ? "" : "<small>10자 이상으로 설정해 주세요.</small>"}</label><p class="form-error" role="alert"></p><button class="btn primary" type="submit">${initialized ? "로그인" : "관리자 계정 만들기"}</button></form><div class="auth-footer"><p>일반 회원 계정으로는 운영 화면에 접근할 수 없어요.</p><a href="index.html">쇼핑몰로 돌아가기 →</a></div></div></section></main>`;
  }
  function paymentLabel(mode = state.payment?.mode) { return mode === "live" ? (state.payment?.ready ? "실결제 운영" : "실결제 연결 대기") : mode === "toss_test" ? "PG 테스트 결제" : mode === "test" ? "테스트 주문 모드" : "결제 상태 확인 필요"; }
  function paymentDescription() { return state.payment?.mode === "live" ? (state.payment.ready ? "실제 승인과 환불이 발생하는 상점이에요." : "가맹점 설정을 완료해야 결제가 열려요.") : "테스트 주문은 실제 출금이 발생하지 않아요."; }
  function updatePaymentLabels() { document.querySelectorAll("[data-payment-label]").forEach((node) => { node.textContent = paymentLabel(); node.className = `badge ${state.payment?.mode === "live" && state.payment.ready ? "good" : "warn"}`; }); document.querySelectorAll("[data-payment-description]").forEach((node) => { node.textContent = paymentDescription(); }); }
  function paymentStatusCard() { return `<section class="card payment-readiness"><div class="card-header"><h2>결제 운영 상태</h2><span class="badge ${state.payment?.mode === "live" && state.payment.ready ? "good" : "warn"}">${esc(paymentLabel())}</span></div><p>${esc(state.payment?.message || "결제 설정을 확인하지 못했어요. 새로고침해서 다시 확인해 주세요.")}</p><p class="help">${esc(paymentDescription())} 결제 키와 운영 모드는 서버의 보호된 설정에서 관리해요. 이 화면에서는 비밀키를 입력하거나 노출하지 않아요.</p></section>`; }
  function paymentBadge(order) { return `<span class="badge ${order.paymentMode === "live" ? "good" : "warn"}">${order.paymentMode === "live" ? "실결제" : order.paymentMode === "toss_test" ? "PG 테스트" : "테스트 주문"}</span>`; }
  function passwordChangeView() {
    if (dialog.open) dialog.close();
    state.dirty = false; state.modalDirty = false;
    root.innerHTML = `<main class="auth-page"><aside class="auth-aside"><a href="index.html" class="wordmark">LUNA AND SLEEP</a><div><h1>운영을 시작하기 전,<br>내 비밀번호로.</h1><p>상품과 고객 정보를 관리하는 계정이에요.<br>나만 아는 비밀번호를 설정해 주세요.</p></div><p class="small">루나앤슬립 공식몰 · 운영 관리</p></aside><section class="auth-body"><div class="auth-card"><p class="eyebrow">ACCOUNT SECURITY</p><h2>첫 비밀번호 변경</h2><p class="muted">임시 비밀번호로 로그인했어요. 새 비밀번호를 설정하면 관리자 기능을 사용할 수 있어요.</p><form data-form="required-password" class="field-grid"><label class="field">현재 비밀번호<input type="password" name="currentPassword" autocomplete="current-password" maxlength="128" required></label><label class="field">새 비밀번호<input type="password" name="newPassword" autocomplete="new-password" minlength="10" maxlength="128" required><small>10자 이상, 현재 비밀번호와 다르게 설정해 주세요.</small></label><label class="field">새 비밀번호 확인<input type="password" name="confirmPassword" autocomplete="new-password" minlength="10" maxlength="128" required></label><p class="form-error" role="alert"></p><button class="btn primary" type="submit">비밀번호 변경하고 다시 로그인</button></form><div class="auth-footer"><button type="button" class="btn subtle" data-action="logout">로그아웃</button><a href="index.html">쇼핑몰로 돌아가기 →</a></div></div></section></main>`;
  }
  function shell() {
    root.innerHTML = `<div class="admin-layout"><aside class="sidebar"><a class="wordmark" href="index.html">LUNA AND SLEEP</a><p class="brand-label">공식몰 운영 관리</p><nav aria-label="관리자 메뉴">${menus.map(([id, name, path]) => `<button type="button" class="nav-btn" data-page="${id}" ${state.page === id ? 'aria-current="page"' : ""}>${icon(path)}${name}</button>`).join("")}</nav><div class="sidebar-bottom"><span class="badge warn" data-payment-label>${paymentLabel()}</span><a href="index.html" target="_blank" rel="noopener">쇼핑몰 새 탭에서 보기 ↗</a><span class="small muted" data-payment-description>${paymentDescription()}</span></div></aside><div class="main-area"><header class="topbar"><span class="context">루나앤슬립 / ${menus.find(([id]) => id === state.page)?.[1] || "운영 관리"}</span><span class="badge warn" data-payment-label>${paymentLabel()}</span><div class="account"><span class="avatar" aria-hidden="true">${esc(state.user.name?.slice(0, 1) || "관")}</span><span>${esc(state.user.name)} 님</span><button type="button" class="btn subtle small" data-action="logout">로그아웃</button></div></header><main class="admin-main" id="admin-main" tabindex="-1"><p class="loading-line" role="status">불러오는 중이에요.</p></main></div></div>`;
  }
  async function showPage(name, force = false) {
    if (state.user?.mustChangePassword) { passwordChangeView(); return; }
    if (state.dirty && !force && !confirm("저장하지 않은 변경사항이 있어요. 저장하지 않고 이동할까요?")) return;
    state.page = name; state.dirty = false; state.search = ""; state.productFilter = "all";
    shell(); window.scrollTo({ top: 0, behavior: "instant" }); const version = ++state.viewVersion; const main = document.querySelector("#admin-main");
    try {
      try { state.payment = await api("/payments/config"); } catch { state.payment = null; }
      updatePaymentLabels();
      if (name === "dashboard") {
        const [stats, productData, orderData] = await Promise.all([api("/admin/dashboard"), api("/admin/products"), api("/admin/orders")]);
        if (version !== state.viewVersion) return; state.products = productData.products; state.orders = orderData.orders;
        main.innerHTML = pageHead("오늘의 운영 현황", "상품과 주문 상태를 한곳에서 확인하세요.", '<button class="btn" data-action="refresh">새로고침</button>') + `<div class="metrics"><div class="metric"><span class="label">등록 상품</span><strong>${stats.productCount}</strong><span class="note">가격·노출 상태를 확인하세요</span></div><div class="metric"><span class="label">전체 주문</span><strong>${stats.orderCount}</strong><span class="note">결제 모드는 주문마다 구분해요</span></div><div class="metric"><span class="label">배송 처리 대기</span><strong>${stats.pendingShipmentCount}</strong><span class="note">결제 확인 후 배송을 시작하세요</span></div><div class="metric"><span class="label">실결제 주문 금액</span><strong>${won(stats.liveRevenue ?? 0)}</strong><span class="note">테스트 금액 ${won(stats.testRevenue ?? 0)} 별도</span></div></div>${paymentStatusCard()}${stats.paymentReviewCount ? `<div class="notice error"><strong>결제 확인이 필요한 주문 ${stats.paymentReviewCount}건</strong><p>결제 상태를 다시 확인한 뒤 배송을 처리해 주세요.</p><button class="btn small" data-page="orders">주문 확인하기 →</button></div>` : ""}${state.products.length === 0 ? '<section class="card"><h2>기존 상품을 연결해 주세요</h2><p class="muted">제공된 카탈로그 54개 상품과 현재 홈 구성을 데이터베이스에 등록해요. 가격과 재고는 관리자가 확인해서 입력해 주세요.</p><button class="btn primary" data-action="seed">기존 상품·홈 구성 가져오기</button></section>' : ""}<div class="quick-grid"><button class="quick-card" data-page="products"><b>상품·가격·재고</b><span>판매할 상품과 옵션을 정리하고<br>확정된 가격과 재고를 입력하세요.</span></button><button class="quick-card" data-page="banners"><b>이번 시즌의 첫 화면</b><span>새 배너를 올리고 순서를 바꿔<br>브랜드의 계절을 보여주세요.</span></button><button class="quick-card" data-page="orders"><b>주문과 배송 처리</b><span>주문 내용을 확인하고<br>택배사와 송장번호를 등록하세요.</span></button></div><section class="card" style="margin-top:24px"><div class="card-header"><h2>최근 주문</h2><button class="btn subtle small" data-page="orders">전체 보기 →</button></div>${orderTable(state.orders.slice(0, 5))}</section>`;
      } else if (name === "products") { const data = await api("/admin/products"); if (version !== state.viewVersion) return; state.products = data.products; renderProducts(); }
      else if (name === "orders") { const data = await api("/admin/orders"); if (version !== state.viewVersion) return; state.orders = data.orders; renderOrders(); }
      else if (["banners", "design", "settings"].includes(name)) { const [content, productData] = await Promise.all([api("/admin/content"), api("/admin/products")]); if (version !== state.viewVersion) return; state.content = content; state.products = productData.products; normalizeContent(); renderContentPage(); }
      else if (name === "inquiries") { const data = await api("/admin/inquiries"); if (version !== state.viewVersion) return; state.inquiries = data.inquiries; renderInquiries(); }
      else if (name === "audit") { const data = await api("/admin/audit"); if (version !== state.viewVersion) return; main.innerHTML = pageHead("변경 기록", "관리자 변경 내역을 최근 100건까지 확인해요.") + `<div class="table-wrap"><table><thead><tr><th>시간</th><th>작업</th><th>대상</th><th>작업자</th></tr></thead><tbody>${data.entries.map((entry) => `<tr><td>${date(entry.createdAt)}</td><td class="audit-action">${esc(auditNames[entry.action] || entry.action)}</td><td>${esc(entry.target)}</td><td>${esc(entry.actorId)}</td></tr>`).join("")}</tbody></table>${data.entries.length ? "" : '<div class="empty">아직 변경 기록이 없어요.</div>'}</div>`; }
    } catch (error) { if (version !== state.viewVersion) return; if (error.code === "PASSWORD_CHANGE_REQUIRED") { passwordChangeView(); return; } if (error.status === 401) { authView(true, "로그인이 만료되었어요. 다시 로그인해 주세요."); return; } main.innerHTML = `<div class="notice error" role="alert">${esc(error.message)}</div><button class="btn" data-action="refresh">다시 불러오기</button>`; }
  }
  function renderProducts() {
    document.querySelector("#admin-main").innerHTML = pageHead("상품·재고", "상품 정보와 실제 판매할 옵션을 관리하세요.", '<button class="btn" data-action="seed">카탈로그 가져오기</button><button class="btn primary" data-action="new-product">+ 상품 등록</button>') + `<div class="toolbar"><input class="search" data-search="products" aria-label="상품명 또는 상품 코드 검색" placeholder="상품명 또는 상품 코드 검색" value="${esc(state.search)}"><div class="actions"><select data-filter="products" aria-label="상품 상태"><option value="all">전체 상품</option><option value="active">노출 상품</option><option value="draft">숨긴 상품</option><option value="unpriced">가격 미정</option></select><span class="count">전체 ${state.products.length}개</span></div></div><div id="product-table"></div>`;
    productRows();
  }
  function productRows() {
    const query = state.search.toLowerCase(); const rows = state.products.filter((product) => `${product.name} ${product.id}`.toLowerCase().includes(query) && (state.productFilter === "all" || state.productFilter === "unpriced" && !Number.isFinite(product.price) || product.status === state.productFilter));
    document.querySelector("#product-table").innerHTML = `<div class="table-wrap"><table><thead><tr><th>상품</th><th>분류</th><th>판매가</th><th>옵션 재고</th><th>노출</th><th></th></tr></thead><tbody>${rows.map((product) => `<tr><td><div class="product-cell"><img src="${esc(safeImage(product.image))}" alt="" loading="lazy"><span><strong>${esc(product.name)}</strong><small>${esc(product.id)}</small></span></div></td><td>${esc(categories[product.category] || product.category)}</td><td class="numeric">${won(product.price)}</td><td class="numeric">${(product.variants || []).reduce((sum, item) => sum + Number(item.stock || 0), 0)}개</td><td><span class="badge ${product.status === "active" ? "good" : ""}">${product.status === "active" ? "노출" : "숨김"}</span></td><td><button class="btn small" data-edit-product="${esc(product.id)}">수정</button></td></tr>`).join("")}</tbody></table>${rows.length ? "" : '<div class="empty">조건에 맞는 상품이 없어요.</div>'}</div>`;
  }
  function orderTable(orders) {
    return `<div class="table-wrap"><table><thead><tr><th>주문번호 / 시간</th><th>수령인</th><th>상품</th><th>주문 금액</th><th>결제 구분 / 상태</th><th></th></tr></thead><tbody>${orders.map((order) => `<tr><td><strong>${esc(order.number)}</strong><br><span class="muted">${date(order.createdAt)}</span></td><td>${esc(order.shipping?.name)}</td><td>${esc(order.items?.[0]?.name || "상품")}${order.items?.length > 1 ? ` 외 ${order.items.length - 1}건` : ""}</td><td class="numeric">${won(order.total)}</td><td><div class="order-badges">${paymentBadge(order)}<span class="badge ${["payment_review", "cancellation_pending"].includes(order.status) ? "danger" : ["paid", "shipped", "delivered"].includes(order.status) ? "good" : ""}>${esc(orderNames[order.status] || order.status)}</span>${order.payment?.status === "review" ? '<span class="badge danger">결제 수동 확인 필요</span>' : ""}</div></td><td><button class="btn small" data-edit-order="${esc(order.id)}">상세</button></td></tr>`).join("")}</tbody></table>${orders.length ? "" : '<div class="empty">주문 내역이 없어요.</div>'}</div>`;
  }
  function renderOrders() { document.querySelector("#admin-main").innerHTML = pageHead("주문·배송", "최근 200건의 주문을 확인하고 배송 상태를 관리하세요.", '<button class="btn" data-action="reconcile-payments">대기 결제 일괄 확인</button><button class="btn" data-action="refresh">새로고침</button>') + `${state.batchNotice ? `<div class="notice" role="status">${esc(state.batchNotice)}</div>` : ""}<div class="notice">결제 구분을 확인한 뒤 처리해 주세요. 실결제 주문의 취소는 PG 전액 환불로 연결돼요. 결제 확인이 필요한 주문은 상태를 다시 확인하고 배송하세요.</div><div class="toolbar"><input class="search" data-search="orders" aria-label="주문번호 또는 수령인 검색" placeholder="주문번호 또는 수령인 검색"><select data-filter="orders" aria-label="주문 상태"><option value="all">전체 상태</option>${Object.entries(orderNames).map(([value, label]) => `<option value="${value}" ${state.orderFilter === value ? "selected" : ""}>${label}</option>`).join("")}</select></div><div id="orders-table"></div>`; orderRows(); }
  function orderRows() { document.querySelector("#orders-table").innerHTML = orderTable(state.orders.filter((order) => `${order.number} ${order.shipping?.name}`.toLowerCase().includes(state.search.toLowerCase()) && (state.orderFilter === "all" || order.status === state.orderFilter))); }
  function openProduct(id) { if (state.detailBusy || state.productSaving) { toast("파일 처리와 상품 저장이 끝난 뒤 다른 상품을 열어 주세요.", true); return; } const product = state.products.find((item) => item.id === id); state.editProduct = product ? clone(product) : { id: "", name: "", category: "bedding", categories: ["bedding"], brand: "루나앤슬립", description: "", image: "", gallery: [], detailImages: [], price: null, status: "draft", variants: [{ id: "", name: "기본 구성", price: null, stock: 0, active: true }] }; state.editProduct.variants.forEach((variant) => { variant.gallery = Array.isArray(variant.gallery) ? variant.gallery.map((photo) => typeof photo === "string" ? { src: photo, alt: "" } : photo) : []; }); state.productExists = !!product; state.modalDirty = false; state.detailAssets = {}; state.detailFiles = []; state.detailPreview = null; state.detailMode = product?.detailHtml ? "html" : "images"; state.detailBusy = false; renderProductDialog(); if (!dialog.open) dialog.showModal(); }
  function imageRows(images, type) { return `<div class="image-list">${images.map((image, index) => `<div class="image-row"><img src="${esc(safeImage(image.src))}" alt=""><input data-image-list="${type}" data-index="${index}" value="${esc(image.src)}" aria-label="${type === "gallery" ? "추가 사진" : "상세 이미지"} ${index + 1} 경로"><button type="button" class="btn small" data-remove-image="${type}" data-index="${index}" aria-label="이미지 ${index + 1} 삭제">삭제</button></div>`).join("")}</div><div class="image-upload" style="margin-top:10px"><label class="field">${type === "gallery" ? "추가 사진" : "상세 이미지"} 업로드<input type="file" accept="image/jpeg,image/png,image/webp" data-upload="${type}" multiple><small>JPG·PNG·WebP, 각 5MB 이하 · 업로드 순서로 추가</small></label></div>`; }
  function variantPreviewImage(product, variant) { return variant.image || variant.gallery?.[0]?.src || product.image; }
  function variantImageControls(product, variant, index) {
    const photos = [{ src: "", label: "자동 선택 (서브사진 첫 장, 없으면 공통사진)" }];
    if (product.image) photos.push({ src: product.image, label: "현재 상품 대표사진으로 고정" });
    for (const [photoIndex, photo] of (product.gallery || []).entries()) if (photo.src && !photos.some((item) => item.src === photo.src)) photos.push({ src: photo.src, label: `공통 상품 사진 ${photoIndex + 1}` });
    if (variant.image && !photos.some((item) => item.src === variant.image)) photos.push({ src: variant.image, label: "직접 올린 옵션 사진" });
    return `<div class="variant-photo"><div class="variant-photo-heading"><strong>이 옵션의 사진</strong><p class="help">상품 페이지에서 이 옵션을 선택하면 큰 사진과 작은 사진 목록이 함께 바뀝니다.</p></div><img data-variant-preview="${index}" src="${esc(safeImage(variantPreviewImage(product, variant)))}" data-base-image="${esc(safeImage(product.image))}" alt="옵션 ${index + 1} 대표사진 미리보기"><div class="variant-photo-controls"><label class="field">메인사진 (대표사진)<select name="variant-image-${index}" data-variant-image-choice="${index}" aria-label="옵션 ${index + 1} 대표사진">${photos.map((photo) => `<option value="${esc(photo.src)}" ${(variant.image || "") === photo.src ? "selected" : ""}>${esc(photo.label)}</option>`).join("")}</select></label><label class="field">이 옵션의 메인사진 올리기<input type="file" accept="image/jpeg,image/png,image/webp" data-upload="variant" data-variant-upload="${index}" aria-label="옵션 ${index + 1} 대표사진 업로드"><small>JPG·PNG·WebP, 5MB 이하. 상품을 저장하면 반영돼요.</small></label><p class="variant-photo-status help" role="status">${variantPhotoSummary(variant)}</p></div>${variantGalleryControls(variant, index)}</div>`;
  }
  function variantPhotoSummary(variant) {
    if (variant.image) return "이 옵션의 메인사진과 아래 서브사진만 보여줘요.";
    if (variant.gallery?.length) return "첫 번째 서브사진을 메인사진으로 사용해요. 공통사진은 섞이지 않아요.";
    return "아직 이 옵션의 사진이 없어요. 사진을 등록하기 전에는 공통 상품 사진을 보여줘요.";
  }
  function variantGalleryControls(variant, index) {
    const gallery = variant.gallery || [], label = esc(variant.name || `옵션 ${index + 1}`);
    return `<section class="variant-gallery" aria-label="${label} 추가사진"><div class="variant-gallery-heading"><strong>서브사진 (추가사진)</strong><span>${gallery.length} / 9장</span></div><p class="help">이 옵션에 해당하는 전체샷·소재 상세컷을 넣어 주세요. 메인사진과 함께 작은 사진 목록에 표시돼요.</p>${gallery.length ? `<ol class="variant-gallery-list">${gallery.map((photo, photoIndex) => `<li class="variant-gallery-item"><div class="variant-gallery-preview"><img data-variant-extra-preview src="${esc(safeImage(photo.src))}" alt="${esc(photo.alt || `${variant.name || "옵션"} 추가사진 ${photoIndex + 1}`)}" loading="lazy"><span>${photoIndex + 1}</span></div><label class="field">사진 설명<input name="variant-gallery-alt-${index}-${photoIndex}" value="${esc(photo.alt || "")}" maxlength="250" placeholder="예: 네이비 소재 상세컷" aria-label="${label} 추가사진 ${photoIndex + 1} 설명"></label><div class="variant-gallery-actions"><button type="button" class="btn small" data-variant-photo-action="move" data-variant-index="${index}" data-photo-index="${photoIndex}" data-direction="-1" aria-label="${label} 추가사진 ${photoIndex + 1} 앞으로 이동" ${photoIndex === 0 ? "disabled" : ""}>←</button><button type="button" class="btn small" data-variant-photo-action="move" data-variant-index="${index}" data-photo-index="${photoIndex}" data-direction="1" aria-label="${label} 추가사진 ${photoIndex + 1} 뒤로 이동" ${photoIndex === gallery.length - 1 ? "disabled" : ""}>→</button><button type="button" class="btn subtle small" data-variant-photo-action="remove" data-variant-index="${index}" data-photo-index="${photoIndex}" aria-label="${label} 추가사진 ${photoIndex + 1} 삭제">삭제</button></div></li>`).join("")}</ol>` : '<p class="variant-gallery-empty">등록한 추가사진이 없어요.</p>'}<label class="field variant-gallery-upload">이 옵션의 서브사진 올리기<input type="file" accept="image/jpeg,image/png,image/webp" multiple data-upload="variant-gallery" data-variant-upload="${index}" aria-label="${label} 추가사진 업로드" ${gallery.length >= 9 ? "disabled" : ""}><small>여러 장 선택 가능 · 최대 9장 · JPG·PNG·WebP, 각 5MB 이하</small></label><details class="variant-gallery-url"><summary>이미지 주소로 추가</summary><div class="variant-gallery-url-row"><input type="text" name="variant-gallery-url-${index}" maxlength="500" placeholder="사이트에 올린 이미지 주소" aria-label="${label} 추가할 이미지 주소" ${gallery.length >= 9 ? "disabled" : ""}><button type="button" class="btn small" data-variant-photo-action="add-url" data-variant-index="${index}" ${gallery.length >= 9 ? "disabled" : ""}>추가</button></div><p class="help">이 사이트에 이미 올린 사진 주소를 사용할 수 있어요. 외부 사이트 사진은 파일로 올려 주세요.</p></details></section>`;
  }
  function normalizeVariantPhotoUrl(value) {
    let path = String(value || "").trim();
    if (/^https?:\/\//i.test(path)) {
      const parsed = new URL(path);
      if (parsed.origin !== location.origin || parsed.search || parsed.hash || parsed.username || parsed.password) throw new Error("이 사이트에 올린 이미지 주소를 넣거나 사진 파일을 업로드해 주세요.");
      path = parsed.pathname;
    }
    if (!/^(?:\/?assets\/[a-zA-Z0-9_./-]+\.(?:jpe?g|png|webp)|\/api\/media\/[a-f0-9-]+\.(?:jpg|png|webp))$/.test(path) || path.includes("..")) throw new Error("이 사이트에 올린 이미지 주소를 확인해 주세요. 외부 사진은 파일로 업로드할 수 있어요.");
    return path;
  }
  function editVariantPhoto(button) {
    if (state.detailBusy || state.productSaving) { toast("사진 업로드와 상품 저장이 끝난 뒤 수정해 주세요.", true); return; }
    const index = Number(button.dataset.variantIndex), product = readProductForm(), variant = product?.variants[index];
    if (!variant) return;
    const gallery = variant.gallery || (variant.gallery = []), action = button.dataset.variantPhotoAction;
    try {
      if (action === "add-url") {
        if (gallery.length >= 9) throw new Error("옵션 추가사진은 최대 9장까지 등록할 수 있어요.");
        const input = dialog.querySelector(`[name="variant-gallery-url-${index}"]`), src = normalizeVariantPhotoUrl(input.value);
        if (gallery.some((photo) => new URL(photo.src, location.href).href === new URL(src, location.href).href) || variant.image && new URL(variant.image, location.href).href === new URL(src, location.href).href) throw new Error("이 옵션에 이미 등록한 사진이에요.");
        gallery.push({ src, alt: "" });
      } else {
        const from = Number(button.dataset.photoIndex);
        if (!Number.isInteger(from) || from < 0 || from >= gallery.length) return;
        if (action === "remove") gallery.splice(from, 1);
        else if (action === "move") {
          const to = from + Number(button.dataset.direction);
          if (!Number.isInteger(to) || to < 0 || to >= gallery.length) return;
          [gallery[from], gallery[to]] = [gallery[to], gallery[from]];
        } else return;
      }
      state.modalDirty = true;
      const scrollTop = dialog.scrollTop; renderProductDialog(); dialog.scrollTop = scrollTop;
      const focusTarget = action === "move" ? dialog.querySelector(`[data-variant-photo-action="move"][data-variant-index="${index}"][data-photo-index="${Number(button.dataset.photoIndex) + Number(button.dataset.direction)}"][data-direction="${-Number(button.dataset.direction)}"]`) : dialog.querySelector(`[data-upload="variant-gallery"][data-variant-upload="${index}"]`);
      focusTarget?.focus({ preventScroll: true });
    } catch (error) { toast(error.message, true); }
  }
  function renderProductDialog() {
    const product = state.editProduct;
    dialog.innerHTML = `<form data-form="product"><header class="dialog-head"><h2 id="editor-title">${state.productExists ? "상품 수정" : "상품 등록"}</h2><button type="button" class="btn subtle" data-action="close-dialog" aria-label="편집 닫기">✕</button></header><div class="dialog-body field-grid"><div class="field-row"><label class="field">상품명<input name="name" value="${esc(product.name)}" maxlength="160" required></label><label class="field">상품 코드<input name="id" value="${esc(product.id)}" pattern="[a-z0-9][a-z0-9-]*" maxlength="80" ${state.productExists ? "readonly" : "required"}><small>영문 소문자·숫자·하이픈, 등록 후 변경 불가</small></label></div><div class="field-row"><label class="field">카테고리<select name="category">${Object.entries(categories).map(([value, label]) => `<option value="${value}" ${product.category === value ? "selected" : ""}>${label}</option>`).join("")}</select></label><label class="field">노출 상태<select name="status"><option value="draft" ${product.status === "draft" ? "selected" : ""}>숨김 · 준비 중</option><option value="active" ${product.status === "active" ? "selected" : ""}>쇼핑몰에 노출</option></select></label></div>${productTaxonomy(product)}<label class="field">상품 설명<textarea name="description" maxlength="3000">${esc(product.description)}</textarea></label><div class="field-row"><label class="field">목록 판매가 (자동)<input type="number" name="price" value="${Number.isFinite(product.price) ? product.price : ""}" readonly placeholder="옵션 가격 입력 후 자동 계산"><small>판매 중인 옵션의 최저가로 표시돼요. 아래에서 옵션별 가격을 입력하세요.</small></label><label class="field">상품 표시 태그<input name="badge" value="${esc(product.badge || "")}" maxlength="30" placeholder="예: 26FW"></label></div><label class="field">대표 이미지 경로<input name="image" value="${esc(product.image)}" required><small>기존 assets 경로 또는 아래에서 업로드한 이미지를 사용해요.</small></label><div class="image-upload"><img id="product-image-preview" src="${esc(safeImage(product.image))}" alt="대표 이미지 미리보기"><label class="field">대표 이미지 업로드<input type="file" accept="image/jpeg,image/png,image/webp" data-upload="product"><small>JPG·PNG·WebP, 5MB 이하</small></label></div><hr class="divider"><section><div class="card-header"><div><h3>판매 옵션과 재고</h3><p class="help">사이즈·색상 조합별로 등록하세요. 사용한 옵션은 삭제 대신 비활성화돼요.</p></div><button type="button" class="btn small" data-action="add-variant">+ 옵션 추가</button></div><div id="variant-list">${product.variants.map((variant, index) => `<div class="variant-row" data-variant-index="${index}"><label class="field">옵션명<input name="variant-name-${index}" value="${esc(variant.name)}" maxlength="150" required></label><label class="field">가격 (원)<input type="number" name="variant-price-${index}" value="${Number.isFinite(variant.price) ? variant.price : ""}" min="1" max="10000000" step="1" placeholder="미정"></label><label class="field">재고<input type="number" name="variant-stock-${index}" value="${variant.stock || 0}" min="0" max="1000000" step="1" required></label><label class="check"><input type="checkbox" name="variant-active-${index}" ${variant.active !== false ? "checked" : ""}>판매</label><button type="button" class="btn icon" data-disable-variant="${index}" aria-label="옵션 ${index + 1} 비활성화">−</button>${variantImageControls(product, variant, index)}</div>`).join("")}</div></section><section class="common-product-photos"><h3>공통 상품 사진</h3><p class="help">옵션을 선택하기 전이나 전용 사진이 없는 옵션에 보여주는 사진이에요. 그린·네이비처럼 색상별 사진은 위의 각 옵션 안에 메인사진·서브사진으로 등록해 주세요.</p>${imageRows(product.gallery || [], "gallery")}</section>${detailEditor(product)}<p class="form-error" role="alert"></p></div><footer class="dialog-foot"><button type="button" class="btn" data-action="close-dialog">닫기</button><button class="btn primary" type="submit">상품 저장</button></footer></form>`;
    displayDetailPreview();
  }
  function detailEditor(product) {
    return `<section class="detail-editor"><div class="card-header"><div><h3>상품 상세페이지</h3><p class="help">상세 이미지를 이어 붙이거나, 전달받은 HTML 파일을 등록할 수 있어요.</p></div><span class="badge">저장 후 상품에 반영</span></div><fieldset class="detail-mode"><legend class="visually-hidden">상세페이지 표시 방식</legend><label class="check"><input type="radio" name="detailMode" value="images" ${state.detailMode === "images" ? "checked" : ""}>이미지 상세</label><label class="check"><input type="radio" name="detailMode" value="html" ${state.detailMode === "html" ? "checked" : ""}>HTML 상세</label></fieldset>${state.detailMode === "images" ? `<p class="help">아래 이미지를 순서대로 표시해요. HTML로 전환해도 이 이미지 목록은 보관돼요.</p>${imageRows(product.detailImages || [], "detailImages")}` : `<div class="detail-import-grid"><label class="field detail-upload"><b>1. HTML 파일 선택</b><input type="file" accept=".html,.htm,text/html" data-detail-file><small>HTML·HTM, 500KB 이하. 본문을 아래에서 직접 수정할 수도 있어요.</small></label><label class="field detail-upload"><b>2. 함께 받은 이미지 선택</b><input type="file" accept="image/jpeg,image/png,image/webp" multiple data-detail-images><small>JPG·PNG·WebP, 각 5MB 이하. HTML에 적힌 파일명과 연결해요.</small></label></div><details class="detail-folder-help"><summary>이미지가 여러 폴더에 나뉘어 있나요?</summary><label class="field">이미지 폴더 선택<input type="file" webkitdirectory multiple data-detail-images><small>폴더 안의 이미지 파일만 업로드해요. 같은 이름의 파일은 폴더 경로로 구분해요.</small></label></details><p class="help" id="detail-upload-state" role="status">${state.detailFiles.length ? `${state.detailFiles.length}개 이미지 연결 준비 완료` : "외부 주소나 내 컴퓨터 경로의 이미지는 파일을 함께 올려 주세요."}</p><label class="field">HTML 본문<textarea name="detailHtml" class="html-source" spellcheck="false" maxlength="500000" placeholder="HTML 파일을 선택하거나 내용을 붙여 넣으세요.">${esc(product.detailHtml || "")}</textarea></label><div class="actions detail-actions"><button type="button" class="btn accent" data-action="preview-detail">상세페이지 미리보기</button><button type="button" class="btn subtle" data-action="clear-detail">HTML 지우고 이미지 상세 사용</button></div><p class="help">설명·이미지·기본 서식만 반영돼요. 스크립트, 입력 폼, 외부 스타일은 실행되지 않아요.</p><div id="detail-validation" aria-live="polite"></div><div id="detail-preview-area"></div>`}</section>`;
  }
  function displayDetailPreview() {
    const area = dialog.querySelector("#detail-preview-area"), validation = dialog.querySelector("#detail-validation");
    if (!area || !validation) return;
    const preview = state.detailPreview;
    if (!preview) { area.innerHTML = ""; validation.innerHTML = '<p class="help">미리보기를 눌러 실제로 표시될 내용과 이미지 연결을 확인해 주세요.</p>'; return; }
    validation.innerHTML = `${preview.missingImages.length ? `<div class="notice error"><strong>이미지 ${preview.missingImages.length}개가 연결되지 않았어요.</strong><p>해당 이미지 파일을 올리거나 HTML에서 경로를 수정해 주세요.</p><ul>${preview.missingImages.map((path) => `<li><code>${esc(path)}</code></li>`).join("")}</ul></div>` : '<p class="notice success">이미지 연결을 확인했어요. 상품 저장을 누르면 반영돼요.</p>'}${preview.warnings.length ? `<details class="detail-warnings"><summary>HTML 정리 안내 ${preview.warnings.length}건</summary><ul>${preview.warnings.map((warning) => `<li>${esc(warning)}</li>`).join("")}</ul></details>` : ""}`;
    area.innerHTML = '<div class="detail-preview-heading"><b>상품 상세 미리보기</b><span class="small muted">안쪽으로 스크롤해서 전체 내용을 확인하세요</span></div><iframe class="detail-frame" title="저장할 상품 상세페이지 미리보기" sandbox="allow-same-origin" referrerpolicy="no-referrer"></iframe>';
    const frame = area.querySelector("iframe");
    frame.srcdoc = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${esc(location.origin)}; style-src 'unsafe-inline'; font-src 'none'; form-action 'none'; base-uri 'none'"><style>body{margin:0;font:16px/1.7 Arial,"Malgun Gothic",sans-serif;color:#333530;overflow-wrap:anywhere}img{display:block;max-width:100%!important;height:auto!important;margin-left:auto;margin-right:auto}table{max-width:100%;border-collapse:collapse}*{box-sizing:border-box;max-width:100%}figure{margin:0}td,th{overflow-wrap:anywhere}</style></head><body>${preview.html}</body></html>`;
  }
  function assetPath(value) { try { return decodeURIComponent(String(value).split(/[?#]/)[0]).replaceAll("\\", "/").replace(/^\.\//, ""); } catch { return String(value); } }
  function matchDetailAsset(path) {
    const clean = assetPath(path), local = state.detailFiles.filter((file) => file.paths.includes(clean));
    if (local.length === 1) return local[0].url;
    if (clean.includes("/") && !/^[a-z]+:/i.test(clean)) { const suffix = state.detailFiles.filter((file) => file.paths.some((candidate) => candidate.endsWith(`/${clean}`))); if (suffix.length === 1) return suffix[0].url; }
    const tail = clean.split("/").pop(), matches = state.detailFiles.filter((file) => file.name === tail);
    return matches.length === 1 ? matches[0].url : null;
  }
  async function previewDetail() {
    readProductForm();
    const html = state.editProduct.detailHtml || "";
    if (new TextEncoder().encode(html).length > 500000) throw new Error("HTML 본문은 500KB 이하로 올려 주세요.");
    let result = await api("/admin/detail-html/preview", { method: "POST", body: { html, assets: state.detailAssets } });
    const missing = Array.isArray(result.missingImages) ? result.missingImages : [];
    let mapped = false;
    for (const path of missing) { const match = matchDetailAsset(path); if (match) { state.detailAssets[path] = match; mapped = true; } }
    if (mapped) result = await api("/admin/detail-html/preview", { method: "POST", body: { html, assets: state.detailAssets } });
    if (dialog.querySelector('[name="detailHtml"]')?.value !== html) throw new Error("미리보기 중 HTML 내용이 바뀌었어요. 다시 확인해 주세요.");
    if (typeof result.html !== "string") throw new Error("상세페이지 미리보기 응답을 확인하지 못했어요.");
    state.detailPreview = { html: result.html, warnings: Array.isArray(result.warnings) ? result.warnings : [], missingImages: Array.isArray(result.missingImages) ? result.missingImages : [] };
    displayDetailPreview(); return state.detailPreview;
  }
  async function readDetailFile(input) {
    if (state.detailBusy || state.productSaving) { toast("진행 중인 파일 처리와 상품 저장이 끝난 뒤 선택해 주세요.", true); input.value = ""; return; }
    const file = input.files?.[0]; if (!file) return;
    input.disabled = true; state.detailBusy = true;
    try {
      if (!/\.html?$/i.test(file.name) || file.size > 500000) throw new Error("500KB 이하의 HTML·HTM 파일을 선택해 주세요.");
      const bytes = await file.arrayBuffer(), prefix = new TextDecoder().decode(bytes.slice(0, 1500));
      const encoding = /charset\s*=\s*["']?(?:euc-kr|ks_c_5601-1987|windows-949)/i.test(prefix) ? "euc-kr" : "utf-8";
      readProductForm(); state.editProduct.detailHtml = new TextDecoder(encoding).decode(bytes); state.detailPreview = null; state.modalDirty = true;
      const field = dialog.querySelector('[name="detailHtml"]'); if (field) field.value = state.editProduct.detailHtml;
      await previewDetail(); toast("HTML을 불러왔어요. 미리보기를 확인한 뒤 상품을 저장해 주세요.");
    } catch (error) { toast(error.message, true); } finally { input.disabled = false; input.value = ""; state.detailBusy = false; }
  }
  async function uploadDetailImages(input) {
    if (state.detailBusy || state.productSaving) { toast("진행 중인 파일 처리와 상품 저장이 끝난 뒤 선택해 주세요.", true); input.value = ""; return; }
    const files = [...input.files].filter((file) => /\.(jpe?g|png|webp)$/i.test(file.name)); if (!files.length) { toast("JPG·PNG·WebP 이미지 파일을 선택해 주세요.", true); return; }
    if (state.detailFiles.length + files.length > 100) { toast("HTML 한 개에 이미지는 최대 100개까지 연결할 수 있어요.", true); return; }
    input.disabled = true; state.detailBusy = true; let uploadedCount = 0;
    const status = dialog.querySelector("#detail-upload-state");
    try {
      for (const file of files) {
        if (file.size > 5 * 1024 * 1024) throw new Error(`${file.name}: 이미지는 5MB 이하로 올려 주세요.`);
        if (status) status.textContent = `이미지 업로드 중 ${uploadedCount + 1} / ${files.length} — ${file.name}`;
        const data = new FormData(); data.append("file", file); const uploaded = await api("/admin/media", { method: "POST", body: data });
        if (!/^\/api\/media\/[a-zA-Z0-9_.-]+$/.test(uploaded.url)) throw new Error("업로드 경로를 확인하지 못했어요.");
        const relative = assetPath(file.webkitRelativePath || file.name), paths = [...new Set([relative, relative.split("/").slice(1).join("/")].filter(Boolean))];
        state.detailFiles = state.detailFiles.filter((entry) => entry.paths[0] !== relative); state.detailFiles.push({ name: file.name, paths, url: uploaded.url }); uploadedCount++; state.modalDirty = true;
      }
      await previewDetail(); toast(`${uploadedCount}개 이미지를 올렸어요. 미리보기 확인 후 저장해 주세요.`);
    } catch (error) { toast(error.message, true); } finally { input.disabled = false; input.value = ""; state.detailBusy = false; if (status) status.textContent = `${state.detailFiles.length}개 이미지 연결 준비 완료`; }
  }
  function productTaxonomy(product) {
    return `<section class="field-grid"><div class="field-row"><label class="field">컬렉션<input name="collection" value="${esc(product.collection || "")}" maxlength="80" placeholder="예: 26FW"><small>26FW는 신상품 컬렉션에 연결돼요.</small></label><label class="field">베스트 노출 순위<input type="number" name="bestRank" value="${Number.isInteger(product.bestRank) ? product.bestRank : ""}" min="1" max="999" step="1" placeholder="비워 두면 일반 상품"><small>작은 숫자가 먼저 표시돼요.</small></label></div>${[["materialTags", "소재 분류", [["cotton", "순면"], ["microfiber", "극세사"], ["cooling", "냉감"]]], ["seasons", "계절 분류", [["all", "사계절"], ["spring", "봄"], ["summer", "여름"], ["autumn", "가을"], ["winter", "겨울"]]], ["channels", "판매 채널", [["online", "온라인"], ["homeshopping", "홈쇼핑"]]]].map(([key, label, choices]) => `<fieldset class="taxonomy-group"><legend>${label}</legend><div class="actions">${choices.map(([value, name]) => `<label class="check"><input type="checkbox" name="${key}" value="${value}" ${(product[key] || []).includes(value) ? "checked" : ""}>${name}</label>`).join("")}</div></fieldset>`).join("")}</section>`;
  }
  function readProductForm() {
    const form = dialog.querySelector('[data-form="product"]'); if (!form) return state.editProduct;
    const values = new FormData(form); const product = state.editProduct;
    for (const key of ["id", "name", "category", "description", "image", "status", "badge", "collection"]) product[key] = String(values.get(key) || "").trim();
    if (form.elements.namedItem("detailHtml")) product.detailHtml = String(values.get("detailHtml") || "");
    for (const key of ["materialTags", "seasons", "channels"]) product[key] = values.getAll(key);
    product.bestRank = values.get("bestRank") === "" ? null : Number(values.get("bestRank"));
    product.categories = [...new Set([product.category, ...(product.categories || []).filter((value) => value !== state.products.find((item) => item.id === product.id)?.category)])];
    product.price = values.get("price") === "" ? null : Number(values.get("price"));
    product.variants = product.variants.map((variant, index) => ({ ...variant, id: variant.id || (product.id ? `${product.id}-v-${crypto.randomUUID().slice(0, 8)}` : ""), name: String(values.get(`variant-name-${index}`) || "").trim(), price: values.get(`variant-price-${index}`) === "" ? null : Number(values.get(`variant-price-${index}`)), stock: Number(values.get(`variant-stock-${index}`)), active: values.has(`variant-active-${index}`), image: String(values.get(`variant-image-${index}`) || "").trim() || null, gallery: (variant.gallery || []).map((photo, photoIndex) => ({ ...photo, alt: values.has(`variant-gallery-alt-${index}-${photoIndex}`) ? String(values.get(`variant-gallery-alt-${index}-${photoIndex}`)).trim() : photo.alt || "" })) }));
    form.querySelectorAll("[data-image-list]").forEach((input) => { product[input.dataset.imageList][Number(input.dataset.index)].src = input.value.trim(); });
    return product;
  }
  function openOrder(id) {
    const order = state.orders.find((item) => item.id === id); if (!order) return; state.editOrder = order; state.modalDirty = false;
    const shipping = order.shipping || {}, editable = ["test_paid", "paid", "shipped"].includes(order.status) && order.payment?.status !== "review", providerOrder = ["live", "toss_test"].includes(order.paymentMode), refundable = providerOrder && order.status === "paid" && order.payment?.status !== "review";
    dialog.innerHTML = `<form data-form="order"><header class="dialog-head"><div><p class="eyebrow" style="margin-bottom:4px">${order.paymentMode === "live" ? "ORDER MANAGEMENT" : "TEST ORDER"}</p><h2 id="editor-title">${esc(order.number)}</h2></div><button type="button" class="btn subtle" data-action="close-dialog" aria-label="주문 상세 닫기">✕</button></header><div class="dialog-body"><div class="actions">${paymentBadge(order)}<span class="badge">${esc(orderNames[order.status] || order.status)}</span><span class="muted small">${date(order.createdAt)}</span></div>${order.payment?.status === "review" ? '<div class="notice error"><strong>결제 수동 확인이 필요한 주문이에요.</strong><p>PG 내역과 배송 상태를 대조해 주세요. 확인이 끝나기 전에는 다음 배송 단계로 처리할 수 없어요.</p></div>' : ""}${["payment_review", "cancellation_pending", "awaiting_payment"].includes(order.status) ? '<div class="notice">결제 확인 전에는 배송을 시작할 수 없어요. 아래에서 PG의 현재 처리 상태를 다시 확인해 주세요.</div>' : ""}<div class="order-items">${order.items.map((item) => `<div class="order-item"><img src="${esc(safeImage(item.image))}" alt=""><div class="info"><strong>${esc(item.name)}</strong><small>${esc(item.variantName)} · ${item.quantity}개</small></div><b class="small">${won(item.unitPrice * item.quantity)}</b></div>`).join("")}</div><div class="order-detail-grid"><section><h3>배송 정보</h3><dl class="kv"><dt>수령인</dt><dd>${esc(shipping.name)}</dd><dt>연락처</dt><dd>${esc(shipping.phone)}</dd><dt>주소</dt><dd>(${esc(shipping.postcode)}) ${esc(shipping.address)} ${esc(shipping.addressDetail)}</dd><dt>배송 요청</dt><dd>${esc(shipping.memo || "없음")}</dd></dl></section><section><h3>주문 금액</h3><dl class="kv"><dt>상품 금액</dt><dd>${won(order.subtotal)}</dd><dt>배송비</dt><dd>${won(order.shippingFee)}</dd><dt>합계</dt><dd><strong>${won(order.total)}</strong></dd><dt>결제 구분</dt><dd>${order.paymentMode === "live" ? "실결제" : "실제 출금 없는 테스트"}</dd></dl></section></div><hr class="divider">${editable ? `<section class="field-grid"><h3>배송 처리</h3><label class="field">변경할 상태<select name="status">${order.status === "shipped" ? '<option value="delivered">배송 완료</option>' : '<option value="shipped">배송 시작</option>'}${order.status === "test_paid" ? '<option value="cancelled">테스트 주문 취소 · 재고 복구</option>' : ""}</select></label><div class="field-row"><label class="field">택배사<input name="carrier" maxlength="60" value="${esc(order.tracking?.carrier || "")}" placeholder="예: CJ대한통운"></label><label class="field">송장번호<input name="trackingNumber" maxlength="80" value="${esc(order.tracking?.number || "")}" placeholder="운송장 번호"></label></div><p class="help">배송 시작에는 택배사와 송장번호가 필요해요. 배송 시작 이후의 반품·환불은 별도 고객 상담으로 처리해 주세요.</p></section>` : '<p class="muted">현재 상태에서 배송 정보를 변경할 수 없어요.</p>'}${refundable ? `<section class="refund-section"><h3>결제 취소 · 전액 환불</h3><p class="help">${order.paymentMode === "live" ? "실제 결제 " : "PG 테스트 결제 "}${won(order.total)} 전액을 취소해요. 부분 환불은 이 화면에서 지원하지 않아요.</p><label class="field">취소 사유<input name="refundReason" maxlength="200" placeholder="예: 고객 요청으로 배송 전 취소"></label><button type="button" class="btn danger" data-action="refund-order">${order.paymentMode === "live" ? "전액 환불 요청" : "테스트 결제 취소"}</button></section>` : ""}${providerOrder ? '<section class="reconcile-section"><div><h3>PG 처리 상태 확인</h3><p class="help">응답이 끊겼거나 결제 상태가 맞지 않을 때 최신 승인·취소 내역을 확인해요.</p></div><button type="button" class="btn" data-action="reconcile-order">결제 상태 다시 확인</button></section>' : ""}<p class="form-error" role="alert"></p></div><footer class="dialog-foot"><button type="button" class="btn" data-action="close-dialog">닫기</button>${editable ? '<button type="submit" class="btn primary">주문 상태 저장</button>' : ""}</footer></form>`;
    if (!dialog.open) dialog.showModal();
  }
  async function refreshEditedOrder(result) {
    if (!result.order?.id) throw new Error("주문 처리 결과를 확인하지 못했어요. 결제 상태를 다시 확인해 주세요.");
    const index = state.orders.findIndex((order) => order.id === result.order.id); if (index >= 0) state.orders[index] = result.order;
    if (document.querySelector("#orders-table")) orderRows();
    openOrder(result.order.id);
  }
  function normalizeContent() {
    const content = state.content; content.site ||= {}; content.settings ||= {}; content.site.hero ||= { intervalMs: 6500, slides: [] }; content.site.hero.slides ||= []; content.site.homeCopy ||= {}; content.settings.theme ||= { background: "#faf9f6", text: "#333530", accent: "#626957" }; content.settings.sectionOrder ||= Object.keys(sections); content.settings.hiddenSections ||= []; content.settings.businessInfo ||= {};
  }
  function renderContentPage() { if (state.page === "banners") renderBanners(); else if (state.page === "design") renderDesign(); else renderSettings(); }
  function renderBanners() {
    const hero = state.content.site.hero;
    document.querySelector("#admin-main").innerHTML = pageHead("배너 관리", "사진을 교체하고 노출 순서와 연결 상품을 정하세요.", '<a class="btn" href="index.html" target="_blank" rel="noopener">게시된 홈 보기 ↗</a><button class="btn primary" data-action="add-banner">+ 배너 추가</button>') + `<div class="card"><div class="field-row"><label class="field">자동 전환 간격 (초)<input type="number" min="5" max="20" step=".5" value="${(hero.intervalMs || 6500) / 1000}" data-content="interval"><small>마우스를 올리거나 조작 중이면 자동 이동이 멈춰요.</small></label><div><span class="badge">이미지 권장 비율 3:4</span><p class="help">900×1200 또는 1200×1600px 권장. 사진을 업로드한 뒤 ‘변경사항 저장’을 눌러야 홈에 반영돼요.</p></div></div></div><div class="banner-list">${hero.slides.map((slide, index) => `<article class="banner-row" data-banner-row="${index}"><img class="banner-thumb" src="${esc(safeImage(slide.image))}" alt="${esc(slide.alt || "배너 미리보기")}"><div class="field-grid"><div class="field-row"><label class="field">관리용 제목<input data-banner-field="title" data-index="${index}" value="${esc(slide.title || "")}" maxlength="160"></label><label class="field">연결 상품<select data-banner-field="productId" data-index="${index}"><option value="">상품 선택</option>${state.products.map((product) => `<option value="${esc(product.id)}" ${slide.productId === product.id ? "selected" : ""}>${esc(product.name)}</option>`).join("")}</select></label></div><div class="field-row"><label class="field">이미지 설명<input data-banner-field="alt" data-index="${index}" value="${esc(slide.alt || "")}" maxlength="300"><small>화면을 읽는 도구가 사용하는 사진 설명이에요.</small></label><label class="field">사진 경로<input data-banner-field="image" data-index="${index}" value="${esc(slide.image || "")}" maxlength="500"></label></div><div class="actions"><button class="btn small" type="button" data-upload-banner="${index}">사진 업로드</button><input type="file" accept="image/jpeg,image/png,image/webp" data-upload="banner" data-index="${index}" hidden><label class="check"><input type="checkbox" data-banner-field="enabled" data-index="${index}" ${slide.enabled !== false ? "checked" : ""}>홈에 노출</label></div></div><div class="banner-controls"><button class="btn icon small" data-move-banner="${index}" data-direction="-1" ${index === 0 ? "disabled" : ""} aria-label="배너 ${index + 1} 위로">↑</button><button class="btn icon small" data-move-banner="${index}" data-direction="1" ${index === hero.slides.length - 1 ? "disabled" : ""} aria-label="배너 ${index + 1} 아래로">↓</button><button class="btn icon small danger" data-remove-banner="${index}" aria-label="배너 ${index + 1} 삭제">×</button></div></article>`).join("") || '<div class="card empty">배너를 추가해 주세요.</div>'}</div><div style="height:22px"></div>${saveDock()}`;
  }
  const copyFields = [["seasonTitle", "가을·겨울 추천 제목", "가을·겨울, 더 포근한 일상"], ["seasonDescription", "가을·겨울 추천 설명", "구스 이불부터 담요와 소파패드까지."], ["categoryTitle", "품목별 제목", "품목별로 만나보세요"], ["seriesTitle", "시리즈 제목", "공간마다 다른 포근함"], ["seriesDescription", "시리즈 설명", "장면으로 만나고, 취향에 맞게 골라보세요."], ["winterTitle", "겨울 상품 제목", "겨울 극세사 모아보기"], ["winterDescription", "겨울 상품 설명", "이불, 담요, 패드로 완성하는 따뜻한 일상."], ["storyTitle", "브랜드 스토리 제목", "편안함을 누구나 일상으로."], ["storyBody", "브랜드 스토리 본문", "루나앤슬립은 합리적인 가격으로 일상 속 편안한 잠과 휴식을 제안합니다."]];
  function renderDesign() {
    const { settings, site } = state.content;
    document.querySelector("#admin-main").innerHTML = pageHead("디자인·문구", "브랜드 색상, 홈 문구와 섹션 순서를 관리하세요.") + `<div class="split"><div><section class="card"><h2>브랜드 색상</h2><p class="help">미리보기에서 확인하고 저장하면 쇼핑몰에 반영돼요.</p><div class="color-fields">${[["background", "기본 배경", "#faf9f6"], ["text", "글자·버튼", "#333530"], ["accent", "포인트", "#626957"]].map(([key, label, fallback]) => `<label class="color-field"><input type="color" data-theme="${key}" value="${/^#[0-9a-f]{6}$/i.test(settings.theme[key]) ? settings.theme[key] : fallback}" aria-label="${label}"><span>${label}</span></label>`).join("")}</div><div class="design-preview" id="design-preview"><div class="preview-benefit">루나앤슬립 · 일상 속 편안함</div><div class="preview-brand">LUNA AND SLEEP</div><div class="preview-photos">${site.hero.slides.filter((slide) => slide.enabled !== false).slice(0, 3).map((slide) => `<img src="${esc(safeImage(slide.image))}" alt="">`).join("")}</div><div class="preview-copy"><h3 id="preview-title">${esc(site.homeCopy.seasonTitle || copyFields[0][2])}</h3><p id="preview-description">${esc(site.homeCopy.seasonDescription || copyFields[1][2])}</p></div></div><p class="preview-tag">색상·문구 미리보기 · 저장 전에는 공개 사이트가 바뀌지 않아요.</p></section><section class="card"><h2>홈 화면 문구</h2><div class="field-grid" style="margin-top:22px">${copyFields.map(([key, label, fallback]) => `<label class="field">${label}${key === "storyBody" ? `<textarea data-copy="${key}" maxlength="1000">${esc(site.homeCopy[key] || fallback)}</textarea>` : `<input data-copy="${key}" value="${esc(site.homeCopy[key] || fallback)}" maxlength="300">`}</label>`).join("")}</div></section></div><div><section class="card"><h2>섹션 순서와 노출</h2><p class="help">체크를 해제하면 해당 구역이 홈에서 숨겨져요.</p><div class="section-list">${settings.sectionOrder.map((key, index) => `<div class="section-row"><label class="check"><input type="checkbox" data-section-visible="${key}" ${settings.hiddenSections.includes(key) ? "" : "checked"}>${sections[key] || esc(key)}</label><div class="actions"><button class="btn icon small" data-move-section="${index}" data-direction="-1" ${index === 0 ? "disabled" : ""} aria-label="${sections[key]} 위로">↑</button><button class="btn icon small" data-move-section="${index}" data-direction="1" ${index === settings.sectionOrder.length - 1 ? "disabled" : ""} aria-label="${sections[key]} 아래로">↓</button></div></div>`).join("")}</div></section><section class="card"><h2>수정 범위</h2><p class="help">색상·문구·배너·섹션 순서를 직접 바꿀 수 있어요. 레이아웃 구조나 새로운 기능 추가는 코드 수정으로 관리해요.</p><a href="index.html" target="_blank" rel="noopener" class="btn" style="margin-top:18px">게시된 홈 보기 ↗</a></section></div></div>${saveDock()}`; updatePreview();
  }
  function updatePreview() { const preview = document.querySelector("#design-preview"); if (!preview) return; Object.entries(state.content.settings.theme).forEach(([key, value]) => { if (/^#[0-9a-f]{6}$/i.test(value)) preview.style.setProperty(`--preview-${key === "background" ? "bg" : key}`, value); }); document.querySelector("#preview-title").textContent = state.content.site.homeCopy.seasonTitle || copyFields[0][2]; document.querySelector("#preview-description").textContent = state.content.site.homeCopy.seasonDescription || copyFields[1][2]; }
  function contentBackupCard() {
    return `<section class="card content-backup"><h2>콘텐츠 백업</h2><p class="help">현재 저장된 상품·상세 HTML·배너·상점 설정과 사용 중인 업로드 이미지를 ZIP 파일로 받아요.</p><ul class="backup-scope"><li>회원 정보·주문·결제 정보·인증 키는 포함하지 않아요.</li><li>웹사이트 코드와 기본 상품 사진은 GitHub에서 별도로 보관해주세요.</li><li>서버 이전 때 보관할 자료예요. 새 서버가 준비되면 별도 이전 도구로 최신 저장 내용을 옮길 수 있어요.</li></ul><p class="help">수정 중인 내용은 먼저 저장해주세요. 업로드 이미지가 24MB를 넘으면 별도 이전이 필요해요.</p><button type="button" class="btn" data-action="export-content" ${state.backupBusy ? 'disabled aria-busy="true"' : ''}>${state.backupBusy ? "백업 파일 준비 중…" : "콘텐츠 백업 다운로드"}</button><p class="backup-status ${state.backupError ? 'error' : ''}" role="status">${esc(state.backupMessage)}</p></section>`;
  }
  function updateBackupStatus() {
    document.querySelectorAll('[data-action="export-content"]').forEach((button) => { button.disabled = state.backupBusy; button.setAttribute("aria-busy", String(state.backupBusy)); button.textContent = state.backupBusy ? "백업 파일 준비 중…" : "콘텐츠 백업 다운로드"; });
    const status = document.querySelector(".backup-status"); if (status) { status.textContent = state.backupMessage; status.classList.toggle("error", state.backupError); }
  }
  async function downloadContentBackup() {
    if (state.backupBusy) return;
    if (state.dirty || state.modalDirty) { state.backupMessage = "수정 중인 내용을 먼저 저장한 뒤 백업해주세요."; state.backupError = true; updateBackupStatus(); return; }
    state.backupBusy = true; state.backupError = false; state.backupMessage = "저장된 콘텐츠와 이미지를 모으고 있어요. 잠시 기다려주세요."; updateBackupStatus();
    const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 90000);
    try {
      const response = await fetch("/api/admin/content-export", { credentials: "same-origin", cache: "no-store", headers: { "Accept": "application/zip", "X-Luna-Request": "1" }, signal: controller.signal });
      if (!response.ok) {
        let data; try { data = await response.json(); } catch { throw new Error("백업 파일을 만들지 못했어요. 잠시 후 다시 시도해주세요."); }
        const error = new Error(data.error?.message || "콘텐츠 백업을 완료하지 못했어요."); error.code = data.error?.code; error.status = response.status; throw error;
      }
      if (!response.headers.get("content-type")?.startsWith("application/zip") || !response.body) throw new Error("백업 응답 형식을 확인하지 못했어요.");
      const limit = 32 * 1024 * 1024;
      if (Number(response.headers.get("content-length") || 0) > limit) { await response.body.cancel(); throw new Error("백업 파일이 너무 커요. 별도 데이터 이전 작업이 필요해요."); }
      const reader = response.body.getReader(), chunks = []; let size = 0;
      try {
        for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > limit) { await reader.cancel(); throw new Error("백업 파일이 너무 커요. 별도 데이터 이전 작업이 필요해요."); } chunks.push(value); }
      } finally { reader.releaseLock(); }
      if (!size) throw new Error("백업 파일이 비어 있어요. 다시 시도해주세요.");
      const givenName = response.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1];
      const filename = /^luna-content-backup-[a-zA-Z0-9_-]+\.zip$/.test(givenName || "") ? givenName : `luna-content-backup-${new Date().toISOString().slice(0, 10)}.zip`;
      const url = URL.createObjectURL(new Blob(chunks, { type: "application/zip" }));
      const link = document.createElement("a"); link.href = url; link.download = filename; link.hidden = true; document.body.append(link);
      try { link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); }
      state.backupMessage = `백업 파일을 만들었어요 (${(size / 1024 / 1024).toFixed(1)}MB). 브라우저 다운로드 목록에서 확인해주세요.`;
    } catch (error) {
      if (error.code === "PASSWORD_CHANGE_REQUIRED") { passwordChangeView(); return; }
      if (error.status === 401) { authView(true, "로그인이 만료됐어요. 다시 로그인한 뒤 백업해주세요."); return; }
      state.backupError = true; state.backupMessage = error.name === "AbortError" ? "백업 준비 시간이 길어졌어요. 잠시 후 다시 시도해주세요." : error.message;
    } finally { clearTimeout(timeout); state.backupBusy = false; updateBackupStatus(); }
  }
  function renderSettings() {
    const settings = state.content.settings; const info = settings.businessInfo;
    document.querySelector("#admin-main").innerHTML = pageHead("상점 설정", "배송 기준과 판매자 표시 정보를 관리하세요.") + `<div class="split"><div><section class="card"><h2>상점·배송</h2><div class="field-grid" style="margin-top:24px"><label class="field">상점 이름<input data-setting="storeName" value="${esc(settings.storeName || "루나앤슬립")}" maxlength="100"></label><div class="field-row"><label class="field">기본 배송비 (원)<input type="number" data-setting="shippingFee" value="${settings.shippingFee ?? 3000}" min="0" max="100000" step="1"></label><label class="field">무료배송 기준 (원)<input type="number" data-setting="freeShippingThreshold" value="${settings.freeShippingThreshold ?? 50000}" min="0" max="10000000" step="1"><small>0은 무료배송 기준을 사용하지 않는다는 뜻이에요. 항상 무료로 하려면 기본 배송비를 0으로 설정하세요.</small></label></div></div></section><section class="card"><h2>판매자 표시 정보</h2><p class="help">사업자에게 확인된 내용만 입력해 주세요.</p><div class="field-grid" style="margin-top:24px">${[["companyName", "사업자 상호"], ["representative", "대표자"], ["businessNumber", "사업자등록번호"], ["onlineSalesNumber", "통신판매업 신고번호"], ["address", "사업장 주소"], ["phone", "고객센터 전화"], ["email", "고객센터 이메일"]].map(([key, label]) => `<label class="field">${label}<input data-business="${key}" value="${esc(info[key] || "")}" maxlength="${key === "address" ? 300 : 160}" ${key === "email" ? 'type="email"' : ""}></label>`).join("")}</div></section><section class="card"><h2>이용약관·개인정보·교환 및 환불 안내</h2><p class="help">업체가 확인한 최종 문구를 입력해 주세요. 일반 텍스트로 표시되며 HTML은 실행되지 않아요. 저장하면 해당 안내 페이지에 반영돼요.</p><div class="field-grid policy-fields">${[["terms", "이용약관"], ["privacyPolicy", "개인정보 처리방침"], ["refundPolicy", "교환·반품·환불 안내"]].map(([key, label]) => `<label class="field">${label}<textarea data-setting="${key}" maxlength="20000" placeholder="업체에서 확인한 ${label} 내용을 입력하세요.">${esc(settings[key] || "")}</textarea><small>최대 20,000자 · 내용을 비우면 운영 준비 안내가 표시돼요.</small></label>`).join("")}</div></section></div><div>${paymentStatusCard()}${contentBackupCard()}<section class="card"><h2>내 비밀번호 변경</h2><form data-form="password" class="field-grid" style="margin-top:22px"><label class="field">현재 비밀번호<input type="password" name="currentPassword" autocomplete="current-password" required></label><label class="field">새 비밀번호<input type="password" name="newPassword" autocomplete="new-password" minlength="10" maxlength="128" required></label><p class="help">변경하면 모든 기기에서 로그아웃돼요.</p><p class="form-error" role="alert"></p><button class="btn" type="submit">비밀번호 변경</button></form></section></div></div>${saveDock()}`;
  }
  function renderInquiries() { document.querySelector("#admin-main").innerHTML = pageHead("고객 문의", "회원이 남긴 문의를 확인하고 답변하세요.", '<button class="btn" data-action="refresh">새로고침</button>') + `<div class="table-wrap"><table><thead><tr><th>접수 시간</th><th>고객</th><th>제목</th><th>상태</th><th></th></tr></thead><tbody>${state.inquiries.map((inquiry) => `<tr><td>${date(inquiry.createdAt)}</td><td>${esc(inquiry.userName)}<br><span class="muted">${esc(inquiry.userEmail)}</span></td><td>${esc(inquiry.subject)}</td><td><span class="badge ${inquiry.reply ? "good" : "warn"}">${inquiry.reply ? "답변 완료" : "답변 대기"}</span></td><td><button class="btn small" data-inquiry="${esc(inquiry.id)}">확인·답변</button></td></tr>`).join("")}</tbody></table>${state.inquiries.length ? "" : '<div class="empty">접수된 문의가 없어요.</div>'}</div>`; }
  function openInquiry(id) { const item = state.inquiries.find((entry) => entry.id === id); if (!item) return; state.editInquiry = item; state.modalDirty = false; dialog.innerHTML = `<form data-form="inquiry"><header class="dialog-head"><h2 id="editor-title">고객 문의 답변</h2><button type="button" class="btn subtle" data-action="close-dialog" aria-label="문의 닫기">✕</button></header><div class="dialog-body field-grid"><div><span class="muted small">${esc(item.userName)} · ${date(item.createdAt)}</span><h3 style="margin-top:15px">${esc(item.subject)}</h3><p style="white-space:pre-wrap">${esc(item.message)}</p></div><label class="field">답변<textarea name="reply" minlength="1" maxlength="5000" required style="min-height:180px">${esc(item.reply || "")}</textarea></label><p class="help">저장하면 고객의 내 문의 화면에서 답변을 볼 수 있어요.</p><p class="form-error" role="alert"></p></div><footer class="dialog-foot"><button type="button" class="btn" data-action="close-dialog">닫기</button><button class="btn primary" type="submit">답변 저장</button></footer></form>`; dialog.showModal(); }
  async function upload(input) {
    if (state.detailBusy || state.productSaving) { toast("파일 처리와 상품 저장이 끝난 뒤 사진을 선택해주세요.", true); input.value = ""; return; }
    const files = [...input.files]; if (!files.length) return;
    const type = input.dataset.upload, isProduct = type !== "banner", form = isProduct ? dialog.querySelector('[data-form="product"]') : null;
    const product = isProduct ? readProductForm() : null, variant = type.startsWith("variant") ? product?.variants[Number(input.dataset.variantUpload)] : null;
    const scrollTop = dialog.scrollTop;
    input.disabled = true;
    if (isProduct) { state.detailBusy = true; if (form) form.inert = true; dialog.setAttribute("aria-busy", "true"); }
    let uploadedCount = 0;
    const progress = document.createElement("p"); progress.className = "upload-status"; progress.setAttribute("role", "status"); progress.textContent = "사진을 업로드하고 있어요."; input.closest("label")?.after(progress);
    try {
      if (type.startsWith("variant") && !variant) throw new Error("사진을 연결할 옵션을 찾을 수 없어요.");
      if (type === "variant-gallery" && (variant.gallery?.length || 0) + files.length > 9) throw new Error(`옵션 추가사진은 최대 9장까지 등록할 수 있어요. 지금은 ${9 - (variant.gallery?.length || 0)}장 더 올릴 수 있어요.`);
      if (files.some((file) => file.size > 5 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(file.type))) throw new Error("JPG·PNG·WebP 이미지만 5MB 이하로 올릴 수 있어요.");
      for (const file of files) {
        progress.textContent = `사진 업로드 중 ${uploadedCount + 1} / ${files.length} — ${file.name}`;
        const data = new FormData(); data.append("file", file); const uploaded = await api("/admin/media", { method: "POST", body: data });
        if (!/^\/api\/media\/[a-zA-Z0-9_.-]+$/.test(uploaded.url)) throw new Error("업로드된 이미지 경로를 확인해 주세요.");
        const size = await new Promise((resolve) => { const image = new Image(); const finish = (size) => { clearTimeout(timer); image.onload = null; image.onerror = null; resolve(size); }; const timer = setTimeout(() => finish({ width: 900, height: 1200 }), 5000); image.onload = () => finish({ width: image.naturalWidth, height: image.naturalHeight }); image.onerror = () => finish({ width: 900, height: 1200 }); image.src = uploaded.url; });
        if (isProduct && state.editProduct !== product) throw new Error("편집 상품이 바뀌었어요. 상품을 다시 열어 업로드한 사진을 확인해 주세요.");
        if (type === "banner") { const slide = state.content.site.hero.slides[Number(input.dataset.index)]; Object.assign(slide, { image: uploaded.url, imageWidth: size.width, imageHeight: size.height }); markDirty(); }
        else if (type === "product") { product.image = uploaded.url; state.modalDirty = true; }
        else if (type === "variant") { variant.image = uploaded.url; state.modalDirty = true; }
        else if (type === "variant-gallery") { (variant.gallery || (variant.gallery = [])).push({ src: uploaded.url, alt: "" }); state.modalDirty = true; }
        else { product[type].push({ src: uploaded.url, alt: product.name || file.name, ...size }); state.modalDirty = true; }
        uploadedCount++;
      }
      toast(`${uploadedCount}개 사진을 올렸어요. 저장하면 쇼핑몰에 반영돼요.`);
    } catch (error) { toast(`${error.message}${uploadedCount ? ` 먼저 올린 ${uploadedCount}장은 편집 화면에 남아 있어요. 확인 후 저장해 주세요.` : ""}`, true); }
    finally {
      if (isProduct) { state.detailBusy = false; if (form) form.inert = false; dialog.removeAttribute("aria-busy"); }
      input.disabled = false; input.value = ""; progress.remove();
      if (isProduct && state.editProduct === product && dialog.open) { renderProductDialog(); dialog.scrollTop = scrollTop; }
      else if (type === "banner" && uploadedCount) renderBanners();
    }
  }
  function closeDialog() { if (state.detailBusy || state.productSaving) { toast("파일 처리와 상품 저장이 끝난 뒤 닫아 주세요.", true); return; } if (state.modalDirty && !confirm("편집 중인 내용을 저장하지 않고 닫을까요?")) return; dialog.close(); state.modalDirty = false; }
  dialog.addEventListener("error", (event) => {
    const image = event.target;
    if (image instanceof HTMLImageElement && image.hasAttribute("data-variant-extra-preview")) {
      if (image.dataset.failed) return;
      image.dataset.failed = "true"; image.src = "assets/logo-horizontal.jpg";
      const notice = document.createElement("p"); notice.className = "variant-gallery-error"; notice.textContent = "사진을 불러오지 못했어요. 삭제 후 다시 올려 주세요."; image.closest(".variant-gallery-preview").after(notice); return;
    }
    if (!(image instanceof HTMLImageElement) || !image.hasAttribute("data-variant-preview")) return;
    const row = image.closest(".variant-photo"), fallback = image.dataset.baseImage;
    row.querySelector(".variant-photo-status").textContent = "옵션 사진을 불러오지 못했어요. 사진을 다시 선택해주세요.";
    if (!image.dataset.fallbackAttempt && fallback && new URL(fallback, location.href).href !== image.src) { image.dataset.fallbackAttempt = "1"; image.src = fallback; }
    else if (image.dataset.fallbackAttempt !== "2") { image.dataset.fallbackAttempt = "2"; image.src = "assets/logo-horizontal.jpg"; }
  }, true);
  document.addEventListener("click", async (event) => {
    const button = event.target.closest("button,a[data-page]"); if (!button) return;
    if (state.productSaving) { toast("상품을 저장하고 있어요. 완료 후 다시 시도해 주세요.", true); return; }
    if (state.detailBusy && button.closest("#editor-dialog")) { toast("파일 처리가 끝난 뒤 수정해 주세요.", true); return; }
    if (button.hasAttribute("data-variant-photo-action")) { editVariantPhoto(button); return; }
    if (button.dataset.page) { await showPage(button.dataset.page); return; }
    if (button.dataset.editProduct) { openProduct(button.dataset.editProduct); return; }
    if (button.dataset.editOrder) { openOrder(button.dataset.editOrder); return; }
    if (button.dataset.inquiry) { openInquiry(button.dataset.inquiry); return; }
    if (button.hasAttribute("data-upload-banner")) { button.closest(".banner-row").querySelector('input[data-upload="banner"]').click(); return; }
    if (button.hasAttribute("data-move-banner")) { const list = state.content.site.hero.slides; const from = Number(button.dataset.moveBanner); const to = from + Number(button.dataset.direction); if (to >= 0 && to < list.length) [list[from], list[to]] = [list[to], list[from]]; markDirty(); renderBanners(); return; }
    if (button.hasAttribute("data-remove-banner")) { if (!confirm("이 배너를 목록에서 뺄까요? 저장 전에는 사이트가 바뀌지 않아요.")) return; state.content.site.hero.slides.splice(Number(button.dataset.removeBanner), 1); markDirty(); renderBanners(); return; }
    if (button.hasAttribute("data-move-section")) { const list = state.content.settings.sectionOrder; const from = Number(button.dataset.moveSection); const to = from + Number(button.dataset.direction); if (to >= 0 && to < list.length) [list[from], list[to]] = [list[to], list[from]]; markDirty(); renderDesign(); return; }
    if (button.dataset.removeImage) { readProductForm(); state.editProduct[button.dataset.removeImage].splice(Number(button.dataset.index), 1); state.modalDirty = true; renderProductDialog(); return; }
    if (button.hasAttribute("data-disable-variant")) { readProductForm(); state.editProduct.variants[Number(button.dataset.disableVariant)].active = false; state.modalDirty = true; renderProductDialog(); return; }
    const action = button.dataset.action; if (!action) return;
    if (action === "export-content") { await downloadContentBackup(); return; }
    if (action === "close-dialog") { closeDialog(); return; }
    if (action === "clear-detail") { if (state.detailBusy) { toast("파일 처리가 끝난 뒤 지워 주세요.", true); return; } if (!confirm("HTML을 지우고 보관된 상세 이미지를 사용할까요? 상품 저장 전에는 반영되지 않아요.")) return; readProductForm(); state.editProduct.detailHtml = ""; state.detailMode = "images"; state.detailPreview = null; state.detailAssets = {}; state.detailFiles = []; state.modalDirty = true; renderProductDialog(); return; }
    if (action === "new-product") { openProduct(); return; }
    if (action === "add-variant") { readProductForm(); state.editProduct.variants.push({ id: "", name: "", price: null, stock: 0, active: true, image: null, gallery: [] }); state.modalDirty = true; renderProductDialog(); return; }
    if (action === "add-banner") { if (state.content.site.hero.slides.length >= 12) { toast("배너는 최대 12장까지 등록할 수 있어요.", true); return; } state.content.site.hero.slides.push({ id: `banner-${crypto.randomUUID().slice(0, 8)}`, title: "새 배너", productId: state.products[0]?.id || "", href: state.products[0] ? `product.html?id=${state.products[0].id}` : "products.html", linkLabel: "상품 보기", image: state.products[0]?.image || "assets/brand-living.webp", alt: "", imageWidth: 900, imageHeight: 1200, enabled: true }); markDirty(); renderBanners(); return; }
    if (action === "reconcile-payments" && state.batchBusy) { toast("결제 상태 확인이 진행 중이에요."); return; }
    button.disabled = true;
    try {
      if (action === "logout") { if (state.dirty && !confirm("저장하지 않은 내용을 두고 로그아웃할까요?")) return; await api("/auth/logout", { method: "POST", body: {} }); state.dirty = false; authView(); }
      else if (action === "preview-detail") { if (state.detailBusy) throw new Error("파일 업로드를 먼저 마쳐 주세요."); await previewDetail(); }
      else if (action === "reconcile-order") { const result = await api(`/admin/orders/${encodeURIComponent(state.editOrder.id)}/reconcile`, { method: "POST", body: {}, timeout: 60000 }); await refreshEditedOrder(result); toast("PG의 최신 결제 상태를 확인했어요."); }
      else if (action === "refund-order") { const order = state.editOrder; const reason = dialog.querySelector('[name="refundReason"]')?.value.trim(); if (!reason) throw new Error("결제 취소 사유를 입력해 주세요."); if (!confirm(`${order.number}\n${won(order.total)} ${order.paymentMode === "live" ? "실결제 전액을 환불" : "PG 테스트 결제를 취소"}할까요?\n사유: ${reason}`)) return; const result = await api(`/admin/orders/${encodeURIComponent(order.id)}`, { method: "PUT", body: { status: "cancelled", reason }, timeout: 60000 }); await refreshEditedOrder(result); toast(result.order.status === "cancelled" ? "결제 취소와 재고 복구를 확인했어요." : "취소 처리 상태를 확인해 주세요."); }
      else if (action === "reconcile-payments") { state.batchBusy = true; button.textContent = "결제 상태 확인 중…"; const result = await api("/admin/payments/reconcile", { method: "POST", body: {}, timeout: 90000 }); const results = Array.isArray(result.results) ? result.results : []; const failed = results.filter((item) => item.ok === false || item.error).length; const pending = result.pending ?? results.filter((item) => item.ok !== false && ["awaiting_payment", "payment_review", "cancellation_pending"].includes(item.status)).length; state.batchNotice = `${result.processed ?? results.length}건의 결제 상태를 확인했어요.${pending ? ` ${pending}건은 아직 처리 대기 중이에요.` : ""}${failed ? ` ${failed}건은 확인하지 못했어요. 잠시 후 주문별로 다시 확인해 주세요.` : ""} 한 번에 일부 주문을 확인하므로 대기 주문이 남으면 다시 실행해 주세요.`; await showPage("orders", true); }
      else if (action === "refresh") await showPage(state.page);
      else if (action === "seed") { if (!confirm("기존 카탈로그와 홈 구성을 데이터베이스에 가져올까요? 이미 수정한 상품은 덮어쓰지 않아요.")) return; const result = await api("/admin/seed", { method: "POST", body: {} }); toast(`${result.created ?? 0}개 상품을 가져왔어요.`); await showPage(state.page, true); }
      else if (action === "reload-content") { if (state.dirty && !confirm("저장하지 않은 수정사항을 되돌릴까요?")) return; await showPage(state.page, true); }
      else if (action === "save-content") { if (state.page === "banners" && !state.content.site.hero.slides.some((slide) => slide.enabled !== false)) throw new Error("노출할 배너를 한 장 이상 선택해 주세요."); const result = await api("/admin/content", { method: "PUT", body: state.content }); state.content = result; normalizeContent(); state.dirty = false; renderContentPage(); toast("저장했어요. 쇼핑몰에서 새로고침하면 확인할 수 있어요."); }
    } catch (error) { if (error.code === "PASSWORD_CHANGE_REQUIRED") { passwordChangeView(); return; } toast(action === "save-content" && error.status === 409 ? "다른 곳에서 먼저 수정했어요. 현재 내용을 복사해 둔 뒤 다시 불러와 주세요." : error.message, true); } finally { button.disabled = false; if (action === "reconcile-payments") { state.batchBusy = false; document.querySelectorAll('[data-action="reconcile-payments"]').forEach((node) => { node.disabled = false; node.textContent = "대기 결제 일괄 확인"; }); } }
  });
  document.addEventListener("input", (event) => {
    const input = event.target;
    if (state.productSaving && input.closest("#editor-dialog")) return;
    if (input.closest("#editor-dialog")) {
      state.modalDirty = true;
      if (input.name === "detailHtml") { state.detailPreview = null; const note = dialog.querySelector("#detail-validation"); if (note) note.innerHTML = '<p class="notice">HTML이 바뀌었어요. 미리보기를 다시 눌러 수정 내용을 확인해 주세요.</p>'; }
      const productForm = input.closest('[data-form="product"]');
      if (productForm && /^variant-(?:price|active)-/.test(input.name || "")) {
        const prices = [...productForm.querySelectorAll("[data-variant-index]")].flatMap((row) => {
          const index = row.dataset.variantIndex;
          const amount = productForm.elements.namedItem(`variant-price-${index}`).value;
          return productForm.elements.namedItem(`variant-active-${index}`).checked && amount !== "" && Number(amount) > 0 ? [Number(amount)] : [];
        });
        productForm.elements.namedItem("price").value = prices.length ? Math.min(...prices) : "";
      }
    }
    if (input.dataset.search) { state.search = input.value; if (input.dataset.search === "products") productRows(); else orderRows(); return; }
    if (input.dataset.bannerField) { const slide = state.content.site.hero.slides[Number(input.dataset.index)]; slide[input.dataset.bannerField] = input.type === "checkbox" ? input.checked : input.value; if (input.dataset.bannerField === "productId") { slide.href = `product.html?id=${encodeURIComponent(input.value)}`; slide.linkLabel = `${state.products.find((item) => item.id === input.value)?.name || "상품"} 보기`; } if (input.dataset.bannerField === "image") { const thumb = input.closest(".banner-row").querySelector(".banner-thumb"); thumb.src = safeImage(input.value); } markDirty(); }
    else if (input.dataset.theme) { state.content.settings.theme[input.dataset.theme] = input.value; markDirty(); updatePreview(); }
    else if (input.dataset.copy) { state.content.site.homeCopy[input.dataset.copy] = input.value; markDirty(); updatePreview(); }
    else if (input.dataset.setting) { state.content.settings[input.dataset.setting] = input.type === "number" ? Number(input.value) : input.value; markDirty(); }
    else if (input.dataset.business) { state.content.settings.businessInfo[input.dataset.business] = input.value; markDirty(); }
    else if (input.dataset.content === "interval") { state.content.site.hero.intervalMs = Number(input.value) * 1000; markDirty(); }
    else if (input.dataset.sectionVisible) { const list = state.content.settings.hiddenSections; const key = input.dataset.sectionVisible; state.content.settings.hiddenSections = input.checked ? list.filter((item) => item !== key) : [...new Set([...list, key])]; markDirty(); }
  });
  document.addEventListener("change", (event) => { const input = event.target; if (state.productSaving && input.closest("#editor-dialog")) { toast("상품 저장이 끝난 뒤 수정해 주세요.", true); return; } if (input.hasAttribute("data-variant-image-choice")) { if (state.detailBusy) { input.value = state.editProduct.variants[Number(input.dataset.variantImageChoice)]?.image || ""; toast("사진 업로드가 끝난 뒤 선택해주세요.", true); return; } readProductForm(); const index = Number(input.dataset.variantImageChoice), variant = state.editProduct.variants[index], row = input.closest(".variant-photo"), image = row.querySelector("img"); delete image.dataset.fallbackAttempt; image.src = safeImage(variantPreviewImage(state.editProduct, variant)); row.querySelector(".variant-photo-status").textContent = variantPhotoSummary(variant); state.modalDirty = true; } else if (input.hasAttribute("data-detail-file")) readDetailFile(input); else if (input.hasAttribute("data-detail-images")) uploadDetailImages(input); else if (input.name === "detailMode") { if (state.detailBusy) { dialog.querySelectorAll('[name="detailMode"]').forEach((radio) => { radio.checked = radio.value === state.detailMode; }); toast("파일 처리가 끝난 뒤 표시 방식을 바꿔 주세요.", true); return; } readProductForm(); state.detailMode = input.value; state.modalDirty = true; const offset = dialog.scrollTop; renderProductDialog(); dialog.scrollTop = offset; } else if (input.dataset.upload) upload(input); else if (input.dataset.filter === "products") { state.productFilter = input.value; productRows(); } else if (input.dataset.filter === "orders") { state.orderFilter = input.value; orderRows(); } });
  dialog.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing || !/^variant-gallery-url-\d+$/.test(event.target.name || "")) return;
    event.preventDefault();
    event.target.closest(".variant-gallery-url-row")?.querySelector('[data-variant-photo-action="add-url"]')?.click();
  });
  document.addEventListener("submit", async (event) => {
    const form = event.target.closest("form[data-form]"); if (!form) return; event.preventDefault(); const type = form.dataset.form; if (type === "product" && (state.detailBusy || state.productSaving)) { toast(state.productSaving ? "상품을 저장하고 있어요. 잠시 기다려 주세요." : "사진 업로드가 끝난 뒤 저장해 주세요.", true); return; } const button = form.querySelector('[type="submit"]'); if (!button) return; button.disabled = true; const oldError = form.querySelector(".form-error"); if (oldError) oldError.textContent = "";
    const buttonText = button.textContent;
    if (type === "product") { state.productSaving = true; form.inert = true; dialog.setAttribute("aria-busy", "true"); button.textContent = "상품 저장 중…"; }
    try {
      const values = Object.fromEntries(new FormData(form));
      if (["login", "bootstrap"].includes(type)) { const data = await api(type === "bootstrap" ? "/admin/bootstrap" : "/auth/login", { method: "POST", body: values }); if (data.user.role !== "admin") { await api("/auth/logout", { method: "POST", body: {} }); throw new Error("관리자 권한이 없는 계정이에요. 운영 계정으로 로그인해 주세요."); } state.user = data.user; if (state.user.mustChangePassword) passwordChangeView(); else await showPage("dashboard", true); }
      else if (type === "product") { const product = readProductForm(); if (!product.id || !product.name || !product.image) throw new Error("상품 코드·이름·대표 이미지를 입력해 주세요."); if (state.detailBusy) throw new Error("상세페이지 파일 처리가 끝난 뒤 저장해 주세요."); if (state.detailMode === "html") { const preview = await previewDetail(); if (preview.missingImages.length) throw new Error("연결되지 않은 상세 이미지가 있어요. 이미지를 올리거나 해당 태그를 지운 뒤 저장해 주세요."); if (!preview.html.trim()) throw new Error("표시할 HTML 내용이 없어요. 이미지 상세를 사용하려면 표시 방식을 바꿔 주세요."); product.detailHtml = preview.html; } else product.detailHtml = ""; await api(`/admin/products${state.productExists ? `/${encodeURIComponent(product.id)}` : ""}`, { method: state.productExists ? "PUT" : "POST", body: product }); state.modalDirty = false; dialog.close(); toast("상품을 저장했어요."); await showPage("products", true); }
      else if (type === "order") { if (values.status === "cancelled" && !confirm("테스트 주문을 취소하고 재고를 복구할까요?")) return; if (values.status === "shipped" && (!values.carrier.trim() || !values.trackingNumber.trim())) throw new Error("배송 시작에는 택배사와 송장번호가 필요해요."); await api(`/admin/orders/${encodeURIComponent(state.editOrder.id)}`, { method: "PUT", body: values }); state.modalDirty = false; dialog.close(); toast("주문 상태를 저장했어요."); await showPage("orders", true); }
      else if (type === "inquiry") { await api(`/admin/inquiries/${encodeURIComponent(state.editInquiry.id)}`, { method: "PUT", body: values }); state.modalDirty = false; dialog.close(); toast("고객 문의에 답변했어요."); await showPage("inquiries", true); }
      else if (["password", "required-password"].includes(type)) { if (values.confirmPassword !== undefined && values.newPassword !== values.confirmPassword) throw new Error("새 비밀번호가 일치하지 않아요."); if (values.newPassword === values.currentPassword) throw new Error("현재 비밀번호와 다른 비밀번호를 설정해 주세요."); if (state.dirty && !confirm("저장하지 않은 상점 설정이 있어요. 비밀번호를 변경하면 로그아웃돼요. 계속할까요?")) return; await api("/auth/password", { method: "POST", body: values }); state.dirty = false; authView(true, "비밀번호를 변경했어요. 새 비밀번호로 로그인해 주세요."); }
    } catch (error) { if (type === "product") form.inert = false; formError(form, error.message); } finally { button.disabled = false; if (type === "product") { state.productSaving = false; form.inert = false; dialog.removeAttribute("aria-busy"); button.textContent = buttonText; } }
  });
  dialog.addEventListener("cancel", (event) => { event.preventDefault(); closeDialog(); });
  window.addEventListener("beforeunload", (event) => { if (state.dirty || state.modalDirty || state.productSaving) { event.preventDefault(); event.returnValue = ""; } });
  async function init() { try { const [session, status] = await Promise.all([api("/session"), api("/admin/status")]); if (session.user?.role === "admin") { state.user = session.user; if (state.user.mustChangePassword) passwordChangeView(); else await showPage("dashboard", true); } else authView(status.initialized, session.user ? "현재 계정에는 관리자 권한이 없어요." : ""); } catch (error) { root.innerHTML = `<main class="auth-body" style="min-height:100vh"><div class="auth-card"><h1>운영 관리</h1><div class="notice error" role="alert">${esc(error.message)}</div><p class="muted">서버에 연결되어야 관리자 화면을 사용할 수 있어요.</p><button type="button" class="btn primary" id="retry-init">다시 연결</button> <a class="btn" href="index.html">쇼핑몰 보기</a></div></main>`; document.querySelector("#retry-init").addEventListener("click", init); } }
  let passwordControlId = 0;
  const addPasswordControls = () => root.querySelectorAll('input[type="password"]:not([data-password-control])').forEach((input) => {
    input.dataset.passwordControl = "true";
    const label = input.closest("label");
    const name = label?.firstChild?.textContent?.trim() || "비밀번호";
    input.setAttribute("aria-label", name);
    if (!input.id) input.id = `admin-password-${++passwordControlId}`;
    const wrapper = document.createElement("span"); wrapper.className = "admin-password-control";
    input.replaceWith(wrapper); wrapper.append(input);
    const button = document.createElement("button"); button.type = "button"; button.textContent = "보기";
    button.setAttribute("aria-controls", input.id); button.setAttribute("aria-label", `${name} 표시`); button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", (event) => {
      event.preventDefault();
      const visible = input.type === "password"; input.type = visible ? "text" : "password";
      button.textContent = visible ? "숨기기" : "보기"; button.setAttribute("aria-pressed", String(visible)); button.setAttribute("aria-label", `${name} ${visible ? "숨기기" : "표시"}`);
    });
    wrapper.append(button);
  });
  new MutationObserver(addPasswordControls).observe(root, { childList: true, subtree: true });
  init();
})();
