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
| `GET /api/indices` | `{ nepse: { name, current, pointChange, changePct, turnoverArb }, indices: [...] }` — 17 rows incl. Sensitive, Float and sector sub-indices | **ShareSansar** `datewise-indices` |
| `GET /api/fundamentals?s=NABIL,GBIME` | `{ count, fundamentals: { NABIL: { eps, pe, bookValue, pbv, dividendPct } } }` — max 15 symbols per call | **Merolagani** `CompanyDetail.aspx?symbol=` |

Notes:
- **NEPSE's own API is not used** — it answers anonymous requests with `401 Unauthorized`.
- `turnover` is in **Rs Arba** (billions), matching the dashboard's units.
- Verified live: 356 scrips (NABIL 555.00, +0.63%); NEPSE Index **2,573.58, +4.82 (+0.18%)**, turnover Rs 4.3138 Arb; NABIL EPS 33.89 / P/E 16.38 / BV 233.9 / PBV 2.37 / dividend 10.8%.
- Missing fundamentals come back as `null` and show “—” in the app (e.g. BBC EPS 0 → null; UPPER dividend null). Never a guess.
- The app polls the bridge every 60 s; the bridge caches prices 15 s, indices 60 s, news 2 min, fundamentals 1 h.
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

Pushing the source files to GitHub does **not** put the app online by itself.
GitHub Pages serves a built static site, and a static site cannot fetch NEPSE
prices — so this path has two parts: auto-build/deploy the page, and deploy the
tiny bridge separately.

### B1. Get the page online (GitHub Actions)

1. Make sure the repo contains `.github/workflows/deploy.yml` (it is included in
   this project). On every push to `main`/`master` it runs `npm install`,
   `npm run build`, and publishes `dist/` to Pages. The `configure-pages` step
   has `enablement: true`, so it can switch Pages on by itself on the first run.
   Note: GitHub's web upload skips folders starting with a dot, so `.github/`
   has to be created with "Add file → Create new file" and the path typed in.
2. In the repo: **Settings → Pages → Build and deployment → Source = GitHub Actions**.
3. Push any commit (or **Actions → Deploy to GitHub Pages → Run workflow**).
   Wait for the green tick, then open `https://<user>.github.io/<repo>/`.
   The dashboard loads, showing **Demo mode** for now — that is expected.
4. (Manual alternative, no Actions: run `npm run build` locally and upload the
   contents of `dist/` to any static host.)

### B2. Deploy the bridge (once, ~2 minutes, free, no card)

1. Go to https://dash.cloudflare.com → Workers & Pages → Create → Worker.
2. Replace its code with the contents of `bridge/worker.js` → Deploy. You get a
   URL like `https://nepse-bridge.you.workers.dev`.
   **Updating an existing worker:** Edit code → select all → paste the current
   `bridge/worker.js` → Deploy. The older deployed copy lacks `/api/indices` and
   `/api/fundamentals`.
3. Verify three URLs:
   - `/api/nepse` → `"source":"ShareSansar"`, count near 356
   - `/api/indices` → `nepse.current` ≈ the official close (2,573.58 on 23 Dec 2026)
   - `/api/fundamentals?s=NABIL` → EPS 33.89, P/E 16.38

### B3. Connect the two

4. Open your published `https://<user>.github.io/<repo>/` → **Live Feed Connector**
   → paste the bridge URL → **Save & test bridge**. The status line should read
   "Saved ✓ … 356 live prices (ShareSansar)". The badge turns **● LIVE DATA**.
5. The app polls that URL every minute immediately (and after reloads). The URL
   is saved per browser (localStorage), so on a new phone/laptop paste it once again.

---

## Verify it is really live

- Top badge **● LIVE DATA** = prices + news from the bridge. **◐ LIVE NEWS** = headlines live,
  price source failed (prices not updated). **Not connected** = nothing reached the bridge.
- Compare a few LTPs and the NEPSE Index with nepalstock.com. During Sun–Thu 11:00–15:00 NPT
  prices move each minute; outside market hours they are the last session's closing prices.
  The index strip under the header should match the nepalstock.com close (2,573.58 on 23 Dec 2026).
- In the stock detail, P/E, EPS, book value, P/BV and dividend should match the Merolagani
  company page; “—” means the source has no value.
- Prices never tick on their own — the old random demo ticks are removed. Prices change only
  when the bridge returns a real quote.
- Saved trade ideas, the journal hit-rate and target/stop alerts run on real prices.

## Troubleshooting

- **◐ LIVE NEWS only** → open `<bridge>/api/nepse` and read the `error` field. Usually the
  source page's layout changed or the site blocked the request. The parser maps columns by
  header names (Symbol / LTP / % Change / Turnover), and Merolagani is tried automatically
  if ShareSansar fails.
- **Stuck on “Not connected” on the published site** → hard-refresh once; check `/api/news` and `/api/indices` load.
- **Index shows “—” but prices are live** → the deployed worker is the older version; redeploy the
  current `bridge/worker.js` so `/api/indices` exists.
- **GitHub Pages shows the site but not the data** → Pages cannot poll by itself; the bridge
  URL must be saved in the Live Feed Connector on that same site.
- The preview inside Freecode has **no internet**, so it always stays “Not connected” — that is expected.

## Honest limits

- The app models **72 companies across all 12 sectors**, all 72 matching live symbols. The feed
  returns ~356 scrips (incl. debentures, promoter shares, mutual funds); extending to all ~280
  ordinary shares needs sector mapping + fundamentals per company — price-only additions would
  produce misleading scores.
- Real: prices, % change, turnover, NEPSE Index + sector sub-indices, and Merolagani EPS / P/E /
  book value / PBV / % dividend.
- Estimates, clearly labelled: RSI / momentum / volatility (from this app's observed polls only —
  they start neutral and build over sessions), news tone (keyword score).
- Mechanical, not a forecast: target = LTP × (1 + 8–20% by score), stop = LTP × 0.93, suggested
  qty = ¼ capital in lots of 10.
- Trading costs used in the backtest: ≈1.13% round trip + 7.5% short-term CGT.
- Agent weights are fixed (`BASE_WEIGHTS`); the old “self-training” on invented history is removed.
- Market status + holiday calendar affect only when the app says "open"; the bridge always
  serves the latest available data.
- Data comes from public ShareSansar / Merolagani pages and public RSS feeds for **personal
  observation**; respect their terms and don't raise polling frequency aggressively.
