(() => {
  "use strict";
  const promotion = window.LUNA_SITE.promotions;
  if (!promotion?.enabled) return;
  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
  const read = (storage, key) => { try { return window[storage].getItem(key); } catch { return null; } };
  const write = (storage, key, value) => { try { window[storage].setItem(key, value); } catch {} };
  const today = () => {
    const date = new Date();
    return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
  };
  const couponKey = "luna-coupon-strip-closed";
  const hideKey = "luna-daily-offer-hidden";
  const seenKey = "luna-daily-offer-seen";
  const header = document.querySelector("#site-header");
  header.insertAdjacentHTML("afterbegin", `<aside class="coupon-strip" aria-label="신규회원 혜택" ${read("sessionStorage", couponKey) ? "hidden" : ""}><div class="coupon-strip-inner container"><a href="signup.html">신규회원 가입 시 <strong>${escape(promotion.couponAmountLabel)}원</strong> 쿠폰 발급!</a><span class="promotion-draft-label">혜택 시안</span><button class="offer-open" type="button" aria-haspopup="dialog" aria-controls="daily-offer">오늘의 특가</button><button class="coupon-close" type="button" aria-label="신규회원 혜택 배너 닫기"><svg class="icon" aria-hidden="true"><use href="#i-close"/></svg></button></div></aside>`);
  const strip = document.querySelector(".coupon-strip");
  strip.querySelector(".coupon-close").addEventListener("click", () => {
    strip.hidden = true;
    write("sessionStorage", couponKey, "1");
  });
  document.body.insertAdjacentHTML("beforeend", `<dialog id="daily-offer" class="offer-dialog" aria-labelledby="offer-title" aria-describedby="offer-note"><button class="offer-close icon-button" type="button" aria-label="오늘의 특가 닫기" autofocus><svg class="icon" aria-hidden="true"><use href="#i-close"/></svg></button><div class="offer-heading"><span class="promotion-draft-label">프로모션 시안</span><p class="eyebrow">TODAY'S PICK</p><h2 id="offer-title">오늘의 특가</h2><p>오늘의 포근함을 만나보세요.</p></div><a class="offer-product" href="${escape(promotion.productHref)}"><img src="${escape(promotion.productImage)}" alt="${escape(promotion.productName)}" width="1000" height="1000"><span>${escape(promotion.productName)}</span></a><div class="offer-copy"><strong>혜택 준비 중</strong><p id="offer-note">화면 검토용 시안입니다.<br>특가 상품과 할인가는 확정 전입니다.</p><a class="solid-button" href="${escape(promotion.productHref)}">상품 둘러보기</a></div><div class="offer-dismiss"><button type="button" data-offer-hide-today>오늘 하루 보지 않기</button><button type="button" data-offer-dismiss>닫기</button></div></dialog>`);
  const dialog = document.querySelector("#daily-offer");
  let previousFocus = null;
  const open = () => {
    if (dialog.open || document.querySelector("dialog[open]")) return;
    previousFocus = document.activeElement;
    dialog.showModal();
    document.body.classList.add("offer-is-open");
    write("sessionStorage", seenKey, "1");
  };
  document.querySelector(".offer-open").addEventListener("click", open);
  dialog.querySelector(".offer-close").addEventListener("click", () => dialog.close());
  dialog.querySelector("[data-offer-dismiss]").addEventListener("click", () => dialog.close());
  dialog.querySelector("[data-offer-hide-today]").addEventListener("click", () => {
    write("localStorage", hideKey, today());
    dialog.close();
  });
  dialog.addEventListener("click", (event) => {
    const bounds = dialog.getBoundingClientRect();
    if (event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) dialog.close();
  });
  dialog.addEventListener("close", () => {
    document.body.classList.remove("offer-is-open");
    if (previousFocus instanceof HTMLElement && previousFocus !== document.body) previousFocus.focus({ preventScroll: true });
  });
  if (document.body.dataset.page === "home" && read("localStorage", hideKey) !== today() && !read("sessionStorage", seenKey)) requestAnimationFrame(open);
})();
