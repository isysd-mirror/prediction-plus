(() => {
  "use strict";

  const MONTHS = {
    jan: 0,
    january: 0,
    feb: 1,
    february: 1,
    mar: 2,
    march: 2,
    apr: 3,
    april: 3,
    may: 4,
    jun: 5,
    june: 5,
    jul: 6,
    july: 6,
    aug: 7,
    august: 7,
    sep: 8,
    sept: 8,
    september: 8,
    oct: 9,
    october: 9,
    nov: 10,
    november: 10,
    dec: 11,
    december: 11,
  };

  const MONTH_PATTERN =
    "Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?";

  const BUY_RE = /Buy\s+(Yes|No)\s*(\d+(?:\.\d+)?)\s*¢/i;
  const DATE_LABEL_RE = new RegExp(
    `^(${MONTH_PATTERN})\\s+(\\d{1,2})(?:,\\s*(\\d{4}))?$`,
    "i"
  );
  const DATE_TOKEN_RE = new RegExp(
    `\\b(${MONTH_PATTERN})\\s+(\\d{1,2})(?:,\\s*(\\d{4}))?\\b`,
    "gi"
  );
  const SLUG_DATE_RE =
    /(?:^|-)(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)-(\d{1,2})-(\d{4})(?:-|$)/i;
  const EVENT_SLUG_RE = /\/event\/([^/?#]+)/i;
  const EVENT_NOTES_PREFIX = "pmEventNotes:";

  let showRoiPerDay = true;
  let debounceTimer = null;
  let notesSaveTimer = null;

  chrome.storage.sync.get({ showRoiPerDay: true }, (items) => {
    showRoiPerDay = items.showRoiPerDay;
    scheduleScan();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync" || !changes.showRoiPerDay) return;
    showRoiPerDay = changes.showRoiPerDay.newValue;
    clearProcessedMarkers();
    scheduleScan();
  });

  function scheduleScan() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(scanPage, 250);
  }

  function clearProcessedMarkers() {
    document.querySelectorAll("[data-pm-roi-processed]").forEach((el) => {
      el.removeAttribute("data-pm-roi-processed");
    });
    document.querySelectorAll("[data-pm-roi-watched]").forEach((el) => {
      el.removeAttribute("data-pm-roi-watched");
    });
    document.querySelectorAll(".pm-roi-caption").forEach((el) => el.remove());
    document.querySelectorAll(".pm-roi-stack").forEach((stack) => {
      const parent = stack.parentElement;
      if (!parent) return;
      while (stack.firstChild) {
        parent.insertBefore(stack.firstChild, stack);
      }
      stack.remove();
    });
    document.querySelectorAll(".pm-portfolio-roi").forEach((el) => el.remove());
    document.querySelectorAll(".pm-portfolio-to-win-cell").forEach((el) => {
      el.classList.remove("pm-portfolio-to-win-cell");
    });
    document.querySelectorAll("[data-pm-portfolio-processed]").forEach((el) => {
      el.removeAttribute("data-pm-portfolio-processed");
    });
    document.querySelectorAll("[data-pm-portfolio-watched]").forEach((el) => {
      el.removeAttribute("data-pm-portfolio-watched");
    });
    document.querySelectorAll(".pm-event-header-roi").forEach((el) => el.remove());
    document.querySelectorAll("[data-pm-event-header-roi-watched]").forEach((el) => {
      el.removeAttribute("data-pm-event-header-roi-watched");
    });
    delete document.body.dataset.pmPortfolioListWatched;
    delete document.body.dataset.pmTradeWidgetWatched;
  }

  function scanPage() {
    if (isPortfolioPage()) {
      scanPortfolioPositions();
    }
    scanMarketBuyButtons();
    scanEventHeaderRoi();
    scanEventNotes();
  }

  function getEventSlug() {
    const match = window.location.pathname.match(EVENT_SLUG_RE);
    return match ? match[1] : null;
  }

  function eventNotesStorageKey(slug) {
    return EVENT_NOTES_PREFIX + slug;
  }

  function findEventNotesInsertBefore() {
    const tablist = document.querySelector(
      '[role="tablist"][aria-label="Market information"]'
    );
    if (!tablist) return null;

    let el = tablist;
    while (el && el !== document.body) {
      if (
        el.classList?.contains("fresnel-container") &&
        el.classList?.contains("fresnel-greaterThanOrEqual-lg")
      ) {
        return el;
      }
      el = el.parentElement;
    }
    return null;
  }

  function scanEventNotes() {
    const slug = getEventSlug();
    if (!slug) {
      document.querySelector(".pm-event-notes")?.remove();
      return;
    }

    const insertBefore = findEventNotesInsertBefore();
    if (!insertBefore?.parentElement) return;

    let block = document.querySelector(".pm-event-notes");
    if (block && block.dataset.pmEventSlug !== slug) {
      block.remove();
      block = null;
    }

    if (!block) {
      block = buildEventNotesBlock(slug);
      insertBefore.parentElement.insertBefore(block, insertBefore);
      loadEventNotes(slug, block);
      return;
    }

    if (block.nextElementSibling !== insertBefore) {
      insertBefore.parentElement.insertBefore(block, insertBefore);
    }
  }

  function buildEventNotesBlock(slug) {
    const block = document.createElement("section");
    block.className = "pm-event-notes";
    block.dataset.pmEventSlug = slug;

    const heading = document.createElement("h2");
    heading.className = "pm-event-notes-heading";
    heading.textContent = "Private notes";

    const hint = document.createElement("p");
    hint.className = "pm-event-notes-hint";
    hint.textContent = "Saved locally in your browser. Only you can see these.";

    const textarea = document.createElement("textarea");
    textarea.className = "pm-event-notes-input";
    textarea.placeholder = "Add notes for this event…";
    textarea.rows = 4;
    textarea.spellcheck = true;

    textarea.addEventListener("input", () => {
      scheduleEventNotesSave(slug, textarea.value);
    });

    block.appendChild(heading);
    block.appendChild(hint);
    block.appendChild(textarea);
    return block;
  }

  function loadEventNotes(slug, block) {
    const textarea = block.querySelector(".pm-event-notes-input");
    if (!textarea) return;

    chrome.storage.local.get({ [eventNotesStorageKey(slug)]: "" }, (items) => {
      if (block.dataset.pmEventSlug !== slug) return;
      textarea.value = items[eventNotesStorageKey(slug)] || "";
    });
  }

  function scheduleEventNotesSave(slug, value) {
    if (notesSaveTimer) clearTimeout(notesSaveTimer);
    notesSaveTimer = setTimeout(() => {
      chrome.storage.local.set({ [eventNotesStorageKey(slug)]: value });
    }, 400);
  }

  const SHORT_DATE_TAB_RE = new RegExp(
    `^(${MONTH_PATTERN})\\s+\\d{1,2}$`,
    "i"
  );

  function scanEventHeaderRoi() {
    if (!getEventSlug()) {
      document.querySelector(".pm-event-header-roi")?.remove();
      return;
    }

    const chanceRow = findEventHeaderChanceRow();
    if (!chanceRow) {
      document.querySelector(".pm-event-header-roi")?.remove();
      return;
    }

    const price = getTabbedEventTradePrice(chanceRow);
    if (price == null) return;

    const settlement = findTabbedEventEndDate();
    ensureTradeWidgetWatcher();
    watchEventHeaderRoi(chanceRow);

    let block = chanceRow.querySelector(":scope > .pm-event-header-roi");
    if (!block) {
      block = document.createElement("span");
      block.className = "pm-event-header-roi";
      block.dataset.pmRoiProcessed = "1";
      chanceRow.appendChild(block);
    }

    updateEventHeaderRoi(block, price, settlement);
  }

  function findEventHeaderChanceRow() {
    const container = document.querySelector("#event-detail-container");
    if (!container || !hasEventDateTabs(container)) return null;

    for (const row of container.querySelectorAll("div.font-semibold.flex.items-center.gap-2")) {
      if (row.querySelector("number-flow-react.text-text-brand")) {
        return row;
      }
    }
    return null;
  }

  function hasEventDateTabs(container) {
    let dateTabCount = 0;
    for (const link of container.querySelectorAll('a[href*="/event/"]')) {
      const text = normalizeText(link.textContent);
      if (!text || /^(past|more)$/i.test(text)) continue;
      if (SHORT_DATE_TAB_RE.test(text)) dateTabCount += 1;
    }
    return dateTabCount >= 2;
  }

  function readNumberFlowReact(el) {
    const sr = el?.shadowRoot;
    if (!sr) return null;

    const digits = sr.querySelectorAll(".digit");
    let out = "";
    for (const digit of digits) {
      const visible = digit.querySelector(".digit__num:not([inert])");
      if (visible) {
        out += visible.textContent.trim();
        continue;
      }
      const current = getComputedStyle(digit).getPropertyValue("--current").trim();
      if (current) out += current;
    }
    return out || null;
  }

  function parseCentsFromTradeButton(btn) {
    if (!btn) return null;

    const text = normalizeText(btn.textContent);
    let match = text.match(/(\d+(?:\.\d+)?)\s*¢/);
    if (match) return parseFloat(match[1]);

    match = text.match(/\b(?:yes|no)\s*(\d+(?:\.\d+)?)\s*¢?/i);
    if (match) return parseFloat(match[1]);

    const flow = readNumberFlowReact(btn.querySelector("number-flow-react"));
    if (flow) return parseFloat(flow);

    return null;
  }

  function findSelectedTradeButton() {
    const selectors = [
      '#trade-widget button.trading-button[data-selected="true"][data-color="green"]',
      '#trade-widget button.trading-button[data-selected="true"]',
      'button.trading-button[data-selected="true"][data-color="green"]',
      'button.trading-button[role="radio"][aria-checked="true"]',
      'button.trading-button[data-selected="true"]',
    ];
    for (const selector of selectors) {
      const btn = document.querySelector(selector);
      if (btn) return btn;
    }
    return null;
  }

  function getSelectedTradeWidgetPrice() {
    const cents = parseCentsFromTradeButton(findSelectedTradeButton());
    if (cents == null || !Number.isFinite(cents)) return null;
    return cents / 100;
  }

  function getHeaderChancePercent(chanceRow) {
    const nf = chanceRow.querySelector("number-flow-react.text-text-brand");
    const flow = readNumberFlowReact(nf);
    if (flow) {
      const pct = parseFloat(flow);
      if (Number.isFinite(pct) && pct > 0 && pct < 100) return pct / 100;
    }

    const match = normalizeText(nf?.textContent).match(/(\d+(?:\.\d+)?)/);
    if (!match) return null;
    const value = parseFloat(match[1]);
    if (value <= 0 || value >= 100) return null;
    return value / 100;
  }

  function getTabbedEventTradePrice(chanceRow) {
    return getSelectedTradeWidgetPrice() ?? getHeaderChancePercent(chanceRow);
  }

  function findTabbedEventEndDate() {
    const container = document.querySelector("#event-detail-container") || document.body;

    for (const elem of container.querySelectorAll("span, time")) {
      const text = normalizeText(elem.textContent);
      if (!/\b\d{4}\b/.test(text)) continue;
      const fromText = parseDateLabel(text);
      if (fromText) return fromText;
      if (elem.dateTime) {
        const fromAttr = new Date(elem.dateTime);
        if (!Number.isNaN(fromAttr.getTime())) return fromAttr;
      }
    }

    return scrapeGlobalEndDate() || parseDateFromTitle();
  }

  function ensureTradeWidgetWatcher() {
    if (document.body.dataset.pmTradeWidgetWatched === "1") return;

    const roots = [
      document.querySelector("#trade-widget"),
      document.querySelector("#outcome-buttons"),
      document.querySelector(".web-shell-bottom-nav"),
    ].filter(Boolean);
    if (!roots.length) return;

    document.body.dataset.pmTradeWidgetWatched = "1";
    const observer = new MutationObserver(() => scheduleScan());
    for (const root of roots) {
      observer.observe(root, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["data-selected", "aria-checked", "data-state"],
      });
    }
  }

  function watchEventHeaderRoi(chanceRow) {
    if (chanceRow.dataset.pmEventHeaderRoiWatched === "1") return;
    chanceRow.dataset.pmEventHeaderRoiWatched = "1";
    const observer = new MutationObserver(() => scheduleScan());
    observer.observe(chanceRow, { childList: true, subtree: true, characterData: true });
  }

  function updateEventHeaderRoi(block, price, settlement) {
    const roiPct = calcRoiPercent(price);
    let pct = block.querySelector(".pm-event-header-roi-pct");
    if (!pct) {
      pct = document.createElement("span");
      pct.className = "pm-event-header-roi-pct";
      block.appendChild(pct);
    }
    pct.textContent = formatPct(roiPct);

    let dayLine = block.querySelector(".pm-event-header-roi-dayline");
    if (showRoiPerDay && settlement) {
      const days = daysUntilSettlement(settlement);
      if (days > 0) {
        if (!dayLine) {
          dayLine = document.createElement("span");
          dayLine.className = "pm-event-header-roi-dayline";
          block.appendChild(dayLine);
        }
        dayLine.hidden = false;
        dayLine.textContent = `${formatPct(roiPct / days)}/day · ${formatDays(days)}`;
        return;
      }
    }

    if (dayLine) dayLine.hidden = true;
  }

  function isPortfolioPage() {
    return /\/portfolio(?:\/|$|\?)/i.test(window.location.pathname + window.location.search);
  }

  function scanMarketBuyButtons() {
    const candidates = document.querySelectorAll("button, a[role='button'], a");
    for (const el of candidates) {
      if (!isOutermostBuyControl(el)) continue;
      const text = getBuyControlText(el);
      if (!BUY_RE.test(text)) continue;
      if (el.dataset.pmRoiProcessed === "1") {
        refreshBuyControl(el);
      } else {
        decorateBuyControl(el);
      }
    }
  }

  function isOutermostBuyControl(el) {
    for (const child of el.querySelectorAll("button, a[role='button'], a")) {
      if (child === el) continue;
      if (BUY_RE.test(getBuyControlText(child))) return false;
    }
    return true;
  }

  function getBuyControlText(control) {
    const clone = control.cloneNode(true);
    clone.querySelectorAll(".pm-roi-caption").forEach((line) => line.remove());
    return normalizeText(clone.textContent);
  }

  function decorateBuyControl(control) {
    const text = getBuyControlText(control);
    const allMatches = [...text.matchAll(new RegExp(BUY_RE.source, "gi"))];
    if (!allMatches.length) return;

    const matches = narrowMatchesForControl(control, allMatches);
    if (!matches.length) return;

    markBuyControlProcessed(control);
    watchBuyControl(control);
    const settlement = findSettlementDate(control);

    for (const m of matches) {
      const side = m[1];
      const price = parseFloat(m[2]) / 100;
      injectRoiCaption(control, side, price, settlement);
    }
  }

  function refreshBuyControl(control) {
    const text = getBuyControlText(control);
    const allMatches = [...text.matchAll(new RegExp(BUY_RE.source, "gi"))];
    if (!allMatches.length) return;

    const matches = narrowMatchesForControl(control, allMatches);
    if (!matches.length) return;

    const settlement = findSettlementDate(control);
    const stack =
      control.parentElement?.classList.contains("pm-roi-stack") ? control.parentElement : null;

    for (const m of matches) {
      const side = m[1];
      const sideKey = side.toLowerCase();
      const price = parseFloat(m[2]) / 100;
      const caption = stack?.querySelector(`:scope > .pm-roi-caption[data-pm-side="${sideKey}"]`);

      if (!caption) {
        injectRoiCaption(control, side, price, settlement);
        continue;
      }

      updateRoiCaption(caption, price, settlement);
    }
  }

  function narrowMatchesForControl(control, matches) {
    if (matches.length === 1) return matches;

    const sideHint = getSideHint(control);
    if (sideHint) {
      const sideMatches = matches.filter((m) => m[1].toLowerCase() === sideHint);
      if (sideMatches.length) return sideMatches;
    }

    return matches;
  }

  function getSideHint(control) {
    const chunks = [
      control.getAttribute("aria-label") || "",
      control.getAttribute("title") || "",
      normalizeText(control.textContent),
    ];

    for (const chunk of chunks) {
      const hasYes = /\bbuy\s+yes\b/i.test(chunk);
      const hasNo = /\bbuy\s+no\b/i.test(chunk);
      if (hasYes && !hasNo) return "yes";
      if (hasNo && !hasYes) return "no";
    }

    return null;
  }

  function markBuyControlProcessed(control) {
    control.dataset.pmRoiProcessed = "1";
  }

  function watchBuyControl(control) {
    if (control.dataset.pmRoiWatched === "1") return;
    control.dataset.pmRoiWatched = "1";

    const observer = new MutationObserver(() => scheduleScan());
    observer.observe(control, { childList: true, subtree: true, characterData: true });
  }

  function ensureStack(control) {
    const parent = control.parentElement;
    if (parent?.classList.contains("pm-roi-stack")) return parent;

    const stack = document.createElement("span");
    stack.className = "pm-roi-stack";
    parent?.insertBefore(stack, control);
    stack.appendChild(control);
    return stack;
  }

  function injectRoiCaption(control, side, price, settlement) {
    const sideKey = side.toLowerCase();
    const stack = ensureStack(control);
    const existing = stack.querySelector(`:scope > .pm-roi-caption[data-pm-side="${sideKey}"]`);
    if (existing) {
      updateRoiCaption(existing, price, settlement);
      return;
    }

    const caption = buildRoiCaption(sideKey, price, settlement);
    stack.appendChild(caption);
  }

  function buildRoiCaption(sideKey, price, settlement) {
    const caption = document.createElement("span");
    caption.className = `pm-roi-caption pm-roi-${sideKey}`;
    caption.dataset.pmRoiProcessed = "1";
    caption.dataset.pmSide = sideKey;
    updateRoiCaption(caption, price, settlement);
    return caption;
  }

  function updateRoiCaption(caption, price, settlement) {
    const roiPct = calcRoiPercent(price);

    let main = caption.querySelector(".pm-roi-caption-main");
    if (!main) {
      main = document.createElement("span");
      main.className = "pm-roi-caption-main";
      caption.appendChild(main);
    }
    main.textContent = `To Win: ${formatPct(roiPct)}`;

    let sub = caption.querySelector(".pm-roi-caption-sub");
    if (showRoiPerDay && settlement) {
      const days = daysUntilSettlement(settlement);
      if (days > 0) {
        if (!sub) {
          sub = document.createElement("span");
          sub.className = "pm-roi-caption-sub";
          caption.appendChild(sub);
        }
        sub.textContent = `${formatPct(roiPct / days)}/${formatDays(days)}`;
        return;
      }
    }

    sub?.remove();
  }

  const DOLLAR_RE = /\$\s*([\d,]+(?:\.\d+)?)/;
  const BY_DATE_RE = new RegExp(
    `\\bby\\s+(${MONTH_PATTERN})\\s+(\\d{1,2})(?:,?\\s+(\\d{4}))?`,
    "i"
  );

  function scanPortfolioPositions() {
    ensurePortfolioListWatcher();
    const rows = document.querySelectorAll(
      "[data-item-index] .hidden.lg\\:flex.w-full.items-center.gap-2, " +
        "[data-known-size] .hidden.lg\\:flex.w-full.items-center.gap-2, " +
        '[data-testid="virtuoso-item-list"] .hidden.lg\\:flex.w-full.items-center.gap-2'
    );
    for (const row of rows) {
      processPortfolioFlexRow(row);
    }
  }

  function ensurePortfolioListWatcher() {
    if (document.body.dataset.pmPortfolioListWatched === "1") return;
    const list = document.querySelector('[data-testid="virtuoso-item-list"]');
    if (!list) return;
    document.body.dataset.pmPortfolioListWatched = "1";
    const observer = new MutationObserver(() => scheduleScan());
    observer.observe(list, { childList: true, subtree: true, characterData: true });
  }

  function processPortfolioFlexRow(row) {
    if (!row.querySelector('a[href*="/event/"], a[href*="/sports/"]')) return;

    const cols = [...row.children];
    if (cols.length < 5) return;

    const tradedCell = cols[2];
    const toWinCell = cols[3];
    const valueCell = cols[4];
    const traded = parseDollarAmount(getPortfolioCellText(tradedCell));
    const toWin = parseDollarAmount(getPortfolioCellText(toWinCell));
    const value = parsePortfolioValue(row, valueCell);
    if (toWin == null || traded == null || traded <= 0) return;

    const settlement = findSettlementForPortfolioRow(row);
    const metrics = buildPortfolioMetrics(traded, toWin, value, settlement);

    if (row.dataset.pmPortfolioProcessed !== "1") {
      row.dataset.pmPortfolioProcessed = "1";
      watchPortfolioRow(row);
    }

    updatePortfolioRoiDisplay(toWinCell, metrics);
  }

  function parseShareCount(row) {
    const m = row.children[0]?.textContent.match(/([\d,]+(?:\.\d+)?)\s*shares/i);
    if (!m) return null;
    return parseFloat(m[1].replace(/,/g, ""));
  }

  function parseNowPrice(row) {
    const cell = row.children[1];
    if (!cell) return null;

    const nowSpan = cell.querySelector("span.text-text-primary");
    if (nowSpan) {
      const match = nowSpan.textContent.match(/(\d+(?:\.\d+)?)\s*¢/);
      if (match) return parseFloat(match[1]) / 100;
    }

    const spans = cell.querySelectorAll("span");
    for (let i = spans.length - 1; i >= 0; i -= 1) {
      const match = spans[i].textContent.match(/(\d+(?:\.\d+)?)\s*¢/);
      if (match) return parseFloat(match[1]) / 100;
    }

    return null;
  }

  function parsePortfolioValue(row, valueCell) {
    const shares = parseShareCount(row);
    const nowPrice = parseNowPrice(row);
    if (shares != null && nowPrice != null) {
      return shares * nowPrice;
    }

    return parseDollarAmount(getPortfolioCellText(valueCell));
  }

  function updatePortfolioRoiDisplay(toWinCell, metrics) {
    injectPortfolioRoi(toWinCell, metrics);
  }

  function getPortfolioCellText(cell) {
    const clone = cell.cloneNode(true);
    clone.querySelectorAll(".pm-portfolio-roi").forEach((el) => el.remove());
    return normalizeText(clone.textContent);
  }

  function parseDollarAmount(text) {
    const match = normalizeText(text).match(DOLLAR_RE);
    if (!match) return null;
    return parseFloat(match[1].replace(/,/g, ""));
  }

  function buildPortfolioMetrics(traded, toWin, value, settlement) {
    const netProfit = toWin - traded;
    const roiPct = calcRoiFromCost(traded, toWin);
    const days = settlement ? daysUntilSettlement(settlement) : null;
    let roiPerDay = null;
    if (value != null && value > 0 && days != null && days > 0) {
      const roiFromValuePct = ((toWin - value) / value) * 100;
      roiPerDay = roiFromValuePct / days;
    }
    return { netProfit, roiPct, roiPerDay, days, value };
  }

  function calcRoiFromCost(traded, toWin) {
    if (traded <= 0) return 0;
    return ((toWin - traded) / traded) * 100;
  }

  function formatSignedDollars(amount) {
    if (!Number.isFinite(amount)) return "—";
    const sign = amount < 0 ? "-" : "";
    return `${sign}$${Math.abs(amount).toFixed(2)}`;
  }

  function injectPortfolioRoi(toWinCell, metrics) {
    toWinCell.classList.add("pm-portfolio-to-win-cell");
    const block = ensurePortfolioRoiBlock(toWinCell);
    updatePortfolioRoiBlock(block, metrics);
  }

  function ensurePortfolioRoiBlock(toWinCell) {
    let block = toWinCell.querySelector(":scope > .pm-portfolio-roi");
    if (block) return block;

    block = document.createElement("div");
    block.className = "pm-portfolio-roi";
    block.dataset.pmRoiProcessed = "1";

    for (let i = 0; i < 4; i += 1) {
      const line = document.createElement("span");
      line.className = "pm-portfolio-roi-line";
      block.appendChild(line);
    }

    toWinCell.appendChild(block);
    return block;
  }

  function updatePortfolioRoiBlock(block, metrics) {
    const lines = block.querySelectorAll(".pm-portfolio-roi-line");
    if (lines[0]) lines[0].textContent = formatSignedDollars(metrics.netProfit);
    if (lines[1]) lines[1].textContent = formatPct(metrics.roiPct);
    if (lines[2]) {
      if (metrics.roiPerDay != null) {
        lines[2].hidden = false;
        lines[2].textContent = `${formatPct(metrics.roiPerDay)}/day`;
      } else {
        lines[2].hidden = true;
      }
    }
    if (lines[3]) {
      if (metrics.days != null && metrics.days > 0) {
        lines[3].hidden = false;
        lines[3].textContent = formatDays(metrics.days);
      } else {
        lines[3].hidden = true;
      }
    }
  }

  function watchPortfolioRow(row) {
    if (row.dataset.pmPortfolioWatched === "1") return;
    row.dataset.pmPortfolioWatched = "1";

    const observer = new MutationObserver(() => scheduleScan());
    observer.observe(row, { childList: true, subtree: true, characterData: true });
  }

  function findSettlementForPortfolioRow(row) {
    const link = row.querySelector('a[href*="/event/"], a[href*="/sports/"]');
    if (link) {
      const href = link.getAttribute("href") || "";
      const slug = href.split("/").filter(Boolean).pop() || "";
      const fromSlug = parseSettlementFromSlug(slug);
      if (fromSlug) return fromSlug;
    }

    const title = row.querySelector("h2, [class*='line-clamp']");
    if (title) {
      const fromTitle = parseDateFromTitleText(title.textContent || "");
      if (fromTitle) return fromTitle;
    }

    return findDateNearElement(row) || extractDateFromText(row.textContent);
  }

  function parseDateFromTitleText(text) {
    const byMatch = text.match(BY_DATE_RE);
    if (byMatch) {
      const month = MONTHS[byMatch[1].toLowerCase()];
      if (month !== undefined) {
        const day = parseInt(byMatch[2], 10);
        const year = byMatch[3] ? parseInt(byMatch[3], 10) : inferYear(month, day);
        return new Date(Date.UTC(year, month, day));
      }
    }
    return extractDateFromText(text);
  }

  function parseSettlementFromSlug(slug) {
    const m = slug.match(SLUG_DATE_RE);
    if (!m) return null;
    const month = MONTHS[m[1].toLowerCase()];
    const day = parseInt(m[2], 10);
    const year = parseInt(m[3], 10);
    if (month === undefined) return null;
    return new Date(Date.UTC(year, month, day));
  }

  /** ROI if this side wins: net profit / cost = (1 - price) / price */
  function calcRoiPercent(price) {
    if (price <= 0 || price >= 1) return 0;
    return ((1 - price) / price) * 100;
  }

  function formatPct(value) {
    if (!Number.isFinite(value)) return "—";
    return `${value.toFixed(1)}%`;
  }

  function formatDays(days) {
    if (days < 1) return "<1d";
    if (days < 10) return `${days.toFixed(1)}d`;
    return `${Math.round(days)}d`;
  }

  /** Listed date ends at 00:00 UTC on the following calendar day. */
  function daysUntilSettlement(settlement) {
    const end = endOfListedDayUtc(settlement);
    const ms = end.getTime() - Date.now();
    return ms / (24 * 60 * 60 * 1000);
  }

  function endOfListedDayUtc(d) {
    return new Date(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0)
    );
  }

  function findSettlementDate(nearEl) {
    const nearby = findDateNearElement(nearEl);
    if (nearby) return nearby;

    if (!isMultiOutcomeEventPage()) {
      const fromUrl = parseSettlementFromUrl();
      if (fromUrl) return fromUrl;
    }

    return parseDateFromTitle() || scrapeGlobalEndDate();
  }

  function isMultiOutcomeEventPage() {
    const dates = collectStandaloneDates(document.body);
    const unique = new Set(dates.map((d) => d.getTime()));
    return unique.size >= 2;
  }

  function findDateNearElement(el) {
    let node = el.parentElement;
    for (let depth = 0; depth < 15 && node; depth += 1) {
      const dates = collectPrecedingDates(node, el);
      if (dates.length) return dates[dates.length - 1];
      node = node.parentElement;
    }

    return findDateInPrecedingSiblings(el);
  }

  function collectPrecedingDates(container, beforeEl) {
    const dates = [];
    const elements = container.querySelectorAll("*");

    for (const elem of elements) {
      if (elem === beforeEl || beforeEl.contains(elem)) break;
      const parsed = parseStandaloneDateElement(elem);
      if (parsed) dates.push(parsed);
    }

    return dates;
  }

  function findDateInPrecedingSiblings(el) {
    let node = el;
    for (let depth = 0; depth < 8 && node; depth += 1) {
      let sibling = node.previousElementSibling;
      while (sibling) {
        const fromSibling = findLastStandaloneDateInSubtree(sibling);
        if (fromSibling) return fromSibling;
        sibling = sibling.previousElementSibling;
      }
      node = node.parentElement;
    }
    return null;
  }

  function findLastStandaloneDateInSubtree(root) {
    const dates = collectStandaloneDates(root);
    return dates.length ? dates[dates.length - 1] : null;
  }

  function collectStandaloneDates(root) {
    const dates = [];
    for (const elem of root.querySelectorAll("*")) {
      const parsed = parseStandaloneDateElement(elem);
      if (parsed) dates.push(parsed);
    }

    const rootDate = parseStandaloneDateElement(root);
    if (rootDate) dates.push(rootDate);

    return dates;
  }

  function parseStandaloneDateElement(elem) {
    if (!elem || elem.closest(".pm-roi-caption, .pm-roi-stack, .pm-portfolio-roi")) return null;

    const text = normalizeText(elem.textContent);
    if (!text || text.length > 40) return null;
    if (/buy\s+(yes|no)/i.test(text)) return null;
    if (/\$[\d,]+/.test(text) && !DATE_LABEL_RE.test(text)) return null;

    return parseDateLabel(text);
  }

  function extractDateFromText(text) {
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      const d = parseDateLabel(line);
      if (d) return d;
    }

    return findFirstDateInText(text);
  }

  function findFirstDateInText(text) {
    DATE_TOKEN_RE.lastIndex = 0;
    const m = DATE_TOKEN_RE.exec(text);
    if (!m) return null;
    return dateFromMatch(m);
  }

  function parseDateLabel(label) {
    const m = label.match(DATE_LABEL_RE);
    if (!m) return null;
    return dateFromMatch(m);
  }

  function dateFromMatch(m) {
    const monthKey = m[1].toLowerCase();
    const month = MONTHS[monthKey];
    if (month === undefined) return null;
    const day = parseInt(m[2], 10);
    const year = m[3] ? parseInt(m[3], 10) : inferYear(month, day);
    return new Date(Date.UTC(year, month, day));
  }

  function inferYear(month, day) {
    const now = new Date();
    const year = now.getUTCFullYear();
    const candidate = new Date(Date.UTC(year, month, day));
    if (candidate.getTime() < now.getTime() - 30 * 24 * 60 * 60 * 1000) {
      return year + 1;
    }
    return year;
  }

  function parseSettlementFromUrl() {
    const slug = window.location.pathname.split("/").pop() || "";
    return parseSettlementFromSlug(slug);
  }

  function scrapeGlobalEndDate() {
    const labels = findElementsWithExactText("End Date");
    for (const label of labels) {
      const block = label.closest("div, section, li, tr") || label.parentElement;
      if (!block) continue;
      const parsed = extractDateFromText(block.textContent.replace("End Date", ""));
      if (parsed) return parsed;
    }
    return null;
  }

  function parseDateFromTitle() {
    const title = document.title || "";
    const h1 = document.querySelector("h1")?.textContent || "";
    const blob = `${title} ${h1}`;
    const byMatch = blob.match(
      new RegExp(`\\bby\\s+(${MONTH_PATTERN})\\s+(\\d{1,2}),?\\s+(\\d{4})`, "i")
    );
    if (byMatch) {
      const month = MONTHS[byMatch[1].toLowerCase()];
      return new Date(Date.UTC(parseInt(byMatch[3], 10), month, parseInt(byMatch[2], 10)));
    }
    return extractDateFromText(blob);
  }

  function findElementsWithExactText(text) {
    const out = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (walker.currentNode.textContent.trim() === text) {
        out.push(walker.currentNode.parentElement);
      }
    }
    return out;
  }

  function normalizeText(value) {
    return (value || "").replace(/\s+/g, " ").trim();
  }

  const observer = new MutationObserver(() => scheduleScan());
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
  });

  scheduleScan();
  setInterval(scheduleScan, 60000);
})();
