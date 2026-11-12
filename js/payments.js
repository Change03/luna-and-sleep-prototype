(() => {
  "use strict";
  let sdkPromise;
  function loadSdk() {
    if (typeof window.TossPayments === "function") return Promise.resolve(window.TossPayments);
    if (!sdkPromise) sdkPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      const timer = setTimeout(() => { script.remove(); sdkPromise = null; reject(new Error("결제창을 불러오지 못했어요. 다시 시도해주세요.")); }, 15000);
      script.src = "https://js.tosspayments.com/v2/standard";
      script.onload = () => { clearTimeout(timer); if (typeof window.TossPayments === "function") resolve(window.TossPayments); else { sdkPromise = null; script.remove(); reject(new Error("결제창 초기화에 실패했어요.")); } };
      script.onerror = () => { clearTimeout(timer); sdkPromise = null; script.remove(); reject(new Error("결제창 연결을 확인해주세요.")); };
      document.head.append(script);
    });
    return sdkPromise;
  }
  async function request(api, input) {
    const sdk = await loadSdk();
    const { order, payment } = await api("/payments/prepare", { method: "POST", body: JSON.stringify({ ...input, acceptPayment: true }) });
    if (["paid", "shipped", "delivered"].includes(order.status)) return order;
    sessionStorage.setItem("luna-payment-pending", JSON.stringify({ id: order.id, providerOrderId: payment.orderId, at: Date.now() }));
    await sdk(payment.clientKey).payment({ customerKey: payment.customerKey }).requestPayment({
      method: "CARD", amount: { currency: "KRW", value: payment.amount },
      orderId: payment.orderId, orderName: payment.orderName,
      successUrl: new URL("payment.html?result=success", location.origin).href,
      failUrl: new URL("payment.html?result=fail", location.origin).href,
    });
    return null;
  }
  function pending() {
    try { return JSON.parse(sessionStorage.getItem("luna-payment-pending") || "null"); } catch { return null; }
  }
  function result() {
    const query = new URLSearchParams(location.search);
    let value;
    if (query.has("paymentKey") || query.get("result") === "fail") {
      value = { result: query.get("result"), orderId: query.get("orderId"), paymentKey: query.get("paymentKey"), amount: Number(query.get("amount")), code: query.get("code"), at: Date.now() };
      sessionStorage.setItem("luna-payment-result", JSON.stringify(value));
      history.replaceState(null, "", "payment.html");
    } else {
      try { value = JSON.parse(sessionStorage.getItem("luna-payment-result") || "null"); } catch { value = null; }
    }
    if (!value || Date.now() - value.at > 10 * 60 * 1000) { sessionStorage.removeItem("luna-payment-result"); return null; }
    return value;
  }
  function clear() {
    for (const key of ["luna-payment-pending", "luna-payment-result", "luna-checkout-attempt", "luna-buy-now"]) sessionStorage.removeItem(key);
  }
  async function render({ api, main, esc, requireLogin, heading }) {
    const callback = result();
    if (!requireLogin("결제 결과 확인")) return;
    const attempt = pending();
    main.innerHTML = `<div class="store-shell narrow">${heading("결제 결과 확인")}<section class="store-panel"><h2 id="payment-result-title">결제 상태를 확인하고 있어요</h2><p id="payment-result-message" role="status">중복으로 결제하지 말고 잠시 기다려주세요.</p><div class="store-actions"><button type="button" id="payment-retry" hidden>결제 상태 다시 확인</button><a href="orders.html">주문 내역 보기</a></div></section></div>`;
    const title = document.querySelector("#payment-result-title");
    const message = document.querySelector("#payment-result-message");
    const retry = document.querySelector("#payment-retry");
    let running = false;
    async function check() {
      if (running) return;
      running = true; retry.disabled = true;
      try {
        let order;
        if (callback?.result === "success" && callback.paymentKey && callback.orderId && Number.isSafeInteger(callback.amount)) {
          ({ order } = await api("/payments/confirm", { method: "POST", body: JSON.stringify({ paymentKey: callback.paymentKey, orderId: callback.orderId, amount: callback.amount }) }));
        } else if (attempt?.id) {
          ({ order } = await api(`/orders/${encodeURIComponent(attempt.id)}/reconcile`, { method: "POST", body: "{}" }));
        }
        if (order && ["paid", "test_paid", "shipped", "delivered"].includes(order.status)) {
          clear(); location.replace(`orders.html?id=${encodeURIComponent(order.id)}&complete=1`); return;
        }
        title.textContent = callback?.result === "fail" ? "결제가 완료되지 않았어요" : "결제 상태를 확인해주세요";
        message.textContent = order?.status === "cancelled" || order?.status === "payment_failed" ? "완료되지 않은 주문입니다. 주문 내역에서 확인한 뒤 다시 주문해주세요." : "승인 완료를 확인하지 못했습니다. 주문 내역에서 결제 상태를 다시 확인해주세요. 확인 전에는 같은 상품을 중복 결제하지 마세요.";
        if (order) {
          const link = document.createElement("a"); link.href = `orders.html?id=${encodeURIComponent(order.id)}`; link.textContent = "이 주문 확인"; link.className = "store-inline-link"; message.after(link);
        }
      } catch (error) {
        title.textContent = "결제 결과 확인이 필요해요";
        message.textContent = error.message || "결제사 응답을 확인하지 못했습니다. 주문 내역에서 먼저 확인해주세요.";
        retry.hidden = false;
      } finally { running = false; retry.disabled = false; }
    }
    retry.addEventListener("click", check);
    await check();
  }
  window.LunaPayments = { request, pending, result, clear, render };
})();
