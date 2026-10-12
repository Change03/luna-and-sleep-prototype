(() => {
  "use strict";

  // SVG 아이콘 모양을 한 번 정의한 뒤 header와 footer에서 재사용합니다.
  const icons = `<svg class="icon-definitions" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <symbol id="i-search" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.8"/><path d="m16 16 5 5"/></symbol>
    <symbol id="i-user" viewBox="0 0 24 24"><circle cx="12" cy="7" r="3.5"/><path d="M4.5 21v-2.5a7.5 7.5 0 0 1 15 0V21"/></symbol>
    <symbol id="i-bag" viewBox="0 0 24 24"><path d="M5 7.5h14l1 13H4l1-13Z"/><path d="M8.5 9V6a3.5 3.5 0 0 1 7 0v3"/></symbol>
    <symbol id="i-arrow" viewBox="0 0 24 24"><path d="M4 12h15m-6-6 6 6-6 6"/></symbol>
    <symbol id="i-chevron" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></symbol>
    <symbol id="i-plus" viewBox="0 0 24 24"><path d="M5 12h14M12 5v14"/></symbol>
    <symbol id="i-heart" viewBox="0 0 24 24"><path d="M20.5 4.5a5 5 0 0 0-7.1 0L12 6l-1.4-1.5a5 5 0 0 0-7.1 7.1L12 20l8.5-8.4a5 5 0 0 0 0-7.1Z"/></symbol>
    <symbol id="i-close" viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></symbol>
    <symbol id="i-pause" viewBox="0 0 24 24"><path d="M9 5v14M15 5v14"/></symbol>
    <symbol id="i-play" viewBox="0 0 24 24"><path d="m8 5 11 7-11 7Z"/></symbol>
    <symbol id="i-up" viewBox="0 0 24 24"><path d="M12 20V4m-6 6 6-6 6 6"/></symbol>
    <symbol id="i-menu" viewBox="0 0 24 24"><path d="M3 6h18M3 12h18M3 18h18"/></symbol>
  </svg>`;

  const icon = (id) =>
    `<svg class="icon" aria-hidden="true"><use href="#i-${id}"/></svg>`;

  const escape = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (character) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[character],
    );
  // 기본 로고 설정을 사이트 콘텐츠에 지정된 값으로 덮어씁니다.
  const logo = {
    src: "assets/logo-original.jpeg",
    alt: "LUNA AND SLEEP",
    width: 596,
    height: 383,
    ...window.LUNA_SITE?.brand?.logo,
  };
  const logoImage = `<img src="${escape(logo.src)}" alt="${escape(logo.alt)}" width="${Number(logo.width) || 596}" height="${Number(logo.height) || 383}">`;

  // 모든 페이지에 공통으로 보이는 상단 메뉴, 검색창, 카테고리 메뉴를 생성합니다.
  document.querySelector("#site-header").innerHTML = `${icons}
    <div class="header-shell">
      <div class="header-utility container">
        <nav class="utility-nav" aria-label="회원 및 고객 메뉴">
          <a href="signup.html">회원가입</a><a href="login.html">로그인</a><a href="orders.html">주문조회</a><a href="recent.html">최근 본 상품</a><a href="customer.html">고객센터</a>
        </nav>
      </div>
      <div class="header-main container">
      <a class="brand-logo" href="index.html" aria-label="루나앤슬립 홈">${logoImage}</a>
      <nav class="main-nav" aria-label="상품 카테고리">
      <div class="category-links">
        <button class="category-menu-toggle" type="button" data-nav-categories aria-label="전체상품 메뉴" title="전체상품 메뉴" aria-expanded="false" aria-controls="category-menu"><span class="menu-symbol" aria-hidden="true">${icon("menu")}</span></button>
        <a data-collection="fw" href="products.html?collection=fw">신상품</a>
        <a data-collection="best" href="products.html?collection=best">베스트</a>
        <button class="category-menu-toggle" type="button" data-nav-seasons aria-expanded="false" aria-controls="season-menu">시즌 컬렉션 ${icon("chevron")}</button>
        <a data-collection="homeshopping" href="products.html?collection=homeshopping">홈쇼핑 상품</a>
        <a href="brand.html">브랜드 스토리</a>
      </div>
      </nav>
      <div class="header-tools">
        <button class="icon-button search-toggle" type="button" aria-label="상품 검색" aria-haspopup="dialog" aria-expanded="false" aria-controls="site-search">${icon("search")}</button>
        <a class="icon-button account-button" href="account.html" aria-label="마이페이지">${icon("user")}</a>
        <a class="icon-button" href="favorites.html" aria-label="관심상품">${icon("heart")}</a>
        <a class="icon-button" href="cart.html" aria-label="장바구니">${icon("bag")}</a>
      </div>
      </div>
    <section class="category-menu" id="category-menu" aria-label="상품 카테고리 둘러보기" hidden>
      <div class="category-menu-inner container">
        <nav class="category-menu-group" aria-label="쇼핑 메뉴"><h3>쇼핑하기</h3><a href="products.html">전체상품</a><a href="products.html?collection=fw">신상품 · 26FW</a><a href="products.html?collection=best">베스트</a><a href="products.html?collection=homeshopping">홈쇼핑 상품</a></nav>
        <nav class="category-menu-group" aria-label="Sleep 상품"><h3>Sleep</h3><a href="products.html?group=bedding">이불·침구</a><a href="products.html?category=pillow">베개</a><a href="products.html?category=pad">침대패드</a><a href="products.html?category=mattress">매트리스</a></nav>
        <nav class="category-menu-group" aria-label="Living 상품"><h3>Living</h3><a href="products.html?category=sofa">소파패드</a><a href="products.html?category=blanket">담요</a><a href="products.html?category=rug">카페트·매트</a><a href="products.html?category=lifestyle">생활소품</a></nav>
        <nav class="category-menu-group" aria-label="소재별 상품"><h3>소재별 침구</h3><a href="products.html?material=cotton">순면</a><a href="products.html?material=microfiber">극세사</a><a href="products.html?material=cooling">냉감</a></nav>
        <button class="category-menu-close icon-button" type="button" aria-label="카테고리 닫기">${icon("close")}</button>
      </div>
    </section>
    <section class="category-menu season-menu" id="season-menu" aria-label="시즌 컬렉션 둘러보기" hidden>
      <div class="category-menu-inner container">
        <nav class="category-menu-group" aria-label="가을·겨울 상품"><h3>가을·겨울</h3><a href="products.html?collection=fw">26FW 컬렉션</a><a href="products.html?category=winter">겨울 극세사</a><a href="products.html?category=blanket">포근한 담요</a></nav>
        <nav class="category-menu-group" aria-label="여름 상품"><h3>여름</h3><a href="products.html?category=cooling">여름 냉감</a><a href="products.html?material=cotton">산뜻한 순면</a></nav>
        <button class="category-menu-close icon-button" type="button" aria-label="시즌 컬렉션 닫기">${icon("close")}</button>
      </div>
    </section></div>
    <dialog id="site-search" class="search-dialog" aria-labelledby="site-search-title">
      <button type="button" class="search-close icon-button" aria-label="검색 닫기">${icon("close")}</button>
      <p class="eyebrow">FIND YOUR COMFORT</p><h2 id="site-search-title">어떤 상품을 찾으세요?</h2>
      <form class="header-search-form" action="search.html" method="get" role="search">
        <label class="sr-only" for="header-search-query">검색어</label><input id="header-search-query" type="search" name="q" placeholder="상품명 또는 카테고리 검색" autocomplete="off" autofocus>
        <button type="submit" class="icon-button" aria-label="검색 실행">${icon("search")}</button>
      </form>
      <div class="search-suggestions"><span>상품군 바로 찾기</span><a href="search.html?q=구스">구스</a><a href="search.html?q=극세사">극세사</a><a href="search.html?q=담요">담요</a><a href="search.html?q=소파패드">소파패드</a></div>
    </dialog>`;

  // 하단 안내와 주요 링크도 한 곳에서 생성해 모든 페이지에서 동일하게 유지합니다.
  document.querySelector("#site-footer").innerHTML = `<div class="container">
    <div class="footer-top"><a href="brand.html">브랜드 소개</a><a href="policy.html?type=terms">이용약관</a><a href="policy.html?type=privacy">개인정보처리방침</a><a href="customer.html">이용안내</a></div>
    <div class="footer-main">
      <div class="footer-brand"><a href="index.html">${logoImage}</a><p>침실에서 거실까지, 일상에 편안함을.</p><p class="company-name">유통 · 주식회사 리빙룸</p></div>
      <div class="footer-service"><h3>Customer Care</h3><p class="footer-service-title">궁금한 점이 있으신가요?</p><p>상품과 이용에 관한 안내를 확인하세요.</p><a class="underlined-link" href="customer.html">고객센터</a></div>
      <nav class="footer-links" aria-label="하단 메뉴"><h3>Explore</h3><a href="products.html">전체상품</a><a href="products.html?collection=fw">26FW 컬렉션</a><a href="recent.html">최근 본 상품</a></nav>
    </div>
    <div class="footer-bottom"><span>© 2026 LUNA AND SLEEP.</span><span>화면 검토용 초안 · 상품 구성과 판매가는 확정 전입니다.</span></div>
  </div>`;

  const hoverInput = matchMedia("(hover: hover) and (pointer: fine)");
  const navMenus = [...document.querySelectorAll(".category-menu-toggle")].map((toggle) => ({
    toggle, panel: document.getElementById(toggle.getAttribute("aria-controls")), timer: null, hover: false,
  }));
  function setMenu(menu, open, restoreFocus = false) {
    clearTimeout(menu.timer);
    menu.panel.hidden = !open;
    menu.toggle.setAttribute("aria-expanded", String(open));
    if (!open) menu.hover = false;
    if (restoreFocus) menu.toggle.focus({ preventScroll: true });
  }
  function closeMenus(except) {
    navMenus.forEach((menu) => { if (menu !== except) setMenu(menu, false); });
  }
  navMenus.forEach((menu) => {
    const open = () => { closeMenus(menu); setMenu(menu, true); };
    menu.toggle.addEventListener("click", () => {
      if (!menu.panel.hidden && menu.hover) { menu.hover = false; return; }
      if (menu.panel.hidden) open(); else setMenu(menu, false);
    });
    menu.toggle.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowDown" && !(event.key === "Tab" && !event.shiftKey && !menu.panel.hidden)) return;
      event.preventDefault(); open(); menu.hover = false; menu.panel.querySelector("a").focus();
    });
    menu.panel.addEventListener("keydown", (event) => {
      if (event.key === "Tab" && event.shiftKey && event.target === menu.panel.querySelector("a")) {
        event.preventDefault(); menu.toggle.focus();
      }
    });
    menu.toggle.addEventListener("pointerenter", () => {
      if (!hoverInput.matches) return;
      if (menu.panel.hidden) menu.hover = true;
      open();
    });
    [menu.toggle, menu.panel].forEach((element) => {
      element.addEventListener("pointerenter", () => clearTimeout(menu.timer));
      element.addEventListener("pointerleave", () => {
        if (!hoverInput.matches || !menu.hover) return;
        menu.timer = setTimeout(() => {
          if (!menu.toggle.matches(":hover, :focus-visible") && !menu.panel.matches(":hover") && !menu.panel.contains(document.activeElement)) setMenu(menu, false);
        }, 160);
      });
      element.addEventListener("focusout", (event) => {
        const next = event.relatedTarget;
        if (next && next !== menu.toggle && !menu.panel.contains(next)) setMenu(menu, false);
      });
    });
    menu.panel.querySelector(".category-menu-close").addEventListener("click", () => setMenu(menu, false, true));
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const open = navMenus.find((menu) => !menu.panel.hidden);
    if (open) { event.preventDefault(); setMenu(open, false, true); }
  });
  document.addEventListener("click", (event) => {
    navMenus.forEach((menu) => {
      if (!menu.toggle.contains(event.target) && !menu.panel.contains(event.target)) setMenu(menu, false);
    });
  });

  // 검색은 브라우저의 dialog를 사용해 배경을 막고 닫힌 뒤 초점을 되돌립니다.
  const searchToggle = document.querySelector(".search-toggle");
  const searchDialog = document.querySelector("#site-search");
  searchToggle.addEventListener("click", () => {
    closeMenus();
    searchDialog.showModal();
    searchToggle.setAttribute("aria-expanded", "true");
    document.body.classList.add("search-is-open");
    document.querySelector("#header-search-query").focus();
  });
  document
    .querySelector(".search-close")
    .addEventListener("click", () => searchDialog.close());
  searchDialog.addEventListener("click", (event) => {
    const bounds = searchDialog.getBoundingClientRect();
    if (
      event.target === searchDialog &&
      (event.clientX < bounds.left ||
        event.clientX > bounds.right ||
        event.clientY < bounds.top ||
        event.clientY > bounds.bottom)
    )
      searchDialog.close();
  });
  searchDialog.addEventListener("close", () => {
    searchToggle.setAttribute("aria-expanded", "false");
    document.body.classList.remove("search-is-open");
    searchToggle.focus({ preventScroll: true });
  });

  // 현재 주소와 같은 메뉴에 활성 표시를 달고, 고정 헤더 높이를 CSS에 전달합니다.
  const currentFile = location.pathname.split("/").pop() || "index.html";
  const currentQuery = location.search;
  document.querySelectorAll("#site-header a").forEach((link) => {
    const url = new URL(link.href);
    if (url.pathname.endsWith(currentFile) && url.search === currentQuery)
      link.setAttribute("aria-current", "page");
  });

  const header = document.querySelector("#site-header");
  const updateHeaderHeight = () =>
    document.documentElement.style.setProperty(
      "--header-height",
      `${header.getBoundingClientRect().height}px`,
    );
  new ResizeObserver(updateHeaderHeight).observe(header);
  updateHeaderHeight();
})();
