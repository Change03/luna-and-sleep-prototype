(() => {
  "use strict";
  const section = document.querySelector("#series");
  if (!section) return;
  const { byId, escapeHtml: escape, priceLabel, icon } = window.Luna;
  const series = (window.LUNA_SITE.homeSeries || []).map((collection) => ({ ...collection, products: collection.products.filter((item) => byId.has(item.id)) })).filter((collection) => collection.products.length);
  if (!series.length) { section.hidden = true; return; }
  const tabs = section.querySelector(".series-tabs");
  const panel = section.querySelector(".series-panel");
  const allLink = section.querySelector(".series-all");
  const status = section.querySelector(".series-status");
  let selectedSeries = 0;
  let selectedProduct = 0;
  let requestSequence = 0;
  const hrefFor = (id) => `product.html?id=${encodeURIComponent(id)}`;
  const imageFor = (item) => item.image || byId.get(item.id).image;
  const altFor = (item) => item.alt || byId.get(item.id).name;

  tabs.innerHTML = series.map((item, index) =>
    `<button id="series-tab-${item.id}" type="button" role="tab" aria-controls="series-panel" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}" data-series="${index}">${escape(item.label)}</button>`
  ).join("");

  function applySelection(index, announce = false) {
    const collection = series[selectedSeries];
    const item = collection.products[index];
    const product = byId.get(item.id);
    const photo = panel.querySelector(".series-feature-image");
    photo.src = imageFor(item);
    photo.alt = altFor(item);
    const link = panel.querySelector(".series-feature");
    link.href = hrefFor(item.id);
    link.setAttribute("aria-label", `${product.name} 상세 보기`);
    panel.querySelector(".series-feature-tag").textContent = item.tag;
    panel.querySelector(".series-feature-name").textContent = product.name;
    panel.querySelector(".series-feature-note").textContent = item.note;
    panel.querySelectorAll("[data-series-product]").forEach((button, productIndex) => {
      const active = productIndex === index;
      button.setAttribute("aria-pressed", String(active));
      button.closest(".series-product-row").classList.toggle("is-selected", active);
      button.querySelector(".series-selection-label").textContent = active ? "선택됨" : "크게 보기";
    });
    selectedProduct = index;
    if (announce) status.textContent = `${product.name}의 큰 사진을 보여줍니다.`;
  }

  function revealPhoto() {
    if (!window.matchMedia("(max-width: 760px)").matches) return;
    const feature = panel.querySelector(".series-feature");
    const headerHeight = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-height")) || 0;
    if (feature.getBoundingClientRect().top >= headerHeight) return;
    feature.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }

  async function selectProduct(index, reveal = false) {
    if (index === selectedProduct && panel.getAttribute("aria-busy") !== "true") {
      if (reveal) revealPhoto();
      return;
    }
    const sequence = ++requestSequence;
    const item = series[selectedSeries].products[index];
    const image = new Image();
    image.src = imageFor(item);
    panel.setAttribute("aria-busy", "true");
    try {
      await image.decode();
    } catch {
      if (sequence !== requestSequence) return;
      panel.removeAttribute("aria-busy");
      status.textContent = "사진을 불러오지 못했어요. 상품의 상세 보기에서 다시 확인해주세요.";
      return;
    }
    if (sequence !== requestSequence) return;
    applySelection(index, true);
    panel.removeAttribute("aria-busy");
    if (reveal) revealPhoto();
  }

  function renderSeries(index, announce = false) {
    ++requestSequence;
    selectedSeries = index;
    selectedProduct = 0;
    const collection = series[index];
    const first = collection.products[0];
    tabs.querySelectorAll("[data-series]").forEach((tab, tabIndex) => {
      tab.setAttribute("aria-selected", String(tabIndex === index));
      tab.tabIndex = tabIndex === index ? 0 : -1;
    });
    panel.setAttribute("aria-labelledby", `series-tab-${collection.id}`);
    panel.removeAttribute("aria-busy");
    allLink.href = collection.href;
    allLink.textContent = collection.linkLabel;
    panel.innerHTML = `<a class="series-feature" href="${hrefFor(first.id)}">
      <span class="series-feature-photo"><img class="series-feature-image" src="${escape(imageFor(first))}" alt="${escape(altFor(first))}" width="1000" height="1000" loading="lazy"><span class="series-photo-link">상품 자세히 보기 ${icon("arrow")}</span></span>
      <span class="series-feature-caption"><span class="series-feature-tag"></span><strong class="series-feature-name"></strong><span class="series-feature-note"></span></span>
    </a>
    <div class="series-selection">
      <div class="series-intro"><h3>${escape(collection.title)}</h3><p>${escape(collection.description)}</p></div>
      <p class="series-choice-help">상품을 선택해 큰 사진으로 만나보세요.</p>
      <div class="series-product-list" role="group" aria-label="${escape(collection.label)} 상품 미리보기">
        ${collection.products.map((item, productIndex) => {
          const product = byId.get(item.id);
          return `<div class="series-product-row">
            <button class="series-product-select" type="button" data-series-product="${productIndex}" aria-pressed="false" aria-label="${escape(product.name)} 큰 사진 보기">
              <img src="${escape(product.image)}" alt="" width="160" height="160" loading="lazy">
              <span class="series-product-copy"><span class="series-product-tag">${escape(item.tag)}</span><strong>${escape(product.name)}</strong><span class="series-product-price">${priceLabel(product)}</span><span class="series-selection-label">크게 보기</span></span>
            </button>
            <a class="series-detail-link" href="${hrefFor(item.id)}" aria-label="${escape(product.name)} 상세 보기"><span>상세</span>${icon("arrow")}</a>
          </div>`;
        }).join("")}
      </div>
      ${collection.texture ? `<a class="series-texture" href="${hrefFor(collection.texture.productId)}"><img src="${escape(collection.texture.image)}" alt="${escape(collection.texture.alt)}" width="96" height="96" loading="lazy"><span><strong>${escape(collection.texture.title)}</strong><span>${escape(collection.texture.description)}</span></span>${icon("arrow")}</a>` : ""}
    </div>`;
    applySelection(0);
    if (announce) status.textContent = `${collection.label} 시리즈를 보여줍니다.`;
  }

  tabs.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-series]");
    if (tab) renderSeries(Number(tab.dataset.series), true);
  });
  tabs.addEventListener("keydown", (event) => {
    if (!event.target.matches("[data-series]")) return;
    let next;
    if (event.key === "ArrowRight") next = (selectedSeries + 1) % series.length;
    else if (event.key === "ArrowLeft") next = (selectedSeries - 1 + series.length) % series.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = series.length - 1;
    else return;
    event.preventDefault();
    renderSeries(next, true);
    tabs.querySelector(`[data-series="${next}"]`).focus({ preventScroll: true });
  });
  panel.addEventListener("click", (event) => {
    const button = event.target.closest("[data-series-product]");
    if (button) selectProduct(Number(button.dataset.seriesProduct), event.detail > 0);
  });
  renderSeries(0);
})();
