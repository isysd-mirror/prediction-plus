# Polymarket ROI Browser Extension

Chrome/Edge extension (v0.3.1) that overlays ROI metrics on Polymarket **market buy buttons**, **portfolio positions**, and **tabbed event page headers**, plus **private notes**, a **decision & probability table**, and an **order ladder helper** on event pages.

## Features

### Market pages (`/event/...`, sports markets)

Below each **Buy Yes** / **Buy No** button:

| Line | Example | Meaning |
|------|---------|---------|
| To Win | `To Win: 42.9%` | ROI if the side wins at $1 payout (net profit ÷ cost) |
| Per day | `11.2%/4.4d` | ROI ÷ days until settlement (optional; see Settings) |

- **Live updates** when buy prices change on the page
- **Per-row settlement dates** on multi-outcome event pages (uses the date label nearest each button, not the URL slug)
- Color-coded by side (green for Yes, red for No)

Example: buy at 70¢ → profit 30¢ on 70¢ cost → **42.9% ROI**

### Tabbed event pages (date tabs)

Some events list different settlement dates as **tabs** (e.g. May 31, Jun 15, Jun 30) instead of a single outcomes table. On these pages, ROI appears **inline in the chart header**, to the right of the main chance display (e.g. `34% ↓ 41%`):

| Part | Example | Meaning |
|------|---------|---------|
| ROI | `194.1%` | ROI if the selected Yes/No side wins at current price |
| ROI / day | `5.9%/day` | ROI ÷ days until settlement (optional; see Settings) |
| Days left | `33d` | Time until settlement |

- Price is read from the **trade widget** (Yes/No button); falls back to the header chance % on mobile
- **Live updates** when you switch Yes/No or when prices change
- Works with Polymarket’s animated `number-flow-react` price display

### Private notes (event pages)

On `/event/...` pages, a **Private notes** section appears between the markets block and **Rules**:

- Notes are saved **locally in your browser** (`chrome.storage.local`) — not synced
- One note per event slug; auto-saves as you type (400ms debounce)
- Stays correctly positioned when Polymarket re-renders the page

### Decision & probability (event pages)

Below **Private notes**, an interactive **Decision & probability** table helps you model an event as a chain of factors:

| Column | Example | Meaning |
|--------|---------|---------|
| Factor | `Disagreement on core issue` | Free-text description of a hurdle or driver |
| Outcome | `Yes` / `No` | Which side this factor supports if it resolves that way |
| Probability | `90%` | Your estimate that this factor resolves as stated |

- **Add factor** / **×** to add or remove rows
- **Estimated Yes** and **Estimated No** chain rows in series per outcome:
  - Start at 100%, multiply remaining uncertainty by `(100 − p)%` for each row
  - Final estimate = `100 − remaining` (e.g. two 90% Yes rows → **99%**, not 81%)
- Estimates show **up to 5 decimal places** when needed for very unlikely outcomes
- Saved **locally per event slug** (`chrome.storage.local`, 400ms debounce)

### Order ladder (trade widget)

When the Polymarket **trade panel** is visible, an **Order ladder** panel appears in the bottom-right corner. It fills in the Limit order form and submits a range of prices automatically.

| Setting | Example | Meaning |
|---------|---------|---------|
| Action | Buy / Sell | Matches the Buy/Sell tab in the trade widget |
| Side | Yes / No | Outcome button to select |
| Price range | `1` to `50` ¢ | Limit prices to place, inclusive |
| Step | `1` ¢ | Price increment between orders (default 1¢) |
| Order size | `10` | Shares per order, or USD budget per order |
| Unit | Shares / USD → shares | Shares entered directly; USD converted to nearest whole shares at each price (`round($ ÷ price)`) |
| Delay | `500` ms | Pause between completed submissions |

Before you click **Start ladder**, a live estimate shows:

| Line | Example | Meaning |
|------|---------|---------|
| Total cost | `Est. total cost: $127.50 · 51 orders` | Sum of all limit-order costs (proceeds for sells) |
| Shares & avg | `1,020 shares · 12.5¢ avg` | Total shares across the ladder and weighted average price |

- Always fills the **Shares** field (no USD toggle on the Polymarket form)
- Switches to **Limit** order type if needed
- Waits for each submission to finish before placing the next order
- **Start ladder** / **Stop** with a live status log
- Settings are saved locally and restored on reload
- **Use at your own risk** — double-check side, size, and price range before starting

### Portfolio page (`/portfolio`, Positions tab)

Under the **TO WIN** column for each position (desktop layout):

| Line | Example | Meaning |
|------|---------|---------|
| Net profit | `$7450.76` | TO WIN − TRADED |
| ROI | `83.8%` | Net profit ÷ TRADED |
| ROI / day | `11.2%/day` | `((TO WIN − current value) ÷ current value) ÷ days` |
| Days left | `4.4d` | Time until settlement |

- **Net profit and ROI always show**
- **ROI / day** and **days left** are hidden when there is no settlement date or current value
- **Live updates** when the **Now** price changes (current value = shares × Now price)
- Works with Polymarket’s virtualized position list

## Settlement dates

Date-only contracts end at **midnight UTC at the start of the day after** the listed date.

Dates are inferred from (in order):

1. Nearby date label on the page (e.g. `May 31`, `May 31, 2026`) — used per button on multi-outcome pages
2. End date with year near the chart/volume row (tabbed event pages)
3. Market slug in the URL (single-outcome pages only)
4. Page **End Date** metadata
5. Question/title text (`by May 31, 2026`)

On portfolio rows, dates also come from the market link slug and row title.

## Install (unpacked)

1. Open Chrome → `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select this folder: `browser-extension/`
5. After updating the extension, click **Reload** on `chrome://extensions` (a normal page refresh is not enough)

## Settings

Click the extension icon to toggle **Show ROI / day until settlement** (on by default).

This setting applies to **market buy buttons** and **tabbed event page headers**. Portfolio ROI / day is shown whenever a settlement date and current value are available.

## Files

- `manifest.json` — extension manifest (MV3)
- `content.js` — scrapes prices/dates, injects ROI overlays, private notes, and decision table
- `order-batch.js` — order ladder panel and limit-order automation
- `content.css` — overlay, notes, decision table, and order ladder styling
- `popup.html` / `popup.js` — settings UI

## License

MIT — Copyright (c) 2026 Ira Miller. See [LICENSE](LICENSE).
