(() => {
  "use strict";

  const STORAGE_KEY = "pmOrderBatchSettings";
  const PANEL_ID = "pm-order-batch";

  const defaults = {
    action: "buy",
    side: "yes",
    minPrice: 1,
    maxPrice: 99,
    step: 1,
    size: 10,
    unit: "shares",
    delayMs: 500,
  };

  let running = false;
  let stopRequested = false;
  let panelEl = null;

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function waitUntil(predicate, timeoutMs = 30000, intervalMs = 100) {
    return new Promise((resolve, reject) => {
      const start = Date.now();
      const tick = () => {
        try {
          if (predicate()) return resolve();
        } catch {
          /* keep polling */
        }
        if (Date.now() - start >= timeoutMs) {
          return reject(new Error("Timed out waiting for trade widget"));
        }
        setTimeout(tick, intervalMs);
      };
      tick();
    });
  }

  function setNativeInputValue(input, value) {
    const str = String(value);
    input.focus();
    input.select();
    const proto =
      input.tagName === "TEXTAREA"
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(input, str);
    else input.value = str;
    input.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        cancelable: true,
        inputType: "insertFromPaste",
        data: str,
      })
    );
    input.dispatchEvent(new Event("change", { bubbles: true }));

    if (input.value !== str && document.execCommand) {
      input.focus();
      input.select();
      document.execCommand("selectAll", false, null);
      document.execCommand("insertText", false, str);
      input.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          cancelable: true,
          inputType: "insertText",
          data: str,
        })
      );
    }

    input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "Tab" }));
    input.blur();
  }

  function inputValueMatches(input, expected) {
    if (!input) return false;
    const actual = input.value.replace(/[^\d.]/g, "");
    const want = String(expected).replace(/[^\d.]/g, "");
    if (actual === want) return true;
    return parseFloat(actual) === parseFloat(want);
  }

  function simulatePointerClick(element) {
    if (!element) return;
    element.scrollIntoView({ block: "nearest", inline: "nearest" });
    const rect = element.getBoundingClientRect();
    const clientX = rect.left + rect.width / 2;
    const clientY = rect.top + rect.height / 2;
    const common = {
      bubbles: true,
      cancelable: true,
      clientX,
      clientY,
      button: 0,
      buttons: 1,
    };
    const pointer = {
      ...common,
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true,
    };
    element.dispatchEvent(new PointerEvent("pointerover", pointer));
    element.dispatchEvent(new PointerEvent("pointerenter", { ...pointer, bubbles: false }));
    element.dispatchEvent(new PointerEvent("pointerdown", pointer));
    element.dispatchEvent(new MouseEvent("mousedown", common));
    element.dispatchEvent(new PointerEvent("pointerup", pointer));
    element.dispatchEvent(new MouseEvent("mouseup", common));
    element.dispatchEvent(new MouseEvent("click", common));
  }

  function invokeReactHandler(element, names = ["onPointerUp", "onPointerDown", "onClick"]) {
    let el = element;
    while (el) {
      for (const key of Object.keys(el)) {
        if (!key.startsWith("__reactProps$") && !key.startsWith("__reactEventHandlers$")) continue;
        const props = el[key];
        if (!props) continue;
        for (const name of names) {
          const handler = props[name];
          if (typeof handler !== "function") continue;
          const base = {
            preventDefault() {},
            stopPropagation() {},
            target: element,
            currentTarget: element,
            nativeEvent: new MouseEvent("click", { bubbles: true }),
            type: name.slice(2).toLowerCase(),
          };
          if (name.startsWith("onPointer")) {
            handler({
              ...base,
              pointerId: 1,
              pointerType: "mouse",
              button: 0,
              buttons: 1,
              isPrimary: true,
            });
          } else {
            handler(base);
          }
          return true;
        }
      }
      el = el.parentElement;
    }
    return false;
  }

  async function simulateHumanClick(element) {
    simulatePointerClick(element);
  }

  function clickSubmitButtonOnce(btn) {
    if (!btn) return;
    btn.scrollIntoView({ block: "nearest", inline: "nearest" });
    const rect = btn.getBoundingClientRect();
    const clientX = rect.left + rect.width / 2;
    const clientY = rect.top + rect.height / 2;
    const pointer = {
      bubbles: true,
      cancelable: true,
      clientX,
      clientY,
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true,
      button: 0,
    };
    btn.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: 1 }));
    btn.dispatchEvent(new PointerEvent("pointerup", { ...pointer, buttons: 0 }));
  }

  function findTradeWidget() {
    return document.querySelector("#trade-widget");
  }

  function findBuySellButton(widget, action) {
    const value = action === "sell" ? "SELL" : "BUY";
    return widget.querySelector(`button[role="radio"][value="${value}"]`);
  }

  function findOutcomeButton(widget, side) {
    const target = side === "yes" ? "Yes" : "No";
    for (const btn of widget.querySelectorAll("#outcome-buttons button.trading-button")) {
      for (const span of btn.querySelectorAll("span.font-semibold")) {
        const text = span.textContent.replace(/\s+/g, " ").trim();
        if (text === target) return btn;
      }
    }
    return null;
  }

  function findLabelSpan(widget, labels) {
    for (const span of widget.querySelectorAll("span.text-base.font-medium")) {
      const text = span.textContent.replace(/\s+/g, " ").trim();
      if (labels.includes(text)) return span;
    }
    return null;
  }

  function findInputNearLabel(labelSpan) {
    let el = labelSpan;
    for (let i = 0; i < 6 && el; i += 1) {
      el = el.parentElement;
      const input = el?.querySelector?.('input[type="text"]');
      if (input) return input;
    }
    return null;
  }

  function findLimitPriceInput(widget) {
    const label = findLabelSpan(widget, ["Limit price"]);
    return label ? findInputNearLabel(label) : null;
  }

  function findSizeLabel(widget) {
    return findLabelSpan(widget, ["Shares"]);
  }

  function findSizeInput(widget) {
    const label = findSizeLabel(widget);
    return label ? findInputNearLabel(label) : null;
  }

  function resolveOrderShares(config, priceCents) {
    const amount = Number(config.size);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Invalid order size");
    }

    if (config.unit !== "usd") {
      return amount;
    }

    const priceDollars = priceCents / 100;
    if (!Number.isFinite(priceDollars) || priceDollars <= 0) {
      throw new Error("Invalid price for USD conversion");
    }

    const shares = Math.round(amount / priceDollars);
    if (shares < 1) {
      throw new Error(`$${amount} at ${priceCents}¢ is less than 1 share`);
    }
    return shares;
  }

  function formatSharesInput(shares) {
    const num = Number(shares);
    if (!Number.isFinite(num) || num <= 0) throw new Error("Invalid share count");
    return Number.isInteger(num) ? String(num) : String(num);
  }

  function findOrderTypeButton(widget) {
    for (const btn of widget.querySelectorAll('button[data-slot="dropdown-menu-trigger"]')) {
      const text = btn.textContent.replace(/\s+/g, " ").trim();
      if (/^(Limit|Market)$/i.test(text)) return btn;
    }
    return null;
  }

  async function ensureLimitOrderType(widget) {
    const typeBtn = findOrderTypeButton(widget);
    if (!typeBtn) return;
    const current = typeBtn.textContent.replace(/\s+/g, " ").trim();
    if (/^Limit$/i.test(current)) return;

    typeBtn.click();
    await sleep(150);

    for (const item of document.querySelectorAll('[role="menuitem"], [role="option"]')) {
      if (/^Limit$/i.test(item.textContent.replace(/\s+/g, " ").trim())) {
        item.click();
        await sleep(200);
        return;
      }
    }
  }

  function findSubmitButton(widget) {
    const matching = [...document.querySelectorAll("button.trading-button[data-color='blue']")].filter(
      (btn) => /place .* order/i.test(btn.textContent.replace(/\s+/g, " "))
    );
    if (!matching.length) {
      return widget?.querySelector("button.trading-button[data-color='blue']") || null;
    }
    for (const btn of matching) {
      if (widget?.contains(btn)) return btn;
    }
    const panel = widget?.closest?.(".shadow-md") || widget?.parentElement;
    for (const btn of matching) {
      if (panel?.contains(btn)) return btn;
    }
    return matching[0];
  }

  function isSubmitButtonDisabled(btn) {
    if (!btn) return true;
    if (btn.disabled) return true;
    if (btn.getAttribute("aria-disabled") === "true") return true;
    if (btn.getAttribute("data-disabled") === "true") return true;
    return false;
  }

  function isSubmitBusy(widget) {
    const btn = findSubmitButton(widget);
    if (!btn) return false;
    if (btn.disabled) return true;
    if (btn.getAttribute("aria-disabled") === "true") return true;
    const text = btn.textContent.replace(/\s+/g, " ").trim().toLowerCase();
    if (/placing|submitting|loading|confirming|processing/.test(text)) return true;
    if (btn.getAttribute("data-tapstate") === "loading") return true;
    return false;
  }

  async function confirmOrderDialogIfPresent() {
    await sleep(250);
    for (const dialog of document.querySelectorAll('[role="dialog"], [role="alertdialog"]')) {
      for (const btn of dialog.querySelectorAll("button")) {
        const text = btn.textContent.replace(/\s+/g, " ").trim().toLowerCase();
        if (
          text === "confirm" ||
          text === "yes, place order" ||
          text === "submit"
        ) {
          await simulateHumanClick(btn);
          await sleep(300);
          return true;
        }
      }
    }
    return false;
  }

  function readOrderTotal(widget) {
    const info = widget.querySelector(".limit-trade-info");
    if (!info) return null;
    const match = info.textContent.match(/\$([\d,]+\.?\d*)/);
    return match ? parseFloat(match[1].replace(/,/g, "")) : null;
  }

  async function waitForSubmitReady(widget, expectedPrice, expectedSize) {
    await waitUntil(() => {
      const btn = findSubmitButton(widget);
      if (isSubmitButtonDisabled(btn)) return false;
      const priceInput = findLimitPriceInput(widget);
      const sizeInput = findSizeInput(widget);
      if (!inputValueMatches(priceInput, expectedPrice)) return false;
      if (!inputValueMatches(sizeInput, expectedSize)) return false;
      const total = readOrderTotal(widget);
      return total == null || total > 0;
    }, 8000, 100);
    await sleep(200);
  }

  function captureSubmitSnapshot(widget) {
    const btn = findSubmitButton(widget);
    return {
      btnDisabled: isSubmitButtonDisabled(btn),
      text: btn?.textContent.replace(/\s+/g, " ").trim().toLowerCase() || "",
      tapstate: btn?.getAttribute("data-tapstate") || "",
    };
  }

  function findSubmissionToast() {
    for (const el of document.querySelectorAll(
      '[data-sonner-toast], [data-type="success"], [role="status"], [class*="toast"]'
    )) {
      const text = el.textContent.replace(/\s+/g, " ").trim().toLowerCase();
      if (/order placed|limit order|order submitted|successfully|trade placed/.test(text)) {
        return el;
      }
    }
    return null;
  }

  function findSubmissionError(widget) {
    const roots = [widget, document.querySelector("#trade-widget"), document.body].filter(Boolean);
    for (const root of roots) {
      for (const el of root.querySelectorAll('[data-type="error"], [role="alert"]')) {
        const text = el.textContent.replace(/\s+/g, " ").trim().toLowerCase();
        if (/error|failed|insufficient|invalid|rejected|unable/.test(text)) return el;
      }
    }
    return null;
  }

  function isSubmitActivity(widget, snapshot) {
    const btn = findSubmitButton(widget);
    if (!btn) return false;
    if (isSubmitBusy(widget)) return true;
    if (isSubmitButtonDisabled(btn) !== snapshot.btnDisabled) return true;
    const text = btn.textContent.replace(/\s+/g, " ").trim().toLowerCase();
    if (text !== snapshot.text && /placing|submitting|loading|confirm|processing|sign/.test(text)) {
      return true;
    }
    const tap = btn.getAttribute("data-tapstate");
    if (tap && tap !== snapshot.tapstate && tap !== "rest") return true;
    return false;
  }

  function isSubmitIdle(widget, snapshot) {
    const btn = findSubmitButton(widget);
    if (!btn) return false;
    if (isSubmitBusy(widget)) return false;
    if (isSubmitButtonDisabled(btn) !== snapshot.btnDisabled) return false;
    const text = btn.textContent.replace(/\s+/g, " ").trim().toLowerCase();
    if (/placing|submitting|loading|confirm|processing|sign/.test(text)) return false;
    return true;
  }

  async function waitForSubmitCycle(widget, snapshot) {
    let sawActivity = false;
    const start = Date.now();
    const activityDeadline = start + 8000;
    const totalDeadline = start + 45000;

    while (Date.now() < totalDeadline) {
      if (findSubmissionToast()) {
        await sleep(350);
        return true;
      }

      if (findSubmissionError(widget)) {
        const errEl = findSubmissionError(widget);
        throw new Error(errEl.textContent.replace(/\s+/g, " ").trim());
      }

      if (isSubmitActivity(widget, snapshot)) {
        sawActivity = true;
      }

      const tap = findSubmitButton(widget)?.getAttribute("data-tapstate");
      if (tap === "pressed" || tap === "loading") {
        sawActivity = true;
      }

      if (sawActivity && isSubmitIdle(widget, snapshot)) {
        await sleep(350);
        return true;
      }

      // Some orders complete too quickly to observe a busy state.
      if (
        !sawActivity &&
        Date.now() - start >= 1500 &&
        isSubmitIdle(widget, snapshot) &&
        !findSubmissionError(widget)
      ) {
        await sleep(350);
        return true;
      }

      if (!sawActivity && Date.now() > activityDeadline) {
        break;
      }

      await sleep(50);
    }

    if (sawActivity) {
      await waitUntil(() => isSubmitIdle(widget, snapshot), 45000, 100);
      await sleep(350);
      return true;
    }

    return false;
  }

  async function clickSubmitAndWait(widget, expectedPrice, expectedSize) {
    await waitForSubmitReady(widget, expectedPrice, expectedSize);

    let btn = findSubmitButton(widget);
    if (!btn) throw new Error("Submit button not found");
    if (isSubmitButtonDisabled(btn)) {
      throw new Error("Submit button is disabled — check price and size");
    }

    let lastError = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const snapshot = captureSubmitSnapshot(widget);
      btn = findSubmitButton(widget);
      if (!btn || isSubmitButtonDisabled(btn)) {
        throw new Error("Submit button is disabled — check price and size");
      }

      if (attempt === 0) {
        clickSubmitButtonOnce(btn);
      } else if (!invokeReactHandler(btn)) {
        clickSubmitButtonOnce(btn);
      }

      await sleep(150);
      await confirmOrderDialogIfPresent();

      try {
        const completed = await waitForSubmitCycle(widget, snapshot);
        if (completed) return;
        lastError = new Error("Submit click did not start order placement");
      } catch (err) {
        lastError = err;
        if (findSubmissionError(widget)) throw err;
      }

      if (findSubmissionToast()) return;

      await sleep(500);
    }

    throw lastError || new Error("Submit click did not start order placement");
  }

  async function selectRadioButton(btn) {
    if (!btn) throw new Error("Control button not found");
    if (btn.getAttribute("data-state") !== "checked" && btn.getAttribute("aria-checked") !== "true") {
      await simulateHumanClick(btn);
      await sleep(150);
    }
  }

  async function selectOutcomeButton(btn) {
    if (!btn) throw new Error("Outcome button not found");
    if (btn.getAttribute("data-selected") !== "true") {
      await simulateHumanClick(btn);
      await sleep(150);
    }
  }

  function formatSizeLabel(config) {
    if (config.unit === "usd") {
      return `$${config.size} USD`;
    }
    return `${config.size} shares`;
  }

  async function waitForFormIdle(widget) {
    try {
      await waitUntil(() => {
        const btn = findSubmitButton(widget);
        return btn && !isSubmitBusy(widget) && !isSubmitButtonDisabled(btn);
      }, 15000, 100);
    } catch {
      /* continue if the widget is still settling */
    }
    await sleep(300);
  }

  async function placeSingleOrder(config, priceCents) {
    const widget = findTradeWidget();
    if (!widget) throw new Error("Trade widget not found");

    await waitForFormIdle(widget);
    await ensureLimitOrderType(widget);

    const buySellBtn = findBuySellButton(widget, config.action);
    await selectRadioButton(buySellBtn);

    const outcomeBtn = findOutcomeButton(widget, config.side);
    await selectOutcomeButton(outcomeBtn);

    const priceInput = findLimitPriceInput(widget);
    if (!priceInput) throw new Error("Limit price input not found");
    setNativeInputValue(priceInput, String(priceCents));
    await sleep(150);

    const shareCount = resolveOrderShares(config, priceCents);
    const sizeInput = findSizeInput(widget);
    if (!sizeInput) throw new Error("Shares input not found");
    const sizeValue = formatSharesInput(shareCount);
    setNativeInputValue(sizeInput, sizeValue);
    await sleep(200);

    await clickSubmitAndWait(widget, priceCents, sizeValue);
    return shareCount;
  }

  function buildPriceList(config) {
    const min = Number(config.minPrice);
    const max = Number(config.maxPrice);
    const step = Number(config.step);
    if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(step)) {
      throw new Error("Invalid price range or step");
    }
    if (step <= 0) throw new Error("Step must be greater than 0");
    if (min > max) throw new Error("Min price cannot exceed max price");

    const prices = [];
    for (let p = min; p <= max + 1e-9; p += step) {
      prices.push(Math.round(p * 100) / 100);
    }
    return prices;
  }

  function formatUsd(amount) {
    return amount.toLocaleString("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  function formatAvgCents(cents) {
    if (!Number.isFinite(cents)) return "—";
    if (cents >= 10) return `${cents.toFixed(1)}¢`;
    return `${cents.toFixed(2)}¢`;
  }

  function estimateLadderExpenditure(config) {
    const prices = buildPriceList(config);
    let totalUsd = 0;
    let totalShares = 0;
    let validOrders = 0;
    let skipped = 0;

    for (const price of prices) {
      try {
        const shares = resolveOrderShares(config, price);
        totalUsd += shares * (price / 100);
        totalShares += shares;
        validOrders += 1;
      } catch {
        skipped += 1;
      }
    }

    const avgPriceCents = totalShares > 0 ? (totalUsd / totalShares) * 100 : null;

    return { prices, totalUsd, totalShares, avgPriceCents, validOrders, skipped };
  }

  function updateLadderEstimate(form) {
    const main = panelEl?.querySelector(".pm-order-batch-estimate-main");
    const sub = panelEl?.querySelector(".pm-order-batch-estimate-sub");
    if (!main || !form) return;

    try {
      const config = readConfigFromForm(form);
      if (!Number.isFinite(config.size) || config.size <= 0) {
        main.textContent = "Est. total: —";
        if (sub) sub.textContent = "";
        return;
      }

      const { totalUsd, totalShares, avgPriceCents, validOrders, skipped } =
        estimateLadderExpenditure(config);
      const label = config.action === "sell" ? "Est. total proceeds" : "Est. total cost";
      let text = `${label}: ${formatUsd(totalUsd)} · ${validOrders} order${
        validOrders === 1 ? "" : "s"
      }`;
      if (skipped) text += ` (${skipped} skipped)`;
      main.textContent = text;

      if (sub) {
        if (totalShares > 0) {
          sub.textContent = `${totalShares.toLocaleString()} shares · ${formatAvgCents(avgPriceCents)} avg`;
        } else {
          sub.textContent = "0 shares";
        }
      }
    } catch {
      main.textContent = "Est. total: —";
      if (sub) sub.textContent = "";
    }
  }

  function readConfigFromForm(form) {
    return {
      action: form.querySelector('[name="action"]:checked')?.value || "buy",
      side: form.querySelector('[name="side"]:checked')?.value || "yes",
      minPrice: parseFloat(form.minPrice.value),
      maxPrice: parseFloat(form.maxPrice.value),
      step: parseFloat(form.step.value),
      size: parseFloat(form.size.value),
      unit: form.unit.value,
      delayMs: parseInt(form.delayMs.value, 10) || 500,
    };
  }

  function saveSettings(config) {
    chrome.storage.local.set({ [STORAGE_KEY]: config });
  }

  function loadSettings(form) {
    chrome.storage.local.get({ [STORAGE_KEY]: defaults }, (items) => {
      const s = { ...defaults, ...items[STORAGE_KEY] };
      form.querySelector(`[name="action"][value="${s.action}"]`).checked = true;
      form.querySelector(`[name="side"][value="${s.side}"]`).checked = true;
      form.minPrice.value = s.minPrice;
      form.maxPrice.value = s.maxPrice;
      form.step.value = s.step;
      form.size.value = s.size;
      form.unit.value = s.unit;
      form.delayMs.value = s.delayMs;
      updateLadderEstimate(form);
    });
  }

  function setStatus(text) {
    const el = panelEl?.querySelector(".pm-order-batch-status");
    if (el) el.textContent = text;
  }

  function appendLog(text, type = "info") {
    const log = panelEl?.querySelector(".pm-order-batch-log");
    if (!log) return;
    const line = document.createElement("div");
    line.className = `pm-order-batch-log-line pm-order-batch-log-${type}`;
    line.textContent = text;
    log.prepend(line);
    while (log.children.length > 40) {
      log.lastChild.remove();
    }
  }

  function setRunningState(active) {
    running = active;
    const startBtn = panelEl?.querySelector(".pm-order-batch-start");
    const stopBtn = panelEl?.querySelector(".pm-order-batch-stop");
    const form = panelEl?.querySelector(".pm-order-batch-form");
    if (startBtn) startBtn.disabled = active;
    if (stopBtn) stopBtn.disabled = !active;
    if (form) {
      for (const el of form.querySelectorAll("input, select, button")) {
        if (el.classList.contains("pm-order-batch-start") || el.classList.contains("pm-order-batch-stop")) {
          continue;
        }
        el.disabled = active;
      }
    }
  }

  async function runLadder(config) {
    stopRequested = false;
    setRunningState(true);
    const prices = buildPriceList(config);
    appendLog(
      `Starting ${config.action} ${config.side} ladder: ${prices.length} orders @ ${formatSizeLabel(config)}`,
      "info"
    );

    let finished = false;
    for (let i = 0; i < prices.length; i += 1) {
      if (stopRequested) {
        setStatus("Stopped");
        appendLog("Ladder stopped by user", "warn");
        break;
      }

      const price = prices[i];
      setStatus(`Order ${i + 1}/${prices.length}: ${price}¢`);
      try {
        const shareCount = await placeSingleOrder(config, price);
        const suffix =
          config.unit === "usd"
            ? ` (${shareCount} shares ≈ $${config.size})`
            : "";
        appendLog(`✓ ${price}¢ submitted${suffix}`, "ok");
      } catch (err) {
        appendLog(`✗ ${price}¢ — ${err.message}`, "error");
        setStatus("Error — stopped");
        break;
      }

      if (i < prices.length - 1 && !stopRequested) {
        await sleep(config.delayMs);
      }
      if (i === prices.length - 1 && !stopRequested) {
        finished = true;
      }
    }

    if (finished) {
      setStatus("Done");
      appendLog("Ladder complete", "ok");
    }
    setRunningState(false);
  }

  function buildPanel() {
    const panel = document.createElement("aside");
    panel.id = PANEL_ID;
    panel.className = "pm-order-batch";
    panel.innerHTML = `
      <div class="pm-order-batch-header">
        <h3 class="pm-order-batch-title">Order ladder</h3>
        <button type="button" class="pm-order-batch-toggle" aria-expanded="true" title="Collapse">−</button>
      </div>
      <form class="pm-order-batch-form">
        <fieldset class="pm-order-batch-fieldset">
          <legend>Action</legend>
          <label><input type="radio" name="action" value="buy" checked /> Buy</label>
          <label><input type="radio" name="action" value="sell" /> Sell</label>
        </fieldset>
        <fieldset class="pm-order-batch-fieldset">
          <legend>Side</legend>
          <label><input type="radio" name="side" value="yes" checked /> Yes</label>
          <label><input type="radio" name="side" value="no" /> No</label>
        </fieldset>
        <div class="pm-order-batch-row">
          <label class="pm-order-batch-label">Price range (¢)
            <span class="pm-order-batch-range">
              <input type="number" name="minPrice" min="0.1" max="99.9" step="0.1" required />
              <span>to</span>
              <input type="number" name="maxPrice" min="0.1" max="99.9" step="0.1" required />
            </span>
          </label>
        </div>
        <div class="pm-order-batch-row pm-order-batch-row-split">
          <label class="pm-order-batch-label">Step (¢)
            <input type="number" name="step" min="0.1" max="99" step="0.1" value="1" required />
          </label>
          <label class="pm-order-batch-label">Delay (ms)
            <input type="number" name="delayMs" min="0" max="60000" step="100" value="500" />
          </label>
        </div>
        <div class="pm-order-batch-row pm-order-batch-row-split">
          <label class="pm-order-batch-label">Order size
            <input type="number" name="size" min="0.01" step="any" required />
          </label>
          <label class="pm-order-batch-label">Unit
            <select name="unit">
              <option value="shares">Shares</option>
              <option value="usd">USD → shares</option>
            </select>
          </label>
        </div>
        <p class="pm-order-batch-unit-hint">USD sizes convert to the nearest whole shares at each limit price.</p>
        <div class="pm-order-batch-estimate" aria-live="polite">
          <div class="pm-order-batch-estimate-main">Est. total: —</div>
          <div class="pm-order-batch-estimate-sub"></div>
        </div>
        <div class="pm-order-batch-actions">
          <button type="submit" class="pm-order-batch-start">Start ladder</button>
          <button type="button" class="pm-order-batch-stop" disabled>Stop</button>
        </div>
      </form>
      <div class="pm-order-batch-status">Ready — uses the open Limit order form</div>
      <div class="pm-order-batch-log" aria-live="polite"></div>
    `;

    const form = panel.querySelector(".pm-order-batch-form");
    loadSettings(form);
    updateLadderEstimate(form);

    form.addEventListener("input", () => updateLadderEstimate(form));
    form.addEventListener("change", () => {
      updateLadderEstimate(form);
      if (!running) saveSettings(readConfigFromForm(form));
    });

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (running) return;
      if (!findTradeWidget()) {
        setStatus("Trade widget not found");
        appendLog("Open a market with the trade panel visible", "error");
        return;
      }
      const config = readConfigFromForm(form);
      saveSettings(config);
      runLadder(config);
    });

    panel.querySelector(".pm-order-batch-stop").addEventListener("click", () => {
      stopRequested = true;
      setStatus("Stopping…");
    });

    panel.querySelector(".pm-order-batch-toggle").addEventListener("click", () => {
      const collapsed = panel.classList.toggle("pm-order-batch-collapsed");
      const btn = panel.querySelector(".pm-order-batch-toggle");
      btn.textContent = collapsed ? "+" : "−";
      btn.setAttribute("aria-expanded", String(!collapsed));
    });

    return panel;
  }

  function ensurePanel() {
    if (!findTradeWidget()) {
      panelEl?.remove();
      panelEl = null;
      return;
    }
    if (panelEl?.isConnected) return;
    panelEl = buildPanel();
    document.body.appendChild(panelEl);
  }

  const panelObserver = new MutationObserver(() => ensurePanel());
  panelObserver.observe(document.documentElement, { childList: true, subtree: true });
  ensurePanel();
})();
