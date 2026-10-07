(() => {
  "use strict";
  const products = window.LUNA_CATALOG;
  const references = window.LUNA_REFERENCES || [];
  const byId = new Map(
    [...products, ...references].map((item) => [item.id, item]),
  );
  const categoryNames = {
    all: "전체상품",
    cooling: "일상냉감",
    bedding: "이불·스프레드",
    blanket: "담요·블랭킷",
    pad: "침대패드",
    pillow: "베개·베개커버",
    sofa: "소파패드",
    rug: "카페트·발매트",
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
  function productCard(product) {
    const name = escapeHtml(product.name);
    return `<article class="product-card">
      <a class="product-open" href="product.html?id=${encodeURIComponent(product.id)}" aria-label="${name} 상세 보기">
        <span class="product-image-wrap"><img class="product-image" src="${escapeHtml(product.image)}" alt="${name}" width="600" height="600" loading="lazy">${product.badge ? `<span class="product-badge">${escapeHtml(product.badge)}</span>` : ""}</span>
        <span class="product-info"><span class="product-brand">${escapeHtml(product.brand || categoryNames[product.category] || "리빙 컬렉션")}</span><span class="product-name">${name}</span><span class="product-price">${priceLabel(product)}</span></span>
      </a>
      ${product.referenceOnly ? "" : `<button class="product-save" type="button" data-save="${product.id}" aria-label="${name} 관심상품" aria-pressed="${favorites.has(product.id)}">${icon("heart")}</button>`}
    </article>`;
  }
  function matchesCategory(product, category) {
    const categories = product.categories || [product.category];
    if (category === "all") return true;
    if (category === "living")
      return categories.some((value) =>
        ["sofa", "rug", "lifestyle"].includes(value),
      );
    return categories.includes(category);
  }
  const productGroups = {
    all: { name: "전체상품", types: [] },
    sleep: {
      name: "이불·침구",
      types: ["bedding", "pad", "pillow", "mattress"],
    },
    living: { name: "리빙 컬렉션", types: ["sofa", "rug", "lifestyle"] },
    cooling: { name: "일상냉감", types: ["cooling"] },
    blanket: { name: "담요·블랭킷", types: ["blanket"] },
  };
  function catalogContext(params) {
    const requested = params.get("category") || "all";
    const inferred =
      Object.keys(productGroups).find((key) =>
        productGroups[key].types.includes(requested),
      ) || (requested === "living" ? "living" : "all");
    const group = Object.hasOwn(productGroups, params.get("group"))
      ? params.get("group")
      : inferred;
    const category =
      Object.hasOwn(categoryNames, requested) &&
      !["cooling", "living"].includes(requested)
        ? requested
        : "all";
    return { group, category, fw: params.get("collection") === "fw" };
  }
  function matchesGroup(product, group) {
    return (
      group === "all" ||
      productGroups[group].types.some((type) => matchesCategory(product, type))
    );
  }
  if (page === "products") {
    const context = catalogContext(new URLSearchParams(location.search));
    document.querySelectorAll(".category-links a").forEach((link) => {
      link.removeAttribute("aria-current");
      if (
        context.fw
          ? link.dataset.collection === "fw"
          : link.dataset.group === context.group
      )
        link.setAttribute("aria-current", "page");
    });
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
    pageHeading,
    emptyState,
  };

  function setupAutoplay(surface, controls, advance, hasMore = () => true) {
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
      }, 3000);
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
    controls.innerHTML = `<label class="rail-bar-label"><span class="sr-only">${escapeHtml(title)} 가로 이동</span><input class="rail-bar" type="range" min="0" max="1000" value="0" aria-controls="${track.id}"></label><p class="sr-only" id="${track.id}-help">상품이나 아래 바를 잡고 좌우로 움직이세요. 상품 위에 마우스를 올리면 자동 넘김이 멈춥니다. 방향키와 Home, End 키로도 이동할 수 있습니다.</p>`;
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
    const playback = setupAutoplay(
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
    );
    bar.addEventListener("input", () => {
      move((maxScroll() * Number(bar.value)) / 1000, false);
      playback.restart();
    });
    let dragStart = 0;
    setupDrag(track, {
      nativeTouch: true,
      onStart() {
        dragStart = track.scrollLeft;
        playback.setInteracting(true);
      },
      onMove(dx) {
        move(dragStart - dx, false);
      },
      onEnd(dx, dragged) {
        if (dragged) move(Math.round(track.scrollLeft / stride()) * stride());
        playback.setInteracting(false);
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
      playback.restart();
    };
    track.addEventListener("keydown", keyMove);
    bar.addEventListener("keydown", keyMove);
    track.addEventListener("wheel", playback.restart, { passive: true });
    track.addEventListener("scroll", update, { passive: true });
    new ResizeObserver(() => {
      update();
      playback.restart();
    }).observe(track);
    update();
  }

  if (page === "home") {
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
  function showSlide(index) {
    const slides = Array.from(document.querySelectorAll("[data-slide]"));
    if (!slides.length) return;
    currentSlide = (index + slides.length) % slides.length;
    slides.forEach((slide, index) => {
      slide.hidden = index !== currentSlide;
    });
    document
      .querySelectorAll("[data-slide-to]")
      .forEach((button) =>
        button.setAttribute(
          "aria-pressed",
          String(Number(button.dataset.slideTo) === currentSlide),
        ),
      );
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
