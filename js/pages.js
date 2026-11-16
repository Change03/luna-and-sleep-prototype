(() => {
  "use strict";
  // URL과 data-page 값을 읽어 상품 목록·상세·검색 같은 본문을 생성합니다.
  const {
    products,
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
  function productGalleryPhotos(product, variant = null) {
    const extra = Array.isArray(variant?.gallery) ? variant.gallery : [];
    const custom = !!variant?.image || extra.length > 0;
    const label = custom ? `${product.name} · ${variant.name}` : product.name;
    const seen = new Set();
    const photos = custom
      ? [...(variant.image ? [{ src: variant.image, alt: label }] : []), ...extra]
      : [{ src: product.image, alt: label }, ...(Array.isArray(product.gallery) ? product.gallery : [])];
    return photos.map(photo => typeof photo === "string" ? { src: photo, alt: "" } : photo).filter(photo => {
      if (!photo || typeof photo.src !== "string" || !photo.src) return false;
      const key = new URL(photo.src, location.href).href;
      if (seen.has(key)) return false;
      seen.add(key); return true;
    }).map((photo, index) => ({ src: photo.src, alt: photo.alt || `${label} · 사진 ${index + 1}` }));
  }

  function mountProductGallery(product, root) {
    const mainPhoto = root.querySelector("#product-main-photo");
    const thumbnails = root.querySelector(".product-thumbnails");
    const status = root.querySelector("#gallery-status");
    const placeholder = root.querySelector(".product-photo-status");
    let photos = productGalleryPhotos(product), requestId = 0;
    const updateThumbnails = (selected = -1) => {
      thumbnails.innerHTML = photos.map((photo, index) => `<button type="button" data-gallery-index="${index}" aria-label="${escapeHtml(photo.alt)} 보기" aria-pressed="${index === selected}"><img src="${escapeHtml(photo.src)}" alt="" width="100" height="100" loading="lazy"></button>`).join("");
      thumbnails.hidden = photos.length < 2;
    };
    async function selectPhoto(index) {
      const photo = photos[index];
      if (!photo) return false;
      const request = ++requestId;
      mainPhoto.hidden = true;
      mainPhoto.setAttribute("aria-busy", "true");
      placeholder.hidden = false; placeholder.textContent = "사진을 불러오고 있어요.";
      status.textContent = "사진을 불러오고 있어요.";
      thumbnails.querySelectorAll("[data-gallery-index]").forEach(button => button.setAttribute("aria-pressed", "false"));
      const image = new Image(); image.src = photo.src;
      try {
        await image.decode();
        if (request !== requestId) return null;
        mainPhoto.src = photo.src; mainPhoto.alt = photo.alt; mainPhoto.hidden = false;
        placeholder.hidden = true; status.textContent = photo.alt;
        thumbnails.querySelectorAll("[data-gallery-index]").forEach(button => button.setAttribute("aria-pressed", String(Number(button.dataset.galleryIndex) === index)));
        return true;
      } catch {
        if (request !== requestId) return null;
        placeholder.textContent = "사진을 불러오지 못했어요. 다른 사진을 선택하거나 잠시 후 다시 시도해 주세요.";
        status.textContent = placeholder.textContent;
        return false;
      } finally { if (request === requestId) mainPhoto.removeAttribute("aria-busy"); }
    }
    function setVariant(variant = null) {
      photos = productGalleryPhotos(product, variant);
      updateThumbnails();
      return selectPhoto(0);
    }
    thumbnails.addEventListener("click", event => {
      const button = event.target.closest("[data-gallery-index]");
      if (button && thumbnails.contains(button)) selectPhoto(Number(button.dataset.galleryIndex));
    });
    updateThumbnails(0);
    return { setVariant, reset: () => setVariant(), selectPhoto };
  }

  function renderProduct() {
    const product = byId.get(params.get("id"));
    if (!product) {
      main.innerHTML = `<div class="container">${pageHeading("상품을 찾을 수 없어요", "상품 목록에서 다시 선택해주세요.")}${emptyState("상품 정보가 없습니다", "주소가 잘못되었거나 상품 정보가 변경되었을 수 있어요.")}</div>`;
      document.title = "상품을 찾을 수 없습니다 | 루나앤슬립";
      return;
    }
    storeIds(
      "luna-recent",
      [
        product.id,
        ...readIds("luna-recent").filter((id) => id !== product.id),
      ].slice(0, 24),
    );
    const category = categoryNames[product.category] || "컬렉션";
    const returnUrl = `products.html?category=${product.category}`;
    const similar = products
      .filter(
        (item) =>
          item.id !== product.id && matchesCategory(item, product.category),
      )
      .slice(0, 4);
    const gallery = productGalleryPhotos(product);
    const galleryMarkup = `<div class="product-gallery"><div class="product-page-photo"><img id="product-main-photo" src="${escapeHtml(gallery[0].src)}" alt="${escapeHtml(gallery[0].alt)}" width="1000" height="1000" fetchpriority="high"><p class="product-photo-status" aria-hidden="true" hidden></p></div><div class="product-thumbnails" role="group" aria-label="상품 사진 선택" hidden></div><p id="gallery-status" class="sr-only" role="status"></p></div>`;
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
      <nav class="breadcrumb" aria-label="현재 위치"><a href="index.html">홈</a><span>/</span><a href="${returnUrl}">${category}</a><span>/</span><span>${escapeHtml(product.name)}</span></nav>
      <div class="product-page-layout">${galleryMarkup}
      <section class="product-page-copy"><p class="eyebrow">${escapeHtml(category)}${product.collection === "26FW" ? " / 26FW" : ""}</p><h1>${escapeHtml(product.name)}</h1>${colorSwatches(product)}<p class="product-page-description">${escapeHtml(product.description)}</p>
      <div class="detail-price"><span>판매가</span><strong>${priceLabel(product)}</strong></div>
      <p class="availability-note">${product.assetsConfirmed ? "구성과 규격은 아래 상세정보에서 확인하세요. 자사몰 판매가와 재고는 준비 중이며, 주문은 정식 판매 시작 후 이용할 수 있어요." : "상품의 색상·사이즈·판매 구성과 가격은 준비 중입니다. 주문은 정식 판매 시작 후 이용할 수 있어요."}</p>
      <div class="purchase-actions"><button class="solid-button purchase-pending" type="button" disabled>판매 준비 중</button><button class="outline-button" type="button" data-save="${product.id}" data-detail-save aria-pressed="${favorites.has(product.id)}">${icon("heart")}<span>${favorites.has(product.id) ? "관심상품 저장됨" : "관심상품 저장"}</span></button></div>
      <p id="detail-status" class="detail-note" role="status"></p><a class="product-care-link" href="customer.html">상품 및 이용 안내</a></section></div>
      ${product.assetsConfirmed ? '<nav class="detail-section-links" aria-label="상세 안내 바로가기"><a href="#product-details">상품 상세</a><a href="#product-facts">상품 정보·배송 안내</a></nav>' : ""}
      <div class="product-information ${product.assetsConfirmed ? "has-official-details" : ""}"><section class="product-detail-section" id="product-details"><h2>${product.assetsConfirmed ? "상품 상세" : "상품 이야기"}</h2><p>${escapeHtml(product.description)}</p>${product.detailHtml ? `<iframe class="product-html-detail" title="${escapeHtml(product.name)} 상세 설명" src="/api/products/${encodeURIComponent(product.id)}/detail" sandbox="allow-same-origin" referrerpolicy="no-referrer"></iframe>` : `<div class="product-detail-gallery">${detailGallery}</div>`}</section>
      <section class="product-facts" id="product-facts"><h2>상품 정보</h2><dl><div><dt>상품명</dt><dd>${escapeHtml(product.name)}</dd></div><div><dt>카테고리</dt><dd>${escapeHtml(category)}</dd></div><div><dt>상품 구성</dt><dd>${escapeHtml(product.providedSet || "상세 옵션 확정 후 안내")}</dd></div>${product.variantNames?.length ? `<div><dt>${escapeHtml(product.variantLabel)}</dt><dd>${product.variantNames.map(escapeHtml).join(" / ")}</dd></div>` : ""}${(product.facts || []).map((fact) => `<div><dt>${escapeHtml(fact.label)}</dt><dd>${escapeHtml(fact.value)}</dd></div>`).join("")}</dl><h2>배송·교환·반품</h2><p>주문 전 배송비와 배송·교환·반품 안내를 확인해주세요.</p><a class="underlined-link" href="policy.html?type=refund">배송·교환·반품 안내</a></section></div>
      ${similar.length ? `<section class="related-products"><div class="section-heading"><div><p class="eyebrow">ALSO FOR YOUR SPACE</p><h2>함께 둘러보세요</h2></div><a class="text-link" href="${returnUrl}">컬렉션 더 보기</a></div><div class="product-grid">${similar.map(productCard).join("")}</div></section>` : ""}
    </div>`;
    document.title = `${product.name} | 루나앤슬립`;
    const detailFrame = document.querySelector(".product-html-detail");
    let detailObserver;
    detailFrame?.addEventListener("load", () => {
      detailObserver?.disconnect();
      const section = document.querySelector("#product-details");
      section.querySelector("[data-detail-load-note]")?.remove();
      const showNote = (text) => {
        let note = section.querySelector("[data-detail-load-note]");
        if (!note) { note = document.createElement("p"); note.dataset.detailLoadNote = "true"; note.className = "detail-note"; note.setAttribute("role", "status"); detailFrame.before(note); }
        note.textContent = text;
      };
      try {
        const content = detailFrame.contentDocument;
        if (content?.URL === "about:blank") return;
        if (!content?.body?.hasAttribute("data-luna-detail")) throw new Error("DETAIL_UNAVAILABLE");
        detailFrame.hidden = false; detailFrame.style.display = "block";
        section.querySelector(".product-detail-gallery")?.remove();
        const resize = () => {
          const body = content.body;
          detailFrame.style.height = `${Math.max(320, Math.ceil(Math.max(body.scrollHeight, body.getBoundingClientRect().height) + Math.max(0, body.getBoundingClientRect().top)))}px`;
        };
        resize();
        detailObserver = new ResizeObserver(resize); detailObserver.observe(content.body);
        content.querySelectorAll("img").forEach(image => {
          const failed = () => showNote("상세 사진 일부를 불러오지 못했어요. 잠시 후 새로고침해 주세요.");
          if (image.complete && image.naturalWidth === 0) failed();
          image.addEventListener("load", resize, { once: true });
          image.addEventListener("error", failed, { once: true });
        });
      } catch {
        detailFrame.hidden = true; detailFrame.style.display = "none";
        showNote("상세 설명을 불러오지 못해 보관된 상품 사진을 보여드려요. 잠시 후 새로고침해 주세요.");
        if (!section.querySelector(".product-detail-gallery")) {
          const fallback = document.createElement("div"); fallback.className = "product-detail-gallery"; fallback.innerHTML = detailGallery; detailFrame.after(fallback);
        }
      }
    });
    window.LunaProductGallery = mountProductGallery(product, document.querySelector(".product-gallery"));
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

  // body의 data-page 값과 화면 생성 함수를 연결합니다.
  const renderers = {
    products: renderCatalog,
    product: renderProduct,
    search: renderSearch,
    favorites: renderSaved,
    recent: renderSaved,
  };
  renderers[page]?.();
  if (page === "favorites")
    window.addEventListener("favorites:change", renderSaved);
})();
