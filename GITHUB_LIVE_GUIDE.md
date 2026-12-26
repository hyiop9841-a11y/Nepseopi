# Connecting NEPSE Sahayak to real-time NEPSE data + news

Two ways to go live. **Path A needs no extra setup** (the bridge ships inside the app).
**Path B** is for GitHub Pages hosting, where a separate free Cloudflare Worker bridge
polls the data for you. Personal use only.

---

## What the bridge does (verified 26 Dec 2026)

| Endpoint | Returns | Source |
|---|---|---|
| `GET /api/nepse` | `{ source, count, prices: { NABIL: { ltp, change, turnover } } }` — every listed scrip | **ShareSansar** "Today's Share Price" table; **Merolagani** live market table as automatic fallback |
| `GET /api/news` | `{ count, sources, items: [{ title, source, impact, published }] }` — NEPSE-specific headlines first | Google News "NEPSE Nepal stock market" (last 3 days), Online Khabar (EN + NE), Kathmandu Post, Ratopati English, Khabarhub English, Bizmandu, Setopati |

Notes:
- **NEPSE's own API is not used** — it answers anonymous requests with `401 Unauthorized`.
- `turnover` is in **Rs Arba** (billions), matching the dashboard's units.
- Verified live test: 356 scrips (NABIL 555.00, +0.63%) and 51 headlines from 8 feeds.
- The app polls the bridge every 60 s; the bridge caches prices 15 s and news 2 min.
- `impact` is a keyword tone score (-1…+1) from the headline; the app's News agent blends it with sector matching.

---

## Path A — Publish from Freecode (recommended, nothing to paste)

1. In the workspace, open the **Site** panel → **Publish**. The page and the built-in
   bridge (`src/worker.ts`) go live together on the same address.
2. Open the **published link** in a normal browser (the preview sandbox has no internet,
   so it always shows "Demo mode").
3. Within ~10 seconds the top badge changes to **● LIVE DATA** and the
   "Live Feed Connector" panel shows e.g. `● LIVE — 72 live prices + 51 headlines`.
4. Quick check: open `<your-site>/api/nepse` → JSON with `"source":"ShareSansar"`,
   `"count":356`; open `<your-site>/api/news` → `"count":NN`.
5. Leave the bridge URL box **empty** — blank means "use this site's own `/api`".

---

## Path B — GitHub Pages + standalone bridge

1. Go to https://dash.cloudflare.com → Workers & Pages → Create → Worker.
2. Replace its code with `bridge/worker.js` → Deploy. You get a URL like
   `https://nepse-bridge.you.workers.dev`.
3. Open `https://nepse-bridge.you.workers.dev/api/nepse` and confirm JSON with
   `"source":"ShareSansar"` and a count near 356.
4. Build and host the page: `npm run build`, put `dist/` on GitHub Pages (or any static host).
5. Open the published app → **Live Feed Connector** → paste the bridge URL →
   **Save & test bridge**. The status line should read "Saved ✓ … 356 live prices (ShareSansar)".
   The app starts polling that URL every minute immediately (and after reloads).

---

## Verify it is really live

- Top badge **● LIVE DATA** = prices + news from the bridge. **◐ LIVE NEWS** = headlines live,
  price source failed (demo prices still shown). **Demo mode** = nothing reached the bridge.
- Compare a few LTPs with nepalstock.com. During Sun–Thu 11:00–15:00 NPT prices move each
  minute; outside market hours they are the last session's closing prices (still real).
- Demo ticks ("Simulate live ticks") never overwrite a stock that has a live price.
- Saved trade ideas, the journal hit-rate and target/stop alerts now run on real prices.

## Troubleshooting

- **◐ LIVE NEWS only** → open `<bridge>/api/nepse` and read the `error` field. Usually the
  source page's layout changed or the site blocked the request. The parser maps columns by
  header names (Symbol / LTP / % Change / Turnover), and Merolagani is tried automatically
  if ShareSansar fails.
- **Stuck on Demo mode on the published site** → hard-refresh once; check `/api/news` loads.
- **GitHub Pages shows the site but not the data** → Pages cannot poll by itself; the bridge
  URL must be saved in the Live Feed Connector on that same site.
- The preview inside Freecode has **no internet**, so it always stays in demo mode — that is expected.

## Honest limits

- The app models **72 companies across all 12 sectors** and all 72 now match live symbols.
  The feed returns ~356 scrips (includes debentures, promoter shares, mutual funds), but
  extending the modelled list to all ~280 ordinary shares needs sector + fundamental data
  per company — price-only additions would produce misleading scores.
- Prices, % change and turnover are real once connected. RSI, momentum, P/E, EPS, dividend,
  volatility and company-scenario events remain sector-typical demo values until a
  fundamentals feed is added.
- Market status + holiday calendar affect only when the app says "open"; the bridge always
  serves the latest available data.
- Data comes from public ShareSansar / Merolagani pages and public RSS feeds for **personal
  observation**; respect their terms and don't raise polling frequency aggressively.
