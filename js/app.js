(() => {
  "use strict";
  const site = window.LUNA_SITE;
  const products = window.LUNA_CATALOG;
  const references = window.LUNA_REFERENCES || [];
  const byId = new Map(
    [...products, ...references].map((item) => [item.id, item]),
  );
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
  function priceLabel(product) {
    if (product.referenceOnly) return "소싱 참고 · 판매 상품 아님";
    return Number.isFinite(product.price)
      ? `${product.price.toLocaleString("ko-KR")}원`
      : "판매가 준비 중";
  }
  function colorSwatches(product) {
    if (product.referenceOnly) return "";
    if (product.variantNames?.length)
      return `<span class="product-variants"><span class="variant-caption">${escapeHtml(product.variantLabel)}</span><span class="variant-list">${product.variantNames.map((name) => `<span class="variant-name">${escapeHtml(name)}</span>`).join("")}</span></span>`;
    const confirmed =
      product.colors?.status === "confirmed" && product.colors.items.length;
    const values = confirmed
      ? product.colors.items
      : site.colorPreviews[product.id] || [];
    if (!values.length)
      return '<span class="product-colors-pending">색상 준비 중</span>';
    const label = confirmed ? "색상 옵션" : "색상 예시 · 실제 옵션 확정 전";
    return `<span class="product-colors" ${confirmed ? "" : 'data-color-preview="true"'}><span class="color-swatches" role="list" aria-label="${label}">${values.map((value) => `<span role="listitem" class="color-swatch" style="--swatch:${/^#[0-9a-f]{6}$/i.test(value.hex) ? value.hex : "#dddddd"}" title="${escapeHtml(value.name)}"><span class="sr-only">${escapeHtml(value.name)}</span></span>`).join("")}</span><span class="color-caption">${label}</span></span>`;
  }
  function productCard(product) {
    const name = escapeHtml(product.name);
    return `<article class="product-card ${product.assetsConfirmed ? "product-card-supplied" : ""}">
      <a class="product-open" href="product.html?id=${encodeURIComponent(product.id)}" aria-label="${name} 상세 보기">
        <span class="product-image-wrap"><img class="product-image" src="${escapeHtml(product.image)}" alt="${name}" width="600" height="600" loading="lazy">${product.badge ? `<span class="product-badge">${escapeHtml(product.badge)}</span>` : ""}</span>
        <span class="product-info"><span class="product-brand">${escapeHtml(categoryNames[product.category] || "리빙 컬렉션")}</span><span class="product-name">${name}</span><span class="product-price">${priceLabel(product)}</span>${colorSwatches(product)}</span>
      </a>
      ${product.referenceOnly ? "" : `<button class="product-save" type="button" data-save="${product.id}" aria-label="${name} 관심상품" aria-pressed="${favorites.has(product.id)}">${icon("heart")}</button>`}
    </article>`;
  }
  function matchesCategory(product, category) {
    const categories = product.categories || [product.category];
    if (category === "all") return true;
    if (category === "winter")
      return product.materialTags.includes("microfiber");
    if (category === "living")
      return categories.some((value) =>
        ["sofa", "blanket", "rug", "lifestyle"].includes(value),
      );
    return categories.includes(category);
  }
  const productGroups = {
    all: { name: "전체상품", types: [] },
    sleep: { name: "Sleep", types: ["bedding", "pad", "pillow", "mattress"] },
    bedding: { name: "이불·침구", types: ["bedding", "pad", "mattress"] },
    living: { name: "Living", types: ["sofa", "blanket", "rug", "lifestyle"] },
    cooling: { name: "여름 냉감", types: ["cooling"] },
    blanket: { name: "담요", types: ["blanket"] },
    winter: { name: "겨울 극세사", types: ["winter"] },
  };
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
    return { group, category, collection, fw: collection === "fw" };
  }
  function matchesGroup(product, group) {
    return (
      group === "all" ||
      productGroups[group].types.some((type) => matchesCategory(product, type))
    );
  }
  function matchesCollection(product, collection) {
    if (collection === "fw") return product.collection === "26FW";
    if (collection === "best") return site.bestProductIds.includes(product.id);
    if (collection === "homeshopping")
      return product.channels.includes("homeshopping");
    return true;
  }
  function catalogHero(context) {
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
    productGroups,
    catalogContext,
    matchesGroup,
    matchesCollection,
    catalogHero,
    colorSwatches,
    pageHeading,
    emptyState,
  };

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
    controls.innerHTML = `<label class="rail-bar-label"><span class="sr-only">${escapeHtml(title)} 가로 이동</span><input class="rail-bar" type="range" min="0" max="1000" value="0" aria-controls="${track.id}"></label><p class="sr-only" id="${track.id}-help">상품이나 아래 바를 잡고 좌우로 움직이세요. 방향키와 Home, End 키로도 이동할 수 있습니다.</p>`;
    track.setAttribute("aria-describedby", `${track.id}-help`);
    track.after(controls);
    const bar = controls.querySelector("input");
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

  function renderHomeContent() {
    document.querySelector(".shopping-shortcuts").innerHTML = site.shoppingLinks
      .map((item) => `<a href="${escapeHtml(item.href)}">${escapeHtml(item.title)} ${icon("arrow")}</a>`)
      .join("");
    document.querySelector(".hero").style.setProperty("--hero-transition", `${site.hero.transitionMs}ms`);
    const lines = (text) => escapeHtml(text).replace(/\n/g, "<br>");
    document.querySelector(".hero-slides").innerHTML = site.hero.slides
      .map(
        (
          slide,
          index,
        ) => `<article class="hero-slide ${slide.layout === "split" ? "hero-split" : ""} ${index === 0 ? "is-active" : ""}" data-slide="${index}" aria-label="${escapeHtml(slide.eyebrow)}" aria-hidden="${index !== 0}" ${index ? "inert" : ""} style="--hero-position:${escapeHtml(slide.position)};--hero-mobile-position:${escapeHtml(slide.mobilePosition || slide.position)}">
      <a class="hero-visual-link" href="${escapeHtml(slide.href)}" aria-label="${escapeHtml(slide.linkLabel)}"><picture>${slide.mobileImage ? `<source media="(max-width:760px)" srcset="${escapeHtml(slide.mobileImage)}">` : ""}<img class="hero-image" src="${escapeHtml(slide.image)}" alt="${escapeHtml(slide.alt)}" width="${slide.imageWidth || 1539}" height="${slide.imageHeight || 866}" ${index === 0 ? 'fetchpriority="high"' : 'loading="eager"'}></picture></a><div class="hero-shade"></div>
      <div class="hero-content"><p class="eyebrow">${escapeHtml(slide.eyebrow)}</p><${index ? "h2" : "h1"}>${lines(slide.title)}</${index ? "h2" : "h1"}><p class="hero-description">${lines(slide.description)}</p><a class="hero-link" href="${escapeHtml(slide.href)}">${escapeHtml(slide.linkLabel)} ${icon("arrow")}</a></div></article>`,
      )
      .join("");
    document.querySelector(".slide-dots").innerHTML = site.hero.slides
      .map(
        (slide, index) =>
          `<button type="button" data-slide-to="${index}" aria-label="${escapeHtml(slide.linkLabel)} 배너" aria-pressed="${index === 0}"></button>`,
      )
      .join("");
    document.querySelector(".category-tiles").innerHTML = site.categoryTiles
      .map(
        (item) =>
          `<a href="${escapeHtml(item.href)}"><img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.alt)}" width="600" height="600" loading="lazy"><span><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.description)}</small></span></a>`,
      )
      .join("");
  }

  if (page === "home") {
    renderHomeContent();
    document.querySelectorAll("[data-product-section]").forEach((grid) => {
      grid.innerHTML = (window.LUNA_SECTIONS[grid.dataset.productSection] || [])
        .map((id) => byId.get(id))
        .filter(Boolean)
        .map(productCard)
        .join("");
      if (grid.children.length) setupProductRail(grid);
    });
  }
  let currentSlide = 0;
  let switchingSlide = false;
  let queuedSlide = null;
  async function showSlide(index) {
    const slides = [...document.querySelectorAll("[data-slide]")];
    if (!slides.length) return;
    const nextIndex = (index + slides.length) % slides.length;
    if (switchingSlide) {
      queuedSlide = nextIndex;
      return;
    }
    if (nextIndex === currentSlide) return;
    switchingSlide = true;
    const previous = slides[currentSlide];
    const next = slides[nextIndex];
    const picture = next.querySelector("img");
    try {
      await picture.decode();
    } catch {}
    if (!picture.complete || !picture.naturalWidth) {
      switchingSlide = false;
      return;
    }
    previous.classList.add("is-previous");
    previous.classList.remove("is-active");
    previous.inert = true;
    previous.setAttribute("aria-hidden", "true");
    next.classList.add("is-active");
    next.inert = false;
    next.setAttribute("aria-hidden", "false");
    currentSlide = nextIndex;
    document
      .querySelectorAll("[data-slide-to]")
      .forEach((button) =>
        button.setAttribute(
          "aria-pressed",
          String(Number(button.dataset.slideTo) === currentSlide),
        ),
      );
    await new Promise((resolve) =>
      setTimeout(
        resolve,
        matchMedia("(prefers-reduced-motion: reduce)").matches
          ? 0
          : site.hero.transitionMs,
      ),
    );
    previous.classList.remove("is-previous");
    switchingSlide = false;
    if (queuedSlide !== null) {
      const target = queuedSlide;
      queuedSlide = null;
      showSlide(target);
    }
  }
  const hero = document.querySelector(".hero");
  let heroPlayback;
  if (hero) {
    heroPlayback = setupAutoplay(
      hero,
      hero.querySelector(".hero-controls"),
      () => showSlide(currentSlide + 1),
    );
    setupDrag(hero, {
      onStart() {
        heroPlayback.setInteracting(true);
      },
      onMove() {},
      onEnd(dx, dragged) {
        if (dragged && Math.abs(dx) > 40)
          showSlide(currentSlide + (dx < 0 ? 1 : -1));
        heroPlayback.setInteracting(false);
      },
    });
  }
  document.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-save")) toggleFavorite(button.dataset.save);
    if (button.hasAttribute("data-slide-to")) {
      showSlide(Number(button.dataset.slideTo));
      heroPlayback?.restart();
    }
  });
})();
