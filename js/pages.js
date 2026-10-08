(() => {
  "use strict";
  // URL과 data-page 값을 읽어 상품 목록·상세·검색 같은 본문을 생성합니다.
  const {
    products,
    references,
    byId,
    categoryNames,
    page,
    escapeHtml,
    readIds,
    storeIds,
    favorites,
    icon,
    priceLabel,
    productCard,
    matchesCategory,
    catalogContext,
    matchesGroup,
    matchesCollection,
    matchesMaterial,
    catalogHero,
    colorSwatches,
    pageHeading,
    emptyState,
  } = window.Luna;
  const main = document.querySelector("#main");
  const params = new URLSearchParams(location.search);

  // 목록 페이지마다 보일 상품 수입니다. 실제 페이지 번호는 주소에 저장합니다.
  const PAGE_SIZE = 12;
  function paginate(items, requestedPage = params.get("page")) {
    const total = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
    const numeric = Number(requestedPage);
    const current = Number.isFinite(numeric)
      ? Math.min(total, Math.max(1, Math.floor(numeric)))
      : 1;
    return {
      current,
      total,
      items: items.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE),
    };
  }
  function paginationLinks(paging, query = params) {
    if (paging.total < 2) return "";
    const href = (number) => {
      const next = new URLSearchParams(query);
      next.set("page", String(number));
      return `${page}.html?${escapeHtml(next.toString())}#product-results`;
    };
    const near = Array.from(
      { length: paging.total },
      (_, index) => index + 1,
    ).filter(
      (number) =>
        number === 1 ||
        number === paging.total ||
        Math.abs(number - paging.current) <= 1,
    );
    const numbers = near
      .map(
        (number, index) =>
          `${index && number - near[index - 1] > 1 ? '<span class="pagination-gap" aria-hidden="true">…</span>' : ""}<a href="${href(number)}" aria-label="${number}페이지" ${number === paging.current ? 'aria-current="page"' : ""}>${number}</a>`,
      )
      .join("");
    return `<nav class="pagination" aria-label="상품 목록 페이지">${paging.current > 1 ? `<a class="pagination-direction" href="${href(paging.current - 1)}" aria-label="이전 페이지">${icon("chevron")}</a>` : `<span class="pagination-direction is-disabled" aria-hidden="true">${icon("chevron")}</span>`}${numbers}${paging.current < paging.total ? `<a class="pagination-direction" href="${href(paging.current + 1)}" aria-label="다음 페이지">${icon("chevron")}</a>` : `<span class="pagination-direction is-disabled" aria-hidden="true">${icon("chevron")}</span>`}</nav>`;
  }

  // 품목·시즌·정렬 조건으로 상품을 추린 뒤 필터와 페이지 이동을 함께 그립니다.
  function renderCatalog() {
    const context = catalogContext(params);
    const { group, category: requestedCategory, collection, material } = context;
    const sort = params.get("sort") === "name" ? "name" : "catalog";
    const base = products.filter(
      (item) =>
        matchesGroup(item, group) && matchesCollection(item, collection) && matchesMaterial(item, material),
    );
    const typeKeys = [
      "pillow",
      "bedding",
      "pad",
      "mattress",
      "sofa",
      "blanket",
      "rug",
      "lifestyle",
    ];
    const types = Object.entries(categoryNames).filter(
      ([key]) =>
        typeKeys.includes(key) &&
        base.some((item) => matchesCategory(item, key)),
    );
    const category = Object.hasOwn(categoryNames, requestedCategory)
      ? requestedCategory
      : "all";
    let selected = base.filter((item) => matchesCategory(item, category));
    if (sort === "name")
      selected = [...selected].sort((a, b) =>
        a.name.localeCompare(b.name, "ko"),
      );
    const paging = paginate(selected);
    const hero = catalogHero({ ...context, category });
    const resetParams = new URLSearchParams({ group });
    if (collection && collection !== "all")
      resetParams.set("collection", collection);
    if (material) resetParams.set("material", material);
    const resetUrl = `products.html?${escapeHtml(resetParams.toString())}`;
    const query = new URLSearchParams(resetParams);
    if (category !== "all") query.set("category", category);
    if (sort !== "catalog") query.set("sort", sort);
    const filterTypes =
      types.some(([key]) => key === category) || category === "all"
        ? types
        : [[category, categoryNames[category]], ...types];
    main.innerHTML = `<div class="container catalog-page">
      <nav class="breadcrumb catalog-breadcrumb" aria-label="현재 위치"><a href="index.html">홈</a><span aria-hidden="true">/</span>${group !== "all" || category !== "all" || (collection && collection !== "all") ? `<a href="products.html">전체상품</a><span aria-hidden="true">/</span>` : ""}<span aria-current="page">${escapeHtml(hero.title)}</span></nav>
      <section class="catalog-hero" aria-labelledby="catalog-title">
        <picture class="catalog-hero-image">${hero.mobileImage ? `<source media="(max-width: 760px)" srcset="${escapeHtml(hero.mobileImage)}">` : ""}<img src="${escapeHtml(hero.image)}" alt="${escapeHtml(hero.alt || "")}" style="object-position:${escapeHtml(hero.position || "center")};object-fit:${hero.fit === "contain" ? "contain" : "cover"}" width="1600" height="600" fetchpriority="high"></picture>
        <div class="catalog-hero-copy"><p class="eyebrow">${escapeHtml(hero.eyebrow)}</p><h1 id="catalog-title">${escapeHtml(hero.title)}</h1><p class="catalog-description">${escapeHtml(hero.description)}</p>${hero.note ? `<p class="catalog-editorial-note">${escapeHtml(hero.note)}</p>` : ""}</div>
      </section>
      <div class="catalog-toolbar" id="product-results"><p><strong>${selected.length}</strong>개의 상품</p>
      <form class="catalog-controls" action="products.html" method="get"><input type="hidden" name="group" value="${escapeHtml(group)}">${material ? `<input type="hidden" name="material" value="${escapeHtml(material)}">` : ""}${collection && collection !== "all" ? `<input type="hidden" name="collection" value="${escapeHtml(collection)}">` : ""}
        <label class="type-filter"><span>상품 종류</span><select name="category"><option value="all">모든 종류</option>${filterTypes.map(([key, name]) => `<option value="${escapeHtml(key)}" ${category === key ? "selected" : ""}>${escapeHtml(name)}</option>`).join("")}</select></label>
        <label><span>정렬</span><select name="sort"><option value="catalog" ${sort === "catalog" ? "selected" : ""}>컬렉션 순</option><option value="name" ${sort === "name" ? "selected" : ""}>상품명 순</option></select></label>
        <div class="filter-actions"><button class="filter-apply" type="submit">적용</button>${category !== "all" || sort !== "catalog" ? `<a class="filter-reset" href="${resetUrl}">초기화</a>` : ""}</div>
      </form></div><div class="product-grid catalog-grid">${paging.items.map(productCard).join("")}</div>${paginationLinks(paging, query)}${selected.length ? "" : emptyState("조건에 맞는 상품이 없어요", "다른 상품 종류로 확인해보세요.", resetUrl, "필터 초기화")}</div>`;
    document.title = `${hero.title} | 루나앤슬립`;
  }

  // product.html?id=...의 ID를 기준으로 사진, 옵션, 상세 정보를 표시합니다.
  function renderProduct() {
    const product = byId.get(params.get("id"));
    if (!product) {
      main.innerHTML = `<div class="container">${pageHeading("상품을 찾을 수 없어요", "상품 목록에서 다시 선택해주세요.")}${emptyState("상품 정보가 없습니다", "주소가 잘못되었거나 상품 정보가 변경되었을 수 있어요.")}</div>`;
      document.title = "상품을 찾을 수 없습니다 | 루나앤슬립";
      return;
    }
    if (!product.referenceOnly)
      storeIds(
        "luna-recent",
        [
          product.id,
          ...readIds("luna-recent").filter((id) => id !== product.id),
        ].slice(0, 24),
      );
    const category = categoryNames[product.category] || "컬렉션";
    const returnUrl = product.referenceOnly
      ? "references.html"
      : `products.html?category=${product.category}`;
    const similar = products
      .filter(
        (item) =>
          item.id !== product.id && matchesCategory(item, product.category),
      )
      .slice(0, 4);
    const gallery = product.gallery?.length
      ? product.gallery
      : [{ src: product.image, alt: product.name }];
    const galleryMarkup = `<div class="product-gallery"><div class="product-page-photo"><img id="product-main-photo" src="${escapeHtml(gallery[0].src)}" alt="${escapeHtml(gallery[0].alt || product.name)}" width="1000" height="1000" fetchpriority="high"></div>${gallery.length > 1 ? `<div class="product-thumbnails" role="group" aria-label="상품 사진 선택">${gallery.map((photo, index) => `<button type="button" data-gallery-index="${index}" aria-label="상품 사진 ${index + 1} 보기" aria-pressed="${index === 0}"><img src="${escapeHtml(photo.src)}" alt="" width="100" height="100" loading="lazy"></button>`).join("")}</div><p id="gallery-status" class="sr-only" role="status"></p>` : ""}</div>`;
    const detailImages = (
      Array.isArray(product.detailImages) ? product.detailImages : []
    )
      .map((image) => (typeof image === "string" ? { src: image } : image))
      .filter((image) => image && typeof image.src === "string" && image.src);
    const detailGallery = (
      detailImages.length
        ? detailImages
        : [{ src: product.image, alt: `${product.name} 전체 이미지` }]
    )
      .map(
        (image, index) =>
          `<img src="${escapeHtml(image.src)}" alt="${escapeHtml(image.alt || `${product.name} 상세 이미지 ${index + 1}`)}" ${Number.isFinite(image.width) && Number.isFinite(image.height) ? `width="${image.width}" height="${image.height}"` : ""} loading="lazy" decoding="async" class="product-full-image">`,
      )
      .join("");
    main.innerHTML = `<div class="container product-page">
      <nav class="breadcrumb" aria-label="현재 위치"><a href="index.html">홈</a><span>/</span><a href="${returnUrl}">${product.referenceOnly ? "소싱 참고 컬렉션" : category}</a><span>/</span><span>${escapeHtml(product.name)}</span></nav>
      <div class="product-page-layout">${galleryMarkup}
      <section class="product-page-copy"><p class="eyebrow">${escapeHtml(category)}${product.collection === "26FW" ? " / 26FW" : ""}</p><h1>${escapeHtml(product.name)}</h1>${colorSwatches(product)}<p class="product-page-description">${escapeHtml(product.description)}</p>
      <div class="detail-price"><span>${product.referenceOnly ? "구분" : "판매가"}</span><strong>${priceLabel(product)}</strong></div>
      <p class="availability-note">${product.referenceOnly ? "상품 소싱과 디자인 검토를 위한 참고 이미지입니다. 현재 판매 상품이 아닙니다." : product.assetsConfirmed ? "구성과 규격은 아래 상세정보에서 확인하세요. 자사몰 판매가와 재고는 준비 중이며, 주문은 정식 판매 시작 후 이용할 수 있어요." : "상품의 색상·사이즈·판매 구성과 가격은 준비 중입니다. 주문은 정식 판매 시작 후 이용할 수 있어요."}</p>
      <div class="purchase-actions">${product.referenceOnly ? `<a class="solid-button" href="references.html">참고 목록으로</a>` : `<button class="solid-button purchase-pending" type="button" disabled>판매 준비 중</button><button class="outline-button" type="button" data-save="${product.id}" data-detail-save aria-pressed="${favorites.has(product.id)}">${icon("heart")}<span>${favorites.has(product.id) ? "관심상품 저장됨" : "관심상품 저장"}</span></button>`}</div>
      <p id="detail-status" class="detail-note" role="status"></p><a class="product-care-link" href="customer.html">상품 및 이용 안내</a></section></div>
      ${product.assetsConfirmed ? '<nav class="detail-section-links" aria-label="상세 안내 바로가기"><a href="#product-details">상품 상세</a><a href="#product-facts">상품 정보·배송 안내</a></nav>' : ""}
      <div class="product-information ${product.assetsConfirmed ? "has-official-details" : ""}"><section class="product-detail-section" id="product-details"><h2>${product.assetsConfirmed ? "상품 상세" : "상품 이야기"}</h2><p>${escapeHtml(product.description)}</p><div class="product-detail-gallery">${detailGallery}</div></section>
      <section class="product-facts" id="product-facts"><h2>상품 정보</h2><dl><div><dt>상품명</dt><dd>${escapeHtml(product.name)}</dd></div><div><dt>카테고리</dt><dd>${escapeHtml(category)}</dd></div><div><dt>상품 구성</dt><dd>${product.referenceOnly ? "소싱 참고용" : escapeHtml(product.providedSet || "상세 옵션 확정 후 안내")}</dd></div>${product.variantNames?.length ? `<div><dt>${escapeHtml(product.variantLabel)}</dt><dd>${product.variantNames.map(escapeHtml).join(" / ")}</dd></div>` : ""}${(product.facts || []).map((fact) => `<div><dt>${escapeHtml(fact.label)}</dt><dd>${escapeHtml(fact.value)}</dd></div>`).join("")}</dl><h2>배송·교환·반품</h2><p>배송 일정, 비용 및 교환·반품 기준은 정식 판매 전 고객센터에서 안내됩니다.</p><a class="underlined-link" href="customer.html?topic=delivery">고객센터에서 확인</a></section></div>
      ${similar.length && !product.referenceOnly ? `<section class="related-products"><div class="section-heading"><div><p class="eyebrow">ALSO FOR YOUR SPACE</p><h2>함께 둘러보세요</h2></div><a class="text-link" href="${returnUrl}">컬렉션 더 보기</a></div><div class="product-grid">${similar.map(productCard).join("")}</div></section>` : ""}
    </div>`;
    document.title = `${product.name} | 루나앤슬립`;
    let galleryRequest = 0;
    document.querySelectorAll("[data-gallery-index]").forEach((button) => {
      button.addEventListener("click", async () => {
        const request = ++galleryRequest;
        const photo = gallery[Number(button.dataset.galleryIndex)];
        const mainPhoto = document.querySelector("#product-main-photo");
        const status = document.querySelector("#gallery-status");
        mainPhoto.setAttribute("aria-busy", "true");
        const image = new Image();
        image.src = photo.src;
        try {
          await image.decode();
          if (request !== galleryRequest) return;
          mainPhoto.src = photo.src;
          mainPhoto.alt = photo.alt || product.name;
          document.querySelectorAll("[data-gallery-index]").forEach((item) =>
            item.setAttribute("aria-pressed", String(item === button)),
          );
          status.textContent = `${Number(button.dataset.galleryIndex) + 1}번째 상품 사진`;
        } catch {
          if (request === galleryRequest)
            status.textContent = "사진을 불러오지 못했어요. 다시 선택해주세요.";
        } finally {
          if (request === galleryRequest) mainPhoto.removeAttribute("aria-busy");
        }
      });
    });
  }

  // 검색어를 URL에 유지해 새로고침이나 페이지 이동 후에도 결과를 복원합니다.
  function renderSearch() {
    const initial = params.get("q") || "";
    main.innerHTML = `<div class="container search-page">${pageHeading("당신의 편안함을 찾아보세요", "상품명 또는 카테고리로 검색할 수 있어요.", "FIND YOUR COMFORT")}<form class="page-search-form" action="search.html" method="get"><label class="sr-only" for="search-query">검색어</label><input id="search-query" name="q" type="search" value="${escapeHtml(initial)}" placeholder="구스, 극세사, 담요, 소파패드" autocomplete="off"><button type="submit" aria-label="검색">${icon("search")}</button></form><div id="product-results"><p class="search-summary" id="search-summary" aria-live="polite"></p><div class="product-grid" id="search-products"></div><div id="search-pagination"></div></div></div>`;
    const input = document.querySelector("#search-query");
    const update = (requestedPage = params.get("page")) => {
      const query = input.value.trim().toLocaleLowerCase("ko");
      const selected = products.filter((product) =>
        `루나앤슬립 ${product.name} ${(product.categories || [product.category]).map((key) => categoryNames[key] || "").join(" ")} ${product.collection || ""}`
          .toLocaleLowerCase("ko")
          .includes(query),
      );
      document.querySelector("#search-summary").textContent = query
        ? `‘${input.value.trim()}’ 검색 결과 ${selected.length}개`
        : `전체 컬렉션 ${products.length}개`;
      const paging = paginate(selected, requestedPage);
      const searchParams = new URLSearchParams({ q: input.value.trim() });
      document.querySelector("#search-pagination").innerHTML = paginationLinks(
        paging,
        searchParams,
      );
      document.querySelector("#search-products").innerHTML = selected.length
        ? paging.items.map(productCard).join("")
        : '<p class="search-empty">검색 결과가 없어요. 다른 상품명으로 찾아보세요.</p>';
    };
    input.addEventListener("input", () => {
      const searchParams = new URLSearchParams({ q: input.value.trim() });
      history.replaceState(null, "", `search.html?${searchParams}`);
      update(1);
    });
    update();
  }

  // 저장된 상품 ID를 실제 상품 데이터와 연결해 관심상품 또는 최근 본 목록을 표시합니다.
  function renderSaved() {
    const isFavorites = page === "favorites";
    const selected = (isFavorites ? [...favorites] : readIds("luna-recent"))
      .map((id) => byId.get(id))
      .filter(Boolean);
    const paging = paginate(selected);
    main.innerHTML = `<div class="container saved-page">${pageHeading(isFavorites ? "관심상품" : "최근 본 상품", isFavorites ? "마음에 담아둔 편안함. 이 브라우저에 저장한 상품이에요." : "최근에 살펴본 상품을 다시 만나보세요.", "YOUR COLLECTION")}<div class="catalog-toolbar" id="product-results"><p>${selected.length}개의 상품</p><a href="products.html" class="text-link">계속 둘러보기</a></div>${selected.length ? `<div class="product-grid">${paging.items.map(productCard).join("")}</div>${paginationLinks(paging)}` : emptyState(isFavorites ? "아직 저장한 상품이 없어요" : "아직 살펴본 상품이 없어요", isFavorites ? "상품의 하트 버튼을 눌러 취향을 모아보세요." : "컬렉션에서 마음에 드는 상품을 확인해보세요.")}</div>`;
  }

  // 확정되지 않은 고객센터 운영 정책은 실제 약속처럼 보이지 않게 안내합니다.
  function renderCustomer() {
    const topic = params.get("topic") || "all";
    const faqs = [
      {
        id: "shopping",
        question: "지금 상품을 주문할 수 있나요?",
        answer:
          "현재는 공식 브랜드몰 화면을 검토하는 단계입니다. 상품 가격과 옵션이 준비되면 주문과 결제 서비스를 제공할 예정이에요.",
      },
      {
        id: "delivery",
        question: "배송비와 배송 기간은 어떻게 되나요?",
        answer:
          "배송비와 출고 일정은 판매 운영 정책을 확정한 뒤 상품 페이지와 이곳에서 안내할 예정입니다.",
      },
      {
        id: "returns",
        question: "교환·반품은 어떻게 신청하나요?",
        answer:
          "교환·반품 가능 기간, 비용 및 접수 방법은 정식 오픈 전에 안내됩니다. 현재는 실제 주문이 생성되지 않습니다.",
      },
      {
        id: "products",
        question: "상품의 색상과 구성을 자세히 알고 싶어요.",
        answer:
          "상품 페이지에서 제품 사진과 설명을 확인할 수 있어요. 사진은 연출 이미지이며, 실제 선택 가능한 색상·사이즈·구성은 판매 정보가 준비되면 안내됩니다.",
      },
      {
        id: "saved",
        question: "관심상품은 어디에 저장되나요?",
        answer:
          "현재는 사용 중인 브라우저에 저장됩니다. 다른 기기나 브라우저와 연동되지 않으며 브라우저 데이터를 지우면 기록이 사라질 수 있어요.",
      },
    ];
    main.innerHTML = `<div class="container service-page">${pageHeading("고객센터", "루나앤슬립을 이용하며 궁금한 내용을 확인하세요.", "CUSTOMER CARE")}<div class="care-intro"><div><p class="eyebrow">WE ARE HERE FOR YOU</p><h2>편안한 쇼핑을 위한 안내</h2><p>고객센터 연락처와 운영시간은 정식 오픈 시 안내됩니다.</p></div><a class="outline-button" href="orders.html">주문조회</a></div><section class="faq-section"><h2>자주 묻는 질문</h2>${faqs.map((faq) => `<details class="faq-item" ${topic === faq.id ? "open" : ""}><summary>${faq.question}<span aria-hidden="true">+</span></summary><p>${faq.answer}</p></details>`).join("")}</section></div>`;
  }

  // 회원·주문·장바구니 서버가 없는 상태를 준비 안내 화면으로 표시합니다.
  function renderAccount() {
    const title = {
      login: "로그인",
      signup: "회원가입",
      account: "마이페이지",
      orders: "주문조회",
      cart: "장바구니",
    }[page];
    if (["login", "signup"].includes(page)) {
      const signingUp = page === "signup";
      main.innerHTML = `<div class="container account-page">${pageHeading(title, signingUp ? "루나앤슬립과 더 가까워지는 시작." : "당신의 편안한 일상으로.", "WELCOME TO LUNA AND SLEEP")}<div class="account-form-shell"><p class="service-notice">회원 서비스 준비 중입니다. 지금은 정보를 입력하거나 계정을 만들 수 없어요.</p><fieldset disabled><legend class="sr-only">${title} 입력 항목</legend>${signingUp ? '<label>이름<input type="text" placeholder="이름" autocomplete="off"></label>' : ""}<label>이메일<input type="email" placeholder="이메일 주소" autocomplete="off"></label><label>비밀번호<input type="password" placeholder="비밀번호" autocomplete="off"></label>${signingUp ? '<label>비밀번호 확인<input type="password" placeholder="비밀번호를 다시 입력하세요" autocomplete="off"></label>' : ""}<button type="button" class="solid-button" disabled>${title} 준비 중</button></fieldset><div class="account-bottom"><span>${signingUp ? "이미 회원이신가요?" : "루나앤슬립이 처음이신가요?"}</span><a href="${signingUp ? "login.html" : "signup.html"}">${signingUp ? "로그인" : "회원가입"}</a></div></div></div>`;
      return;
    }
    const copy = {
      account: [
        "나의 루나앤슬립",
        "회원 서비스는 준비 중이에요. 지금은 관심상품과 최근 본 상품을 둘러볼 수 있습니다.",
      ],
      orders: [
        "주문 조회 서비스 준비 중",
        "정식 오픈 후 이곳에서 주문 내역과 배송 상태를 확인할 수 있어요.",
      ],
      cart: [
        "장바구니가 비어 있어요",
        "상품 가격과 옵션이 준비되면 장바구니와 주문 서비스를 이용할 수 있어요.",
      ],
    }[page];
    main.innerHTML = `<div class="container account-page wide">${pageHeading(title, "", "YOUR LUNA AND SLEEP")}${emptyState(copy[0], copy[1])}<nav class="account-shortcuts" aria-label="나의 쇼핑 메뉴"><a href="favorites.html">관심상품</a><a href="recent.html">최근 본 상품</a><a href="customer.html">고객센터</a>${page === "account" ? '<a href="login.html">로그인</a>' : ""}</nav></div>`;
  }

  // 약관과 개인정보 안내는 정식 운영 정책이 정해지기 전 준비 상태로 보여줍니다.
  function renderPolicy() {
    const privacy = params.get("type") === "privacy";
    const title = privacy ? "개인정보처리방침" : "이용약관";
    main.innerHTML = `<div class="container policy-page">${pageHeading(title, "정식 서비스 운영 전 안내드립니다.")}<div class="policy-content"><h2>${title} 준비 중</h2><p>${privacy ? "정식 서비스의 개인정보 처리 항목과 운영 정책이 확정되면 상세 내용을 안내합니다. 현재 회원가입·주문 정보는 입력받지 않으며, 관심상품과 최근 본 상품은 사용 중인 브라우저에만 저장됩니다." : "상품 판매와 서비스 운영 정책이 확정되면 이용약관을 안내합니다. 현재 화면은 검토용 초안이며 실제 주문·결제 서비스는 제공하지 않습니다."}</p><a class="underlined-link" href="customer.html">고객센터 안내 보기</a></div></div>`;
    document.title = `${title} | 루나앤슬립`;
  }

  // 소싱 참고 자료를 판매 상품과 구분해 별도 목록으로 표시합니다.
  function renderReferences() {
    main.innerHTML = `<div class="container references-page">${pageHeading("소싱 참고 컬렉션", "새로운 상품 구성을 검토하기 위한 참고 이미지입니다.", "SOURCING REFERENCES")}<p class="service-notice">아래 ${references.length}개 항목은 카탈로그의 소싱 참고 자료이며, 현재 판매 상품이 아닙니다.</p><div class="product-grid">${references.map(productCard).join("")}</div></div>`;
  }

  // body의 data-page 값과 화면 생성 함수를 연결합니다.
  const renderers = {
    products: renderCatalog,
    product: renderProduct,
    search: renderSearch,
    favorites: renderSaved,
    recent: renderSaved,
    customer: renderCustomer,
    login: renderAccount,
    signup: renderAccount,
    account: renderAccount,
    orders: renderAccount,
    cart: renderAccount,
    policy: renderPolicy,
    references: renderReferences,
  };
  renderers[page]?.();
  if (page === "favorites")
    window.addEventListener("favorites:change", renderSaved);
})();
