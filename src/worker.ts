// Built-in personal NEPSE bridge + static host for the dashboard.
// When the app is published from Freecode this Worker serves both: the built
// page at / and live JSON at /api/nepse + /api/news. Personal use only.
//
//   GET /api/nepse -> { source, fetchedAt, count, prices: { NABIL: { ltp, change, turnover } } }
//   GET /api/news  -> { fetchedAt, count, sources, items: [{ title, link, source, kind, impact, published }] }
//   GET /api/indices -> { source, fetchedAt, nepse: {...}, indices: [...] }
//   GET /api/fundamentals?s=NABIL,GBIME,... (max 15 symbols per call)
//
// Prices: ShareSansar "Today's Share Price" table, Merolagani fallback.
// Index + sector sub-indices: ShareSansar "Datewise Indices" (matches
// nepalstock.com exactly). Fundamentals: Merolagani company pages
// (EPS, P/E, Book Value, Dividend %). NEPSE's own API refuses anonymous
// requests (401). turnover is in Rs Arba. Personal use, low polling only.
// bridge/worker.js is the same logic as a standalone file for GitHub Pages hosting.
type Env = { ASSETS: Fetcher }

type PriceQuote = { ltp: number; change: number; turnover: number | null; name?: string; sector?: string }
type PricePayload = { source: string; url?: string; fetchedAt: string; count: number; prices: Record<string, PriceQuote> | null; error?: string }
type NewsItem = { title: string; link: string; source: string; kind: 'news' | 'market'; impact: number; published: string }

const cache = new Map<string, { at: number; data: unknown }>()
async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < ttlMs) return hit.data as T
  const data = await fn()
  cache.set(key, { at: Date.now(), data })
  return data
}
async function fetchText(url: string, ms = 12000): Promise<string> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), ms)
  try {
    const r = await fetch(url, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: {
        'user-agent': 'Mozilla/5.0 (personal NEPSE dashboard)',
        accept: 'text/html,application/xhtml+xml,application/xml,application/rss+xml,*/*',
      },
    })
    if (!r.ok) throw new Error('HTTP ' + r.status)
    return await r.text()
  } finally { clearTimeout(t) }
}

// ---------- prices ----------
const strip = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
const num = (s: string | null | undefined): number | null => {
  const v = parseFloat(String(s == null ? '' : s).replace(/[^0-9.\-]/g, ''))
  return Number.isFinite(v) ? v : null
}

// Generic HTML price-table parser: finds a table with Symbol + LTP headers and
// maps columns by header name, so it survives column changes on the source site.
function parsePriceTable(html: string): Record<string, PriceQuote> | null {
  const tables = html.match(/<table[\s\S]*?<\/table>/gi) || []
  for (const t of tables) {
    const heads = (t.match(/<th[^>]*>[\s\S]*?<\/th>/gi) || []).map(h => strip(h).toLowerCase())
    const sym = heads.indexOf('symbol')
    let ltp = heads.indexOf('ltp'); if (ltp < 0) ltp = heads.indexOf('close')
    if (sym < 0 || ltp < 0) continue
    const chg = heads.findIndex(h => /(%\s*change|change\s*%|diff\s*%)/.test(h))
    const turn = heads.indexOf('turnover')
    const prevIdx = heads.indexOf('prev. close')
    const nameIdx = heads.findIndex(h => /company|name/.test(h))
    const sectorIdx = heads.indexOf('sector')
    const rows = (t.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || []).slice(1)
    const prices: Record<string, PriceQuote> = {}
    for (const r of rows) {
      const c = (r.match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) || []).map(strip)
      const symbol = (c[sym] || '').toUpperCase()
      const price = num(c[ltp])
      if (!/^[A-Z0-9]{2,14}$/.test(symbol) || price === null || price <= 0) continue
      let change = 0
      const rawChg = chg >= 0 ? num(c[chg]) : null
      const prev = prevIdx >= 0 ? num(c[prevIdx]) : null
      if (rawChg !== null) change = rawChg
      else if (prev) change = +(((price - prev) / prev) * 100).toFixed(2)
      const rawTurn = turn >= 0 ? num(c[turn]) : null
      const qname = nameIdx >= 0 ? (c[nameIdx] || '').trim() : ''
      const qsector = sectorIdx >= 0 ? (c[sectorIdx] || '').trim() : ''
      prices[symbol] = { ltp: price, change, turnover: rawTurn !== null ? +(rawTurn / 1e9).toFixed(4) : null, ...(qname ? { name: qname.slice(0, 80) } : {}), ...(qsector ? { sector: qsector.slice(0, 40) } : {}) }
    }
    if (Object.keys(prices).length >= 40) return prices
  }
  return null
}

const PRICE_SOURCES = [
  { name: 'ShareSansar', url: 'https://www.sharesansar.com/today-share-price' },
  { name: 'Merolagani', url: 'https://merolagani.com/LatestMarket.aspx' },
]
async function loadPrices(): Promise<PricePayload> {
  const errors: string[] = []
  for (const s of PRICE_SOURCES) {
    try {
      const html = await fetchText(s.url, 15000)
      const prices = parsePriceTable(html)
      if (prices) return { source: s.name, url: s.url, fetchedAt: new Date().toISOString(), count: Object.keys(prices).length, prices }
      errors.push(s.name + ': no price table found')
    } catch (e) { errors.push(s.name + ': ' + String((e as Error)?.message || e)) }
  }
  return { source: 'none', fetchedAt: new Date().toISOString(), count: 0, prices: null, error: errors.join(' | ') }
}

// ---------- indices (ShareSansar datewise-indices) ----------
type IndexRow = { name: string; current: number; pointChange: number | null; changePct: number | null; turnoverArb: number | null }
function tableRows(html: string): string[][][] {
  return (html.match(/<table[\s\S]*?<\/table>/gi) || []).map(t =>
    (t.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || []).slice(1)
      .map(r => (r.match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) || []).map(strip)))
}
async function loadIndices(): Promise<{ source: string; url: string; fetchedAt: string; nepse: IndexRow; indices: IndexRow[] }> {
  const html = await fetchText('https://www.sharesansar.com/datewise-indices', 15000)
  const all: IndexRow[] = []
  for (const rows of tableRows(html)) for (const c of rows) {
    const name = c[0] || ''
    const current = num(c[1])
    if (!name || current === null) continue
    const turn = num(c[4])
    all.push({ name, current, pointChange: num(c[2]), changePct: num(c[3]), turnoverArb: turn === null ? null : +(turn / 1e9).toFixed(4) })
  }
  const nepse = all.find(x => /^nepse index$/i.test(x.name))
  if (!nepse) throw new Error('NEPSE Index row not found in ShareSansar datewise-indices')
  return { source: 'ShareSansar', url: 'https://www.sharesansar.com/datewise-indices', fetchedAt: new Date().toISOString(), nepse, indices: all }
}

// ---------- fundamentals (Merolagani company pages) ----------
type Fundamental = { eps: number | null; pe: number | null; bookValue: number | null; pbv: number | null; dividendPct: number | null; error?: string }
async function loadFundamental(symbol: string): Promise<Fundamental> {
  const html = await fetchText('https://merolagani.com/CompanyDetail.aspx?symbol=' + encodeURIComponent(symbol), 20000)
  const t = strip(html)
  const grab = (re: RegExp): number | null => { const m = t.match(re); const v = m ? num(m[1]) : null; return v === 0 ? null : v }
  return {
    eps: grab(/EPS\s+(-?[\d,]+(?:\.\d+)?)\s+\(/),
    pe: grab(/P\/E Ratio\s+(-?[\d,]+(?:\.\d+)?)/),
    bookValue: grab(/Book Value\s+(-?[\d,]+(?:\.\d+)?)/),
    pbv: grab(/\bPBV\s+(-?[\d,]+(?:\.\d+)?)/),
    dividendPct: grab(/% Dividend\s+(-?[\d,]+(?:\.\d+)?)/),
  }
}
async function loadFundamentals(symbols: string[]): Promise<{ source: string; fetchedAt: string; count: number; fundamentals: Record<string, Fundamental> }> {
  const out: Record<string, Fundamental> = {}
  const queue = [...symbols]
  async function worker() {
    while (queue.length) {
      const s = queue.shift() as string
      try { out[s] = await loadFundamental(s) }
      catch { out[s] = { eps: null, pe: null, bookValue: null, pbv: null, dividendPct: null, error: 'fetch failed' } }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, () => worker()))
  return { source: 'Merolagani', fetchedAt: new Date().toISOString(), count: Object.keys(out).length, fundamentals: out }
}

// ---------- news ----------
// Only feeds verified to return real RSS/Atom items are listed here.
const NEWS_FEEDS: { url: string; label: string; kind: 'news' | 'market'; max: number }[] = [
  { url: 'https://news.google.com/rss/search?q=NEPSE+Nepal+stock+market+when:3d&hl=en-NP&gl=NP&ceid=NP:en', label: 'NEPSE market news', kind: 'market', max: 12 },
  { url: 'https://english.onlinekhabar.com/feed', label: 'Online Khabar English', kind: 'news', max: 6 },
  { url: 'https://www.onlinekhabar.com/feed', label: 'Online Khabar', kind: 'news', max: 6 },
  { url: 'https://kathmandupost.com/rss', label: 'Kathmandu Post', kind: 'news', max: 6 },
  { url: 'https://english.ratopati.com/feed', label: 'Ratopati English', kind: 'news', max: 5 },
  { url: 'https://english.khabarhub.com/feed', label: 'Khabarhub English', kind: 'news', max: 5 },
  { url: 'https://bizmandu.com/feed', label: 'Bizmandu', kind: 'market', max: 6 },
  { url: 'http://setopati.com/feed', label: 'Setopati', kind: 'news', max: 5 },
]
const POS = /\b(gain|gains|gained|rise|rises|rose|surge|surges|soar|soars|jump|jumps|record|positive|ease|eases|cut|cuts|profit|profits|dividend|approval|approved|boost|boosts|strong|increase|increases|hike|higher|rally|rallies|recover|recovers|recovery|inflow|inflows|green|upbeat|growth|improve|improves|improved|climb|climbs|advance|advances)\b/gi
const NEG = /\b(fall|falls|fell|drop|drops|dropped|decline|declines|declined|loss|losses|risk|risks|warning|warns|crisis|delay|delays|delayed|slow|slows|pressure|pressures|concern|concerns|negative|decrease|decreases|lower|tightening|shock|slip|slips|plunge|plunges|slump|slumps|weak|subdued|sell-off|selloff|outflow|outflows|red|dip|dips)\b/gi
function scoreTitle(title: string): number {
  const p = (title.match(POS) || []).length, n = (title.match(NEG) || []).length
  return Math.max(-1, Math.min(1, (p - n) * 0.25))
}
const decode = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()

function parseFeed(xml: string, max: number): { title: string; link: string; publisher: string; pub: string; ts: number }[] {
  const out: { title: string; link: string; publisher: string; pub: string; ts: number }[] = []
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || []
  for (const b of blocks) {
    if (out.length >= max) break
    const title = decode((b.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '')
    const link = decode((b.match(/<link[^>]*>([\s\S]*?)<\/link>/i) || [])[1] || (b.match(/<link[^>]*href=["']([^"']+)["']/i) || [])[1] || '')
    const pub = ((b.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1] || (b.match(/<updated>([\s\S]*?)<\/updated>/i) || [])[1] || '').trim()
    const publisher = decode((b.match(/<source[^>]*>([\s\S]*?)<\/source>/i) || [])[1] || '')
    if (title) out.push({ title, link, publisher, pub, ts: Date.parse(pub) || 0 })
  }
  return out
}
async function loadNews(): Promise<{ items: NewsItem[]; sources: { label: string; count: number }[] }> {
  const all: (NewsItem & { _ts: number; _rank: number })[] = []
  const sources: { label: string; count: number }[] = []
  await Promise.allSettled(NEWS_FEEDS.map(async (feed) => {
    try {
      const xml = await fetchText(feed.url)
      const parsed = parseFeed(xml, feed.max)
      sources.push({ label: feed.label, count: parsed.length })
      for (const p of parsed) {
        // Google News titles look like "Headline - Publisher": drop the trailing publisher.
        const title = p.publisher && p.title.endsWith(' - ' + p.publisher) ? p.title.slice(0, -(p.publisher.length + 3)).trim() : p.title
        // NEPSE-specific market feed ranks first, other market/business feeds next, general news last.
        const rank = /news\.google\.com/.test(feed.url) ? 2 : feed.kind === 'market' ? 1 : 0
        all.push({ title, link: p.link, source: p.publisher || feed.label, kind: feed.kind, impact: scoreTitle(title), published: p.pub, _ts: p.ts, _rank: rank })
      }
    } catch { sources.push({ label: feed.label, count: 0 }) }
  }))
  all.sort((a, b) => (b._rank - a._rank) || (b._ts - a._ts))
  const seen = new Set<string>(), items: NewsItem[] = []
  for (const it of all) {
    const k = it.title.toLowerCase().slice(0, 70)
    if (seen.has(k)) continue
    seen.add(k)
    items.push({ title: it.title, link: it.link, source: it.source, kind: it.kind, impact: it.impact, published: it.published })
  }
  return { items: items.slice(0, 60), sources }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    const json = (obj: unknown, status = 200) =>
      new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8' } })

    // Upstream unavailable (e.g. sandbox with no internet): return an empty
    // payload with HTTP 200 so the app shows "—" instead of failing loudly.
    if (url.pathname === '/api/nepse') {
      try { return json(await cached('nepse', 15000, loadPrices)) }
      catch (e) { return json({ source: 'unavailable', fetchedAt: new Date().toISOString(), count: 0, prices: null, error: String((e as Error)?.message || e) }) }
    }

    if (url.pathname === '/api/news') {
      try {
        const data = await cached('news', 120000, loadNews)
        return json({ fetchedAt: new Date().toISOString(), count: data.items.length, sources: data.sources, items: data.items })
      } catch (e) { return json({ fetchedAt: new Date().toISOString(), count: 0, sources: [], items: [], error: String((e as Error)?.message || e) }) }
    }

    if (url.pathname === '/api/indices') {
      try { return json(await cached('indices', 60000, loadIndices)) }
      catch (e) { return json({ nepse: null, indices: [], error: String((e as Error)?.message || e) }) }
    }

    if (url.pathname === '/api/fundamentals') {
      const syms = [...new Set((url.searchParams.get('s') || '').split(',').map(s => s.trim().toUpperCase()).filter(s => /^[A-Z0-9]{2,14}$/.test(s)))].slice(0, 15)
      if (!syms.length) return json({ error: 'Pass ?s=SYMBOL[,SYMBOL...] (max 15)' }, 400)
      try { return json(await cached('fund:' + syms.join(','), 3600000, () => loadFundamentals(syms))) }
      catch (e) { return json({ error: String((e as Error)?.message || e) }, 502) }
    }

    // Everything else: the built dashboard.
    return env.ASSETS.fetch(req)
  },
}
