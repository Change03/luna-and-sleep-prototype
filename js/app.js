(() => {
  "use strict";
  // 상품 데이터와 공통 기능을 준비합니다. 페이지별 본문 생성은 pages.js가 담당합니다.
  const site = window.LUNA_SITE;
  const products = window.LUNA_CATALOG;
  const byId = new Map(products.map((item) => [item.id, item]));
  const categoryNames = {
    all: "전체상품",
    cooling: "여름 냉감",
    winter: "겨울 극세사",
    bedding: "이불·침구",
    blanket: "담요",
    pad: "침대패드",
    pillow: "베개·베개커버",
    sofa: "소파패드",
    rug: "카페트·매트",
    lifestyle: "생활소품",
    mattress: "매트리스",
    living: "리빙 컬렉션",
  };
  const page = document.body.dataset.page;

  // HTML에 들어가는 특수 문자를 이스케이프해 텍스트가 태그로 해석되지 않게 합니다.
  function escapeHtml(value) {
    return String(value ?? "").replace(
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
  }
  // 관심상품과 최근 본 상품의 ID 목록을 브라우저 저장소에서 읽습니다.
  function readIds(key) {
    try {
      const values = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(values)
        ? [...new Set(values.filter((id) => byId.has(id)))]
        : [];
    } catch {
      return [];
    }
  }
  function storeIds(key, values) {
    try {
      localStorage.setItem(key, JSON.stringify(values));
      return true;
    } catch {
      return false;
    }
  }
  const favorites = new Set(readIds("luna-favorites"));
  function icon(name) {
    return `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  }
  // 가격이 미정이거나 판매용이 아닌 상품에 알맞은 안내를 표시합니다.
  function priceLabel(product) {
    const prices = (product.variants || []).filter((variant) => variant.active !== false && Number.isFinite(variant.price)).map((variant) => variant.price);
    const price = prices.length ? Math.min(...prices) : product.price;
    return Number.isFinite(price)
      ? `${price.toLocaleString("ko-KR")}원${new Set(prices).size > 1 ? "부터" : ""}`
      : "판매가 준비 중";
  }
  function colorSwatches(product) {
    if (product.variantNames?.length)
      return `<span class="product-variants"><span class="variant-caption">${escapeHtml(product.variantLabel)}</span><span class="variant-list">${product.variantNames.map((name) => `<span class="variant-name">${escapeHtml(name)}</span>`).join("")}</span></span>`;
    const confirmed =
      product.colors?.status === "confirmed" && product.colors.items?.length;
    const values = confirmed
      ? product.colors.items
      : site.colorPreviews?.[product.id] || [];
    if (!values.length)
      return '<span class="product-colors-pending">색상 준비 중</span>';
    const label = confirmed ? "색상 옵션" : "색상 예시 · 실제 옵션 확정 전";
    return `<span class="product-colors" ${confirmed ? "" : 'data-color-preview="true"'}><span class="color-swatches" role="list" aria-label="${label}">${values.map((value) => `<span role="listitem" class="color-swatch" style="--swatch:${/^#[0-9a-f]{6}$/i.test(value.hex) ? value.hex : "#dddddd"}" title="${escapeHtml(value.name)}"><span class="sr-only">${escapeHtml(value.name)}</span></span>`).join("")}</span><span class="color-caption">${label}</span></span>`;
  }
  // 상품 데이터 한 건을 목록에서 쓰는 카드 HTML로 변환합니다.
  function productCard(product) {
    const name = escapeHtml(product.name);
    return `<article class="product-card ${product.assetsConfirmed ? "product-card-supplied" : ""}">
      <a class="product-open" href="product.html?id=${encodeURIComponent(product.id)}" aria-label="${name} 상세 보기">
        <span class="product-image-wrap"><img class="product-image" src="${escapeHtml(product.image)}" alt="${name}" width="600" height="600" loading="lazy">${product.badge ? `<span class="product-badge">${escapeHtml(product.badge)}</span>` : ""}</span>
        <span class="product-info"><span class="product-brand">${escapeHtml(categoryNames[product.category] || "리빙 컬렉션")}</span><span class="product-name">${name}</span><span class="product-price">${priceLabel(product)}</span>${colorSwatches(product)}</span>
      </a>
      <button class="product-save" type="button" data-save="${product.id}" aria-label="${name} 관심상품" aria-pressed="${favorites.has(product.id)}">${icon("heart")}</button>
    </article>`;
  }
  // 상품의 기본 품목뿐 아니라 보조 분류와 겨울용 소재 태그도 검색합니다.
  function matchesCategory(product, category) {
    const categories = product.categories || [product.category];
    if (category === "all") return true;
    if (category === "winter")
      return categories.includes("winter") || (product.materialTags || []).includes("microfiber");
    if (category === "living")
      return categories.some((value) =>
        ["sofa", "blanket", "rug", "lifestyle"].includes(value),
      );
    return categories.includes(category);
  }
  // 목록 URL에서 쓰는 그룹 이름과 포함될 품목을 연결합니다.
  const productGroups = {
    all: { name: "전체상품", types: [] },
    sleep: { name: "Sleep", types: ["bedding", "pad", "pillow", "mattress"] },
    bedding: { name: "이불·침구", types: ["bedding", "pad", "mattress"] },
    living: { name: "Living", types: ["sofa", "blanket", "rug", "lifestyle"] },
    cooling: { name: "여름 냉감", types: ["cooling"] },
    blanket: { name: "담요", types: ["blanket"] },
    winter: { name: "겨울 극세사", types: ["winter"] },
  };
  // URL의 group, category, collection 값을 목록의 필터 조건으로 정리합니다.
  function catalogContext(params) {
    let group = Object.hasOwn(productGroups, params.get("group"))
      ? params.get("group")
      : "all";
    let category = Object.hasOwn(categoryNames, params.get("category"))
      ? params.get("category")
      : "all";
    if (group === "all" && ["cooling", "winter"].includes(category)) {
      group = category;
      category = "all";
    }
    const collection = ["fw", "best", "homeshopping"].includes(
      params.get("collection"),
    )
      ? params.get("collection")
      : "";
    const material = ["cotton", "microfiber", "cooling"].includes(params.get("material")) ? params.get("material") : "";
    return { group, category, collection, material, fw: collection === "fw" };
  }
  function matchesGroup(product, group) {
    return (
      group === "all" ||
      productGroups[group].types.some((type) => matchesCategory(product, type))
    );
  }
  function matchesMaterial(product, material) {
    if (material === "cotton") return (product.materialTags || []).includes("cotton") || /순면/.test(product.name);
    if (material === "microfiber") return (product.materialTags || []).includes("microfiber");
    if (material === "cooling") return (product.materialTags || []).includes("cooling") || (product.categories || [product.category]).includes("cooling");
    return true;
  }
  function matchesCollection(product, collection) {
    if (collection === "fw") return product.collection === "26FW";
    if (collection === "best") return Number.isFinite(product.bestRank) && product.bestRank > 0 || (site.bestProductIds || []).includes(product.id);
    if (collection === "homeshopping")
      return (product.channels || []).includes("homeshopping");
    return true;
  }
  // 현재 필터에 맞는 카테고리 배너를 고르고 없으면 전체상품 배너를 사용합니다.
  function catalogHero(context) {
    const material = site.materialTiles?.find((item) => item.id === context.material);
    if (material) return { ...material, eyebrow: material.english, title: material.title + " 컬렉션", description: material.title + " 소재의 상품을 만나보세요.", fit: "contain" };
    const key =
      context.collection ||
      (["winter", "cooling"].includes(context.group)
        ? context.group
        : context.category !== "all"
          ? context.category
          : context.group);
    return site.categoryHeroes[key] || site.categoryHeroes.all;
  }
  if (page === "products") {
    const context = catalogContext(new URLSearchParams(location.search));
    document.querySelectorAll(".category-links a").forEach((link) => {
      link.removeAttribute("aria-current");
      if (
        context.collection
          ? link.dataset.collection === context.collection
          : link.dataset.category ===
            (["winter", "cooling"].includes(context.group)
              ? context.group
              : context.category)
      )
        link.setAttribute("aria-current", "page");
    });
    if (
      !context.collection &&
      !["cooling", "winter"].includes(context.category) &&
      !["cooling", "winter"].includes(context.group)
    )
      document
        .querySelector("[data-nav-categories]")
        ?.setAttribute("aria-current", "page");
  }

  function pageHeading(title, description, eyebrow = "LUNA AND SLEEP") {
    return `<header class="page-heading"><p class="breadcrumb"><a href="index.html">홈</a><span>/</span>${escapeHtml(title)}</p><p class="eyebrow">${eyebrow}</p><h1>${escapeHtml(title)}</h1>${description ? `<p class="page-description">${escapeHtml(description)}</p>` : ""}</header>`;
  }
  function emptyState(
    title,
    text,
    link = "products.html",
    label = "컬렉션 둘러보기",
  ) {
    return `<div class="empty-state">${icon("bag")}<h2>${title}</h2><p>${text}</p><a class="solid-button" href="${link}">${label}</a></div>`;
  }
  // 잠시 보여주는 상태 안내 문구입니다. 여러 번 호출되면 닫힘 시간을 다시 셉니다.
  function showToast(message) {
    const toast = document.querySelector("#toast");
    toast.textContent = message;
    toast.classList.add("is-visible");
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(
      () => toast.classList.remove("is-visible"),
      2600,
    );
  }
  // 관심상품 상태를 브라우저에 저장하고 다른 화면에 변경 사실을 알립니다.
  function toggleFavorite(id) {
    if (!byId.has(id)) return;
    favorites.has(id) ? favorites.delete(id) : favorites.add(id);
    const saved = favorites.has(id);
    const persisted = storeIds("luna-favorites", [...favorites]);
    document.querySelectorAll(`[data-save="${id}"]`).forEach((button) => {
      button.setAttribute("aria-pressed", String(saved));
      if (button.hasAttribute("data-detail-save"))
        button.querySelector("span").textContent = saved
          ? "관심상품 저장됨"
          : "관심상품 저장";
    });
    const message = saved
      ? persisted
        ? "이 브라우저에 관심상품을 저장했어요."
        : "현재 화면에서 관심상품을 선택했어요."
      : "관심상품에서 해제했어요.";
    const status = document.querySelector("#detail-status");
    if (status) status.textContent = message;
    else showToast(message);
    window.dispatchEvent(new CustomEvent("favorites:change"));
  }

  window.Luna = {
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
    productGroups,
    catalogContext,
    matchesGroup,
    matchesCollection,
    matchesMaterial,
    catalogHero,
    colorSwatches,
    pageHeading,
    emptyState,
    showToast,
  };

  // 캐러셀 자동 재생은 화면이 보이고 사용자가 조작하지 않을 때만 진행합니다.
  function setupAutoplay(
    surface,
    controls,
    advance,
    hasMore = () => true,
    intervalMs = site.hero.intervalMs,
  ) {
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    let interacting = false;
    let timer;
    const canPlay = () =>
      !reducedMotion.matches &&
      visible &&
      !interacting &&
      !document.hidden &&
      !surface.matches(":hover") &&
      !surface.querySelector(":focus-visible") &&
      !surface.matches(":focus-visible") &&
      !controls.matches(":hover") &&
      !controls.querySelector(":focus-visible") &&
      !document.querySelector("dialog[open]") &&
      !document.querySelector(".category-menu:not([hidden])") &&
      hasMore();
    const restart = () => {
      clearTimeout(timer);
      if (reducedMotion.matches || !visible || document.hidden || !hasMore())
        return;
      timer = setTimeout(() => {
        if (canPlay()) advance();
        restart();
      }, intervalMs);
    };
    [surface, controls].forEach((element) => {
      element.addEventListener("pointerenter", restart);
      element.addEventListener("pointerleave", restart);
      element.addEventListener("focusin", restart);
      element.addEventListener("focusout", restart);
    });
    document.addEventListener("visibilitychange", restart);
    reducedMotion.addEventListener("change", restart);
    new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting && entry.intersectionRatio >= 0.35;
        restart();
      },
      { threshold: [0, 0.35] },
    ).observe(surface);
    return {
      restart,
      setInteracting(value) {
        interacting = value;
        restart();
      },
    };
  }

  // 마우스나 터치로 끄는 동작을 캐러셀의 좌우 이동으로 바꿉니다.
  function setupDrag(surface, { onStart, onMove, onEnd, nativeTouch = false }) {
    let gesture;
    let suppressClickUntil = 0;
    surface.addEventListener("dragstart", (event) => event.preventDefault());
    surface.addEventListener("pointerdown", (event) => {
      if (
        !event.isPrimary ||
        event.button !== 0 ||
        event.target.closest("button, input")
      )
        return;
      suppressClickUntil = 0;
      onStart();
      if (nativeTouch && event.pointerType === "touch") return;
      gesture = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        dragging: false,
      };
    });
    surface.addEventListener("pointermove", (event) => {
      if (!gesture || gesture.id !== event.pointerId) return;
      const dx = event.clientX - gesture.x;
      const dy = event.clientY - gesture.y;
      if (!gesture.dragging) {
        if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) {
          gesture = null;
          onEnd(0, false);
          return;
        }
        if (Math.abs(dx) < 8) return;
        gesture.dragging = true;
        surface.setPointerCapture(event.pointerId);
        surface.classList.add("is-dragging");
      }
      event.preventDefault();
      onMove(dx);
    });
    const finish = (event) => {
      const previous = gesture;
      if (previous && previous.id !== event.pointerId) return;
      gesture = null;
      surface.classList.remove("is-dragging");
      if (previous?.dragging) suppressClickUntil = performance.now() + 400;
      if (surface.hasPointerCapture(event.pointerId))
        surface.releasePointerCapture(event.pointerId);
      onEnd(
        previous ? event.clientX - previous.x : 0,
        Boolean(previous?.dragging) && event.type !== "pointercancel",
      );
    };
    surface.addEventListener("pointerup", finish);
    surface.addEventListener("pointercancel", finish);
    surface.addEventListener("lostpointercapture", () => {
      if (!gesture) return;
      if (gesture.dragging) suppressClickUntil = performance.now() + 400;
      gesture = null;
      surface.classList.remove("is-dragging");
      onEnd(0, false);
    });
    surface.addEventListener("pointerleave", () => {
      if (gesture && !gesture.dragging) {
        gesture = null;
        onEnd(0, false);
      }
    });
    surface.addEventListener(
      "click",
      (event) => {
        if (performance.now() < suppressClickUntil) {
          event.preventDefault();
          event.stopImmediatePropagation();
          suppressClickUntil = 0;
        }
      },
      true,
    );
  }

  // 상품 가로 목록의 드래그, 키보드, 이동 버튼과 진행 표시를 연결합니다.
  function setupProductRail(track) {
    const title = document.getElementById(
      track.getAttribute("aria-labelledby"),
    ).textContent;
    const cards = [...track.children];
    track.tabIndex = 0;
    track.setAttribute("role", "region");
    track.setAttribute("aria-roledescription", "상품 슬라이드");
    const controls = document.createElement("div");
    controls.className = "product-rail-controls";
    controls.innerHTML = `<button class="rail-arrow rail-previous" type="button" aria-label="${escapeHtml(title)} 이전 상품" aria-controls="${track.id}">${icon("chevron")}</button><label class="rail-bar-label"><span class="sr-only">${escapeHtml(title)} 가로 이동</span><input class="rail-bar" type="range" min="0" max="1000" value="0" aria-controls="${track.id}"></label><button class="rail-arrow rail-next" type="button" aria-label="${escapeHtml(title)} 다음 상품" aria-controls="${track.id}">${icon("chevron")}</button><p class="sr-only" id="${track.id}-help">좌우 버튼을 누르거나 상품과 아래 바를 잡고 움직이세요. 방향키와 Home, End 키로도 이동할 수 있습니다.</p>`;
    track.setAttribute("aria-describedby", `${track.id}-help`);
    track.after(controls);
    const bar = controls.querySelector("input");
    const previousButton = controls.querySelector(".rail-previous");
    const nextButton = controls.querySelector(".rail-next");
    const maxScroll = () => Math.max(0, track.scrollWidth - track.clientWidth);
    const gap = () => parseFloat(getComputedStyle(track).columnGap) || 0;
    const stride = () => cards[0].getBoundingClientRect().width + gap();
    const visibleCount = () =>
      Math.max(1, Math.round((track.clientWidth + gap()) / stride()));
    const update = () => {
      const max = maxScroll();
      const first = Math.min(
        cards.length,
        Math.round(track.scrollLeft / stride()) + 1,
      );
      bar.value = max
        ? String(Math.round((track.scrollLeft / max) * 1000))
        : "0";
      bar.setAttribute(
        "aria-valuetext",
        `${cards.length}개 중 ${first}번째부터 ${Math.min(cards.length, first + visibleCount() - 1)}번째 상품`,
      );
      bar.style.setProperty(
        "--thumb-size",
        `${Math.max(24, (bar.clientWidth * track.clientWidth) / track.scrollWidth)}px`,
      );
      previousButton.disabled = track.scrollLeft <= 2;
      nextButton.disabled = track.scrollLeft >= max - 2;
      controls.hidden = max < 2;
    };
    const move = (left, animated = true) =>
      track.scrollTo({
        left: Math.max(0, Math.min(maxScroll(), left)),
        behavior:
          animated && !matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "smooth"
            : "auto",
      });
    const playback =
      site.productRail.intervalMs > 0
        ? setupAutoplay(
            track,
            controls,
            () => {
              move(
                track.scrollLeft >= maxScroll() - 2
                  ? 0
                  : track.scrollLeft + stride() * visibleCount(),
              );
            },
            () => maxScroll() > 2,
            site.productRail.intervalMs,
          )
        : null;
    for (const [button, direction] of [[previousButton, -1], [nextButton, 1]]) {
      button.addEventListener("click", () => {
        move(track.scrollLeft + direction * stride() * visibleCount());
        playback?.restart();
      });
    }
    bar.addEventListener("input", () => {
      move((maxScroll() * Number(bar.value)) / 1000, false);
      playback?.restart();
    });
    let dragStart = 0;
    setupDrag(track, {
      nativeTouch: true,
      onStart() {
        dragStart = track.scrollLeft;
        playback?.setInteracting(true);
      },
      onMove(dx) {
        move(dragStart - dx, false);
      },
      onEnd(dx, dragged) {
        if (dragged) move(Math.round(track.scrollLeft / stride()) * stride());
        playback?.setInteracting(false);
      },
    });
    const keyMove = (event) => {
      if (event.target !== track && event.target !== bar) return;
      const positions = {
        ArrowLeft: track.scrollLeft - stride(),
        ArrowRight: track.scrollLeft + stride(),
        Home: 0,
        End: maxScroll(),
      };
      if (!Object.hasOwn(positions, event.key)) return;
      event.preventDefault();
      move(positions[event.key]);
      playback?.restart();
    };
    track.addEventListener("keydown", keyMove);
    bar.addEventListener("keydown", keyMove);
    track.addEventListener("wheel", () => playback?.restart(), {
      passive: true,
    });
    track.addEventListener("scroll", update, { passive: true });
    new ResizeObserver(() => {
      update();
      playback?.restart();
    }).observe(track);
    update();
  }

  // site-content.js의 배너와 카테고리 데이터를 홈 화면에 그립니다.
  function renderHomeContent() {
    document.querySelector(".material-tiles").innerHTML = site.materialTiles.map((item) =>
      `<a href="${escapeHtml(item.href)}"><img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.alt)}" width="600" height="400" loading="lazy"><span><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.english)}</small></span></a>`
    ).join("");
    document.querySelector(".campaign-track").innerHTML = site.hero.slides.map((slide, index) => {
      return `<article class="campaign-card" data-campaign="${index}">
        <a href="${escapeHtml(slide.href)}" aria-label="${escapeHtml(slide.linkLabel)}">
          <picture>${slide.mobileImage ? `<source media="(max-width:760px)" srcset="${escapeHtml(slide.mobileImage)}">` : ""}<img src="${escapeHtml(slide.image)}" alt="${escapeHtml(slide.alt)}" width="${slide.imageWidth}" height="${slide.imageHeight}" ${index === 0 ? 'fetchpriority="high"' : 'loading="eager"'} draggable="false"></picture>
        </a>
      </article>`;
    }).join("");
    document.querySelector(".category-tiles").innerHTML = site.categoryTiles
      .map(
        (item) =>
          `<a href="${escapeHtml(item.href)}"><img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.alt)}" width="600" height="600" loading="lazy"><span><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.description)}</small></span></a>`,
      )
      .join("");
  }

  // 홈 상품 구역은 ID 목록을 실제 상품 데이터로 바꿔 카드로 표시합니다.
  if (page === "home") {
    renderHomeContent();
    document.querySelectorAll("[data-product-section]").forEach((grid) => {
      grid.innerHTML = (window.LUNA_SECTIONS[grid.dataset.productSection] || [])
        .map((id) => byId.get(id))
        .filter(Boolean)
        .slice(0, grid.dataset.limit ? Number(grid.dataset.limit) : Infinity)
        .map(productCard)
        .join("");
      if (grid.children.length && grid.classList.contains("product-rail")) setupProductRail(grid);
    });
  }
  function setupCampaignRail() {
    const hero = document.querySelector('.campaign-hero');
    if (!hero) return;
    const track = hero.querySelector('.campaign-track');
    const controls = hero.querySelector('.campaign-controls');
    const bar = controls.querySelector('input');
    const originals = [...track.children];
    const count = originals.length;
    if (!count) { hero.hidden = true; return; }
    hero.dataset.slideCount = String(count);
    const duplicate = () => originals.map((card) => {
      const copy = card.cloneNode(true);
      copy.dataset.clone = 'true';
      copy.setAttribute('aria-hidden', 'true');
      copy.querySelectorAll('a').forEach((link) => { link.tabIndex = -1; });
      return copy;
    });
    if (count > 1) {
      track.prepend(...duplicate());
      for (let index = 0; index < Math.ceil(6 / count); index++) track.append(...duplicate());
    }
    controls.hidden = count < 2;
    const stride = () => originals[0].getBoundingClientRect().width + (parseFloat(getComputedStyle(track).columnGap) || 0);
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const modulo = (value) => ((value % count) + count) % count;
    let current = 0;
    let dragging = false;
    let origin = 0;
    let settleTimer;
    let playback;
    bar.max = String(count - 1);
    bar.style.setProperty('--campaign-segment-width', `${100 / count}%`);
    function update() {
      current = modulo(Math.round(track.scrollLeft / stride()));
      bar.value = String(current);
      bar.setAttribute('aria-valuetext', site.hero.slides[current].linkLabel);
      bar.style.setProperty('--campaign-progress', (count > 1 ? current / (count - 1) * 100 : 0) + '%');
    }
    function normalize() {
      if (dragging || count < 2) return;
      const span = stride() * count;
      let left = track.scrollLeft;
      if (left < span - 2) left += span;
      else if (left >= span * 2 - 2) left -= span;
      if (Math.abs(left - track.scrollLeft) > 2) track.scrollTo({ left, behavior: 'instant' });
      update();
    }
    function moveTo(position, animate = true) {
      clearTimeout(settleTimer);
      track.scrollTo({ left: position * stride(), behavior: animate && !reduced.matches ? 'smooth' : 'instant' });
      playback?.restart();
    }
    function step(direction) {
      moveTo(Math.round(track.scrollLeft / stride()) + direction);
    }
    function select(index, animate = true) {
      const position = Math.round(track.scrollLeft / stride());
      let distance = index - modulo(position);
      if (distance > count / 2) distance -= count;
      if (distance < -count / 2) distance += count;
      moveTo(position + distance, animate);
    }
    track.addEventListener('scroll', () => {
      update();
      clearTimeout(settleTimer);
      settleTimer = setTimeout(normalize, 180);
    }, { passive: true });
    track.addEventListener('scrollend', normalize);
    track.addEventListener('wheel', () => playback?.restart(), { passive: true });
    hero.querySelector('.campaign-previous').addEventListener('click', () => step(-1));
    hero.querySelector('.campaign-next').addEventListener('click', () => step(1));
    bar.addEventListener('input', () => select(Number(bar.value), false));
    track.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      if (event.key === 'Home') select(0);
      else if (event.key === 'End') select(count - 1);
      else step(event.key === 'ArrowLeft' ? -1 : 1);
    });
    setupDrag(track, {
      nativeTouch: true,
      onStart() {
        dragging = true;
        origin = track.scrollLeft;
        clearTimeout(settleTimer);
        playback?.setInteracting(true);
      },
      onMove(dx) {
        track.scrollLeft = origin - dx;
      },
      onEnd(dx, dragged) {
        dragging = false;
        if (dragged) {
          const target = Math.abs(dx) > 40 && Math.abs(dx) < stride() / 2
            ? Math.round(origin / stride()) + (dx < 0 ? 1 : -1)
            : Math.round(track.scrollLeft / stride());
          moveTo(target);
        }
        playback?.setInteracting(false);
        settleTimer = setTimeout(normalize, 180);
      },
    });
    new ResizeObserver(() => {
      clearTimeout(settleTimer);
      hero.style.setProperty('--campaign-viewport', `${track.clientWidth}px`);
      moveTo((count > 1 ? count : 0) + current, false);
      update();
    }).observe(track);
    moveTo(count > 1 ? count : 0, false);
    update();
    playback = setupAutoplay(hero, controls, () => step(1), () => count > 1);
  }
  setupCampaignRail();
  // 동적으로 생성되는 카드와 배너 버튼을 문서 한 곳에서 처리합니다.
  document.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-save")) toggleFavorite(button.dataset.save);

  });
})();
