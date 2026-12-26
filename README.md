# NEPSE Sahayak — personal NEPSE observation desk

Personal dashboard that watches the Nepal Stock Exchange, scores 72 listed
companies across all 12 sectors with 9 agents, and shows a trade idea (BUY /
ACCUMULATE / HOLD / WAIT / REDUCE / AVOID) with the reasoning. It never places
orders — you execute in your own broker / MeroShare.

**Research support, not financial advice.** When the evidence is thin, the app
says WAIT — and it shows “—” instead of guessing.

## Exact-data contract

Everything the verdicts run on is either **fetched real data**, a **labelled
estimate**, or **absent (“—”)**. Nothing invented is allowed to score a stock.

| Item | Status | Origin |
|---|---|---|
| LTP, % change, turnover (356 scrips) | **Real** | ShareSansar “Today's Share Price”, Merolagani fallback |
| NEPSE Index + sector sub-indices | **Real** | ShareSansar `datewise-indices` (same close as nepalstock.com) |
| EPS, P/E, book value, PBV, % dividend | **Real** | Merolagani company pages; missing stays “—” (e.g. BBC EPS 0 → null) |
| Headlines | **Real** | Google News (NEPSE, 3 days), Online Khabar, Kathmandu Post, Ratopati, Khabarhub, Bizmandu, Setopati |
| News impact score | **Estimate** | keyword tone (−1…+1) |
| RSI, momentum, volatility | **Estimate** | derived only from real polls this app has observed (starts neutral) |
| Target / stop-loss | **Mechanical rule** | target from score, stop fixed −7% of LTP — not a forecast |
| Agent weights | **Fixed** | `BASE_WEIGHTS` in `src/data.ts`; no longer “self-trained” |

Removed from the app (previously demo fiction): the generated price/NEPSE
history, the hand-written macro scores, the “news shock” bull/base/bear stories,
the hand-written company scenarios, the demo news stories, the “Self-Training”
weight tuning on that fake data, the Training Lab's invented sessions, and the
random demo price ticks. The Training Lab now starts **empty** and only runs on a
real NEPSE CSV you import (columns `date,index,change%,turnover,scenario,driver`).

Without a bridge, the dashboard shows “—” for index, fundamentals and headlines,
and the screener marks its prices as a static snapshot. All agents stay neutral,
so the verdict is HOLD/WAIT — not a fake REDUCE.

## How the live data works

| Endpoint | Returns | Source |
|---|---|---|
| `GET /api/nepse` | `{ source, count, prices: { NABIL: { ltp, change, turnover } } }` | ShareSansar “Today's Share Price”, Merolagani fallback |
| `GET /api/news` | `{ count, sources, items: [{ title, source, impact, published }] }` | verified RSS feeds listed above |
| `GET /api/indices` | `{ nepse: {...}, indices: [...] }` — NEPSE Index, Sensitive, Float, sector sub-indices | ShareSansar `datewise-indices` |
| `GET /api/fundamentals?s=NABIL,GBIME` | `{ fundamentals: { NABIL: { eps, pe, bookValue, pbv, dividendPct } } }` — max 15 symbols | Merolagani company pages |

NEPSE's own API is not used (it answers anonymous requests with 401). Turnover is
in Rs Arba. The app polls the bridge every 60 s; the bridge caches prices 15 s,
indices 60 s, news 2 min, fundamentals 1 h. Personal use only — respect the
source sites' terms.

## Two ways to go online

- **Path A — Freecode Publish:** Site panel → Publish. Page + built-in bridge
  (`src/worker.ts`) go live together; nothing to paste.
- **Path B — GitHub Pages + Cloudflare Worker bridge:**
  1. Push this repo to GitHub. The included workflow
     (`.github/workflows/deploy.yml`) builds and deploys `dist/` to Pages.
  2. Repo **Settings → Pages → Source = GitHub Actions**.
  3. Deploy `bridge/worker.js` once on Cloudflare Workers (free, no card), open
     `https://<bridge>/api/indices` and confirm the NEPSE Index row, then paste
     that URL into the app's **Live Feed Connector → Save & test bridge**.
  4. The top badge should read **● LIVE DATA**. On a fresh browser, paste the
     bridge URL again (it is remembered per browser in localStorage).

Full walkthrough: [`GITHUB_LIVE_GUIDE.md`](GITHUB_LIVE_GUIDE.md).

## Badge meanings

- **● LIVE DATA** — live prices + live headlines (+ official index when available).
- **◐ LIVE NEWS** — headlines live, price source failed (open `<bridge>/api/nepse`).
- **Not connected** — bridge not reachable (normal in the Freecode preview).

Outside Sun–Thu 11:00–15:00 NPT, prices are the last session's closing prices — still real.

## Project layout

- `src/main.tsx` — the whole dashboard: agents, scoring, journal, alerts, connector.
- `src/data.ts` — 72-company universe, `BASE_WEIGHTS`, cost-aware backtest, holidays.
- `src/worker.ts` — built-in bridge + static host used by Freecode Publish.
- `bridge/worker.js` — standalone Cloudflare Worker bridge for GitHub Pages.
- `src/style.css` — styles.
