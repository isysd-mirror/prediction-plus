# Polymarket ROI Browser Extension

Chrome/Edge extension that overlays ROI metrics on Polymarket **market buy buttons** and **portfolio positions**.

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
2. Market slug in the URL (single-outcome pages only)
3. Page **End Date** metadata
4. Question/title text (`by May 31, 2026`)

On portfolio rows, dates also come from the market link slug and row title.

## Install (unpacked)

1. Open Chrome → `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select this folder: `browser-extension/`

## Settings

Click the extension icon to toggle **Show ROI / day until settlement** (on by default).

This setting applies to **market buy buttons** only. Portfolio ROI / day is shown whenever a settlement date and current value are available.

## Files

- `manifest.json` — extension manifest (MV3)
- `content.js` — scrapes prices/dates, injects ROI overlays
- `content.css` — overlay styling
- `popup.html` / `popup.js` — settings UI

## License

MIT — Copyright (c) 2026 Ira Miller. See [LICENSE](LICENSE).
