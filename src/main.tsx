import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { brand, stocks, sessionPhases, SCENARIOS, backtest, scenarioAccuracy, replayLessons, SECTOR_TOTAL_COMPANIES, TOTAL_LISTED_COMPANIES, ANALYSED_COMPANY_COUNT, NEPSE_HOLIDAYS, BASE_WEIGHTS, ROUND_TRIP_COST_PCT, type Stock, type HistDay, type AgentWeights } from './data'
// NOTE: the old demo exports (nepseIndex/nepseSeries/sectors/macro/newsShocks/
// companyScenario) are intentionally NOT imported. Index, sector indices and
// fundamentals now come from the live bridge; anything not fetched shows "—".
import './style.css'

document.title = brand + ' | NEPSE AI Trading Desk'
const fmt = (n:number,d=2)=>n.toLocaleString('en-IN',{minimumFractionDigits:d,maximumFractionDigits:d})
const rs = (n:number)=>'Rs ' + fmt(Math.round(n),0)
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v))

export const AGENT_COUNT = 9
export type LiveNewsItem = {title:string;source:string;impact:number;published:string}
export type JournalEntry = {ts:number;symbol:string;call:string;score:number;price:number}
type DeskAlert = {time:string;kind:'up'|'down'|'info';msg:string}
// Which sectors a live headline touches, from Nepali market vocabulary.
const NEWS_SECTOR_RULES: [RegExp,string][] = [
  [/hydro|jalvidhyut|jal vidhyut|power|electricity|ippan/i,'Hydropower'],
  [/microfinance|laghubitta|micro-finance/i,'Microfinance'],
  [/bank|nrb|interest rate|policy rate|monetary|credit|deposit|lending/i,'Commercial Bank'],
  [/insurance|reinsurance|beema/i,'Insurance'],
  [/hotel|tourism|tourist|arrival|occupancy|travel/i,'Hotels & Tourism'],
  [/cement|manufactur|distillery|unilever|bottler|pulp|paper/i,'Manufacturing'],
  [/development bank|bikas bank/i,'Development Bank'],
  [/finance compan|finance ltd|meroshare|capital market|sebon|nepse/i,'Market'],
  [/invest|infrastructure|nifra|hidcl/i,'Investment'],
  [/trading|salt|export|import/i,'Trading'],
]
// Live headline sentiment for one stock: sector-matched headlines weigh most,
// market-wide headlines (NEPSE / NRB) apply to everyone at reduced weight.
function liveNewsScore(s:Stock, liveNews:LiveNewsItem[]):number{
  if(!liveNews.length) return 0
  const market = liveNews.reduce((a,n)=>a+n.impact,0)/liveNews.length
  let sum=0, n=0
  for(const ln of liveNews){
    for(const [re,sec] of NEWS_SECTOR_RULES){
      if(re.test(ln.title)){
        const hit = sec===s.sector || (sec==='Insurance'&&s.sector.includes('Insurance'))
        if(hit){ sum+=ln.impact; n++ }
        break
      }
    }
  }
  if(n) return clamp((sum/n)*0.65 + market*0.35, -1, 1)
  return clamp(market*0.35, -1, 1)
}
// ---- Real-data helpers (no invented inputs) ----
export type LiveIndexRow = { name: string; current: number; pointChange: number | null; changePct: number | null; turnoverArb: number | null }
export type LiveFund = { eps: number | null; pe: number | null; bookValue: number | null; pbv: number | null; dividendPct: number | null }
const SECTOR_INDEX_NAMES: Record<string, string[]> = {
  'Commercial Bank': ['Banking', 'Commercial'],
  'Development Bank': ['Development Bank'],
  'Finance Company': ['Finance'],
  'Hydropower': ['Hydro'],
  'Microfinance': ['Microfinance'],
  'Life Insurance': ['Life Insurance'],
  'Non-Life Insurance': ['Non-Life', 'Insurance'],
  'Manufacturing': ['Manufacturing', 'Production'],
  'Hotels & Tourism': ['Hotels'],
  'Investment': ['Investment'],
  'Trading': ['Trading'],
  'Others': [],
}
function sectorIndexFor(sector: string, indices: LiveIndexRow[] | null): LiveIndexRow | null {
  if (!indices) return null
  const keys = SECTOR_INDEX_NAMES[sector] || [sector]
  for (const k of keys) {
    const hit = indices.find(x => x.name.toLowerCase().includes(k.toLowerCase()))
    if (hit) return hit
  }
  return null
}
// Fundamental score from FETCHED Merolagani values only. Missing => neutral 0.
function fundScore(f: LiveFund | undefined): number {
  if (!f) return 0
  let v = 0
  if (f.pe !== null && f.pe !== undefined && f.pe > 0) v += clamp((20 - f.pe) / 25, -0.6, 0.6)
  else if (f.pe !== null && f.pe !== undefined && f.pe < 0) v -= 0.35 // loss-making quarter
  if (f.eps !== null && f.eps !== undefined) v += clamp(f.eps / 120, -0.25, 0.35)
  if (f.dividendPct !== null && f.dividendPct !== undefined && f.dividendPct > 0) v += 0.12
  if (f.pbv !== null && f.pbv !== undefined && f.pbv > 0) v += clamp((2.2 - f.pbv) / 6, -0.2, 0.2)
  return clamp(v, -1, 1)
}
// Technicals ESTIMATED from real observed moves (today's % change + polls by
// this app). Clearly labelled estimates — not exchange RSI.
function techFromMoves(moves: number[] | undefined): { tech: number; rsiEst: number | null; momEst: number | null } {
  if (!moves || moves.length < 2) return { tech: 0, rsiEst: null, momEst: null }
  const gains = moves.filter(m => m > 0), losses = moves.filter(m => m < 0)
  const avgGain = gains.length ? gains.reduce((a, b) => a + b, 0) / gains.length : 0
  const avgLoss = losses.length ? Math.abs(losses.reduce((a, b) => a + b, 0) / losses.length) : 0
  const rsiEst = avgLoss === 0 ? (avgGain > 0 ? 100 : 50) : 100 - 100 / (1 + avgGain / avgLoss)
  const momEst = moves.reduce((a, b) => a + b, 0) / moves.length
  const tech = clamp(momEst / 2 + (rsiEst - 50) / 80, -1, 1)
  return { tech, rsiEst: Math.round(rsiEst), momEst: +momEst.toFixed(2) }
}
function volFromMoves(moves: number[] | undefined): number | null {
  if (!moves || moves.length < 2) return null
  const mean = moves.reduce((a, b) => a + b, 0) / moves.length
  const variance = moves.reduce((a, b) => a + (b - mean) ** 2, 0) / moves.length
  return +Math.sqrt(variance).toFixed(2)
}

type AgentVotes={tech:number;fund:number;news:number;risk:number;market:number;company:number;liquidity:number;valuation:number;rotation:number; composite:number}
function agentVotes(s:Stock, liveNews:LiveNewsItem[] = [], w:AgentWeights = BASE_WEIGHTS, medianTurnover = 8,
  ctx?: { fund?: LiveFund; moves?: number[]; sectorIdx: LiveIndexRow | null; nepseChange: number | null }):AgentVotes{
  const tech = ctx ? techFromMoves(ctx.moves).tech : 0
  const fund = ctx ? fundScore(ctx.fund) : 0
  // News agent: live headlines only (sector-matched). No live feed => neutral.
  const newsScore = clamp(liveNewsScore(s, liveNews) * 0.9, -1, 1)
  const vol = ctx ? volFromMoves(ctx.moves) : null
  const risk = vol === null ? 0 : clamp(1 - vol / 1.5, -1, 1) // calm observed moves = less risk
  const secChange = ctx?.sectorIdx?.changePct ?? null
  const market = clamp(((secChange ?? 0) / 2) + s.change / 4 + ((ctx?.nepseChange ?? 0) / 3), -1, 1)
  // Company agent: the old hand-written "Company Scenario" notes were demo
  // fiction and are removed. This agent now reflects dividend/earnings facts
  // from the fetched fundamentals (positive dividend or EPS = support).
  const f = ctx?.fund
  let company = 0
  if (f) {
    if (f.eps !== null && f.eps !== undefined) company += f.eps > 10 ? 0.35 : f.eps > 0 ? 0.15 : -0.3
    if (f.dividendPct !== null && f.dividendPct !== undefined && f.dividendPct > 0) company += 0.2
  }
  company = clamp(company, -1, 1)
  // Liquidity is judged RELATIVE to the market's median turnover (real Rs Arba
  // units). No turnover observed (bridge not connected) => neutral 0, so a
  // missing quote never turns into a fake REDUCE/AVOID verdict.
  const liquidity = s.turnover > 0 && medianTurnover > 0 ? clamp(s.turnover/medianTurnover - 1, -1, 1) : 0
  // Valuation from fetched P/E + dividend only; missing P/E => neutral.
  let valuation = 0
  if (f?.pe !== null && f?.pe !== undefined && f.pe > 0) valuation += clamp((18 - f.pe) / 22, -0.8, 0.8)
  else if (f?.pe !== null && f?.pe !== undefined && f.pe < 0) valuation -= 0.4
  if (f?.dividendPct !== null && f?.dividendPct !== undefined && f.dividendPct > 15) valuation += 0.25
  valuation = clamp(valuation, -1, 1)
  const rotation = secChange === null ? 0 : clamp((s.change - secChange) / 2.5, -1, 1)
  const composite = tech*w.tech + fund*w.fund + newsScore*w.news + risk*w.risk + market*w.market + company*w.company + liquidity*w.liquidity + valuation*w.valuation + rotation*w.rotation
  return {tech,fund,news:newsScore,risk,market,company,liquidity,valuation,rotation,composite}
}
function verdict(v:number){ return v>=0.32?{label:'BUY',cls:'buy'}:v>=0.08?{label:'ACCUMULATE',cls:'buy'}:v<=-0.25?{label:'AVOID',cls:'sell'}:v<=-0.08?{label:'REDUCE',cls:'sell'}:{label:'HOLD / WAIT',cls:'hold'} }

type Holding={symbol:string;qty:number;avg:number}
function load<T>(k:string,def:T):T{ try{const v=localStorage.getItem(k); return v?JSON.parse(v):def}catch{return def} }

function Chart({data,label,color='#ff5a5a'}:{data:number[];label:string;color?:string}){
  const [hover,setHover]=useState<number|null>(null)
  const w=720,h=210,pad=10
  const min=Math.min(...data),max=Math.max(...data),span=(max-min)||1
  const pts=data.map((v,i)=>[pad+i*(w-2*pad)/(data.length-1), h-pad-((v-min)/span)*(h-2*pad)] as const)
  const path=pts.map((p,i)=>(i?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1)).join(' ')
  const area=path+` L${w-pad} ${h} L${pad} ${h} Z`
  const active=hover??data.length-1
  if(data.length<2) return <div className="chartWrap">
    <div style={{height:150,display:'grid',placeItems:'center',background:'#fdf6ec',border:'1px dashed var(--rule)',borderRadius:12,color:'#8a7f70',fontSize:13,textAlign:'center',padding:12}}>
      {label}<br/><b style={{color:'var(--ink)'}}>{data.length? 'Rs '+fmt(data[0]):'—'}</b> · waiting for a second real poll to draw a line
    </div>
  </div>
  return <div className="chartWrap">
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label} onMouseLeave={()=>setHover(null)}
      onMouseMove={e=>{const r=(e.currentTarget as SVGSVGElement).getBoundingClientRect(); const i=Math.round((e.clientX-r.left)/r.width*(data.length-1)); setHover(clamp(i,0,data.length-1))}}>
      <defs><linearGradient id={"fill-"+label.replace(/\W+/g,'')} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity=".35"/><stop offset="100%" stopColor={color} stopOpacity="0"/></linearGradient></defs>
      {[0.25,0.5,0.75].map(f=><line key={f} x1={pad} x2={w-pad} y1={h*f} y2={h*f} className="grid"/>)}
      <path d={area} fill={`url(#fill-${label.replace(/\W+/g,'')})`}/><path d={path} fill="none" stroke={color} strokeWidth="2.4" strokeLinejoin="round"/>
      <circle cx={pts[active][0]} cy={pts[active][1]} r="5" fill="#fff" stroke={color} strokeWidth="2.5"/>
    </svg>
    <div className="chartTip">{label} · <b>{fmt(data[active])}</b><span> · Poll {active+1} of {data.length} · {hover===null?'latest observed':fmt(((data[active]/data[0])-1)*100)+'% vs first observed'}</span></div>
  </div>
}

function Bar({label,value}:{label:string;value:number}){
  const pct=Math.round(((value+1)/2)*100)
  return <div className="agentBar"><span>{label}</span><div className="track"><div className={"fill "+(value>=0?'pos':'neg')} style={{width:pct+'%'}}/></div><b className={value>=0?'up':'down'}>{value>=0?'+':''}{value.toFixed(2)}</b></div>
}

function marketStatus(date: Date){
  // NEPSE trades Sunday–Thursday, 11:00–15:00 Asia/Kathmandu. Fri/Sat + listed holidays = closed.
  const parts = new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Kathmandu',weekday:'short',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(date)
  const get=(t:string)=>parts.find(p=>p.type===t)?.value||''
  const day=get('weekday'); const hour=+get('hour')%24; const mins=hour*60+(+get('minute'))
  const ymd = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kathmandu',year:'numeric',month:'2-digit',day:'2-digit'}).format(date).replace(/\//g,'-')
  const holiday = NEPSE_HOLIDAYS[ymd]
  const tradingDay=['Sun','Mon','Tue','Wed','Thu'].includes(day) && !holiday
  const open = tradingDay && mins>=11*60 && mins<15*60
  let next='Next session: Sunday 11:00 AM NPT'
  if(open) next='Closes today at 3:00 PM NPT'
  else if(tradingDay && mins<11*60) next='Opens today at 11:00 AM NPT'
  else if(tradingDay) next='Next session: '+(day==='Thu'?'Sunday':'tomorrow')+' 11:00 AM NPT'
  else if(holiday) next='Public holiday — next session after the holiday, 11:00 AM NPT'
  else if(day==='Fri') next='Next session: Sunday 11:00 AM NPT (Sat holiday)'
  return {open, day, holiday, label: open?'Market Open':(holiday?`Market Closed — Holiday: ${holiday}`:(tradingDay?'Market Closed':'Market Closed — Holiday / Weekend')), next}
}

function App(){
  const [tick,setTick]=useState(0)
  const [prices,setPrices]=useState<Record<string,number>>(()=>Object.fromEntries(stocks.map(s=>[s.symbol,s.ltp])))
  const [selected,setSelected]=useState('NABIL')
  const [query,setQuery]=useState('')
  const [sector,setSector]=useState('All sectors')
  const [sortBy,setSortBy]=useState<'score'|'change'|'turnover'>('score')
  const [capital,setCapital]=useState(200000)
  const [holdings,setHoldings]=useState<Holding[]>(()=>load('nepse-holdings',[]))
  const [tradeMsg,setTradeMsg]=useState('')
  const [pickedTrade,setPickedTrade]=useState<{symbol:string;score:number;agents:number;confidence:number;ltp:number;target:number;stop:number;qty:number;riskRs:number;rewardRs:number;window:string;reason:string;at:string}|null>(null)
  const [picking,setPicking]=useState(false)
  const [newsFilter,setNewsFilter]=useState<string|null>(null)
  const [refreshLog,setRefreshLog]=useState<{time:string;msg:string}[]>([])
  // History starts EMPTY: the old generated demo history was invented sessions
  // and has been removed. The Training Lab only runs on a real CSV you import.
  const [histData,setHistData]=useState<HistDay[]>([])
  const [histImported,setHistImported]=useState(false)
  const [scenario,setScenario]=useState('All scenarios')
  const [feedUrl,setFeedUrl]=useState(()=>load('nepse-bridge-url',''))
  const [feedStatus,setFeedStatus]=useState('Not connected')
  useEffect(()=>{localStorage.setItem('nepse-bridge-url',JSON.stringify(feedUrl))},[feedUrl])
  // bridgeBase = the URL that is actually being polled (blank = same-site /api on the published Worker).
  const [bridgeBase,setBridgeBase]=useState(()=>String(load('nepse-bridge-url','')||'').trim().replace(/\/$/,''))
  const [bridge,setBridge]=useState<{ok:boolean;msg:string;newsCount:number;prices:number;source:string}>({ok:false,msg:'Checking live bridge…',newsCount:0,prices:0,source:''})
  const [liveNews,setLiveNews]=useState<{title:string;source:string;impact:number;published:string}[]>([])
  const [liveMeta,setLiveMeta]=useState<Record<string,{change?:number;turnover?:number}>>({})
  const liveMetaRef=useRef<Record<string,{change?:number;turnover?:number}>>({})
  const liveFundRef=useRef<Record<string,LiveFund>>({})
  const [liveBreadth,setLiveBreadth]=useState({total:0,adv:0,totalCount:0})
  // Real index + fundamentals from the bridge (undefined until fetched).
  const [liveNepse,setLiveNepse]=useState<LiveIndexRow|null>(null)
  const [liveIndices,setLiveIndices]=useState<LiveIndexRow[]|null>(null)
  const [liveFund,setLiveFund]=useState<Record<string,LiveFund>>({})
  // Observed real price moves per symbol (% change seen on each poll) — the
  // ONLY source for the technicals. Stored on this device.
  const [moves,setMoves]=useState<Record<string,number[]>>(()=>load('nepse-moves',{}))
  useEffect(()=>{localStorage.setItem('nepse-moves',JSON.stringify(moves))},[moves])
  // Real observed LTP series per symbol (from bridge polls only) for the chart.
  const [priceHistory,setPriceHistory]=useState<Record<string,number[]>>(()=>load('nepse-pricehist',{}))
  useEffect(()=>{localStorage.setItem('nepse-pricehist',JSON.stringify(priceHistory))},[priceHistory])
  const [planDone,setPlanDone]=useState<Record<string,boolean>>(()=>load('nepse-plan-done',{}))
  useEffect(()=>{localStorage.setItem('nepse-plan-done',JSON.stringify(planDone))},[planDone])
  const fileRef=useRef<HTMLInputElement>(null)
  const prevScores=useRef<Map<string,number>>(new Map())
  const [now,setNow]=useState(new Date())
  // Agent weights are FIXED (BASE_WEIGHTS). They used to be "self-trained" on
  // invented demo history + fictional news shocks — removed. They only move
  // again if you import a real NEPSE CSV in the Training Lab (see below).
  const weights: AgentWeights = BASE_WEIGHTS
  // Prediction journal: every call the desk makes, judged against later prices.
  const [journal,setJournal]=useState<JournalEntry[]>(()=>load('nepse-journal',[]))
  const [journalMsg,setJournalMsg]=useState('')
  // Alerts: watchlist target/stop hits + verdict flips.
  const [alerts,setAlerts]=useState<DeskAlert[]>([])
  const [pollBump,setPollBump]=useState(0)
  const prevVerdicts=useRef<Record<string,string>>({})
  const alertKeys=useRef<Set<string>>(new Set())

  useEffect(()=>{localStorage.setItem('nepse-holdings',JSON.stringify(holdings))},[holdings])
  useEffect(()=>{localStorage.setItem('nepse-journal',JSON.stringify(journal))},[journal])

  // Personal live bridge: poll /api/news + /api/nepse. On the published Worker
  // this is the same site; on GitHub hosting it's the bridge URL you saved.
  // In the preview sandbox there's no internet, so this fails gracefully to demo.
  useEffect(()=>{
    let alive=true
    const poll=async()=>{
      const base=bridgeBase||''
      try{
        const [n,p,ix]=await Promise.all([
          fetch(base+'/api/news').then(r=>r.json()).catch(()=>null),
          fetch(base+'/api/nepse').then(r=>r.json()).catch(()=>null),
          fetch(base+'/api/indices').then(r=>r.json()).catch(()=>null)])
        // Official index + sector sub-indices (exact match to nepalstock.com).
        if(ix && ix.nepse && typeof ix.nepse.current==='number'){ setLiveNepse(ix.nepse); if(Array.isArray(ix.indices)) setLiveIndices(ix.indices) }
        if(!alive) return
        const items=((n && n.items) || []) as LiveNewsItem[]
        if(items.length) setLiveNews(items)
        // Live prices: { prices: { NABIL: { ltp, change, turnover } } } — only symbols we know are applied.
        const pr = p && p.prices
        let pc=0
        if(pr && typeof pr==='object'){
          const meta:Record<string,{change?:number;turnover?:number}>={}
          const next:Record<string,number>={}
          let totalTurnover=0, advancers=0, totalCount=0
          for(const v of Object.values(pr as Record<string,{ltp?:number;change?:number;turnover?:number|null}>)){
            if(v && typeof v.ltp==='number' && v.ltp>0){
              totalCount++
              if(typeof v.turnover==='number' && v.turnover>0) totalTurnover+=v.turnover
              if(typeof v.change==='number' && v.change>0) advancers++
            }
          }
          if(totalCount>0) setLiveBreadth({total:totalTurnover,adv:advancers,totalCount})
          for(const s of stocks){ const v=pr[s.symbol]; if(v && typeof v.ltp==='number' && v.ltp>0){ next[s.symbol]=v.ltp; meta[s.symbol]={change:typeof v.change==='number'?v.change:undefined, turnover:typeof v.turnover==='number'&&v.turnover>0?v.turnover:undefined}; pc++ } }
          if(pc){ liveMetaRef.current=meta; setLiveMeta(meta); setPrices(prev=>({...prev,...next}))
            // Record today's real % change as an observed move for technicals.
            setPriceHistory(prev=>{ const nh={...prev}; let changed=false
              for(const [sym,ltp] of Object.entries(next)){ const arr=nh[sym]||[]; if(arr[arr.length-1]!==ltp){ nh[sym]=[...arr,ltp].slice(-120); changed=true } }
              return changed? nh : prev })
            setMoves(prev=>{ const nm={...prev}; let changed=false
              for(const [sym,m] of Object.entries(meta)){ if(typeof m.change==='number'){ const arr=nm[sym]||[]; if(arr[arr.length-1]!==m.change){ nm[sym]=[...arr,m.change].slice(-30); changed=true } } }
              return changed? nm : prev })
            // Fundamentals: fetch in batches of 15 for symbols we don't have yet
            // (bridge caches 1h, so this is cheap after the first load).
            const missing = stocks.map(s=>s.symbol).filter(sym=>!(sym in liveFundRef.current)).slice(0,15)
            if(missing.length){
              fetch(base+'/api/fundamentals?s='+missing.join(',')).then(r=>r.json()).then(fj=>{
                if(alive && fj && fj.fundamentals){ liveFundRef.current={...liveFundRef.current,...fj.fundamentals}; setLiveFund({...liveFundRef.current}) }
              }).catch(()=>{})
            }
          }
        }
        if(items.length || pc){
          const src = pc && p && p.source ? ` (${p.source})` : ''
          setBridge({ok:true,newsCount:items.length,prices:pc,source:pc&&p?(p.source||''):'',
            msg:`Live bridge connected — ${items.length} headlines${pc?` + ${pc} live prices${src}`:' · no live price source responding, prices not updated'}`})
        } else {
          setBridge({ok:false,newsCount:0,prices:0,source:'',msg:'Bridge reachable but returned no headlines or prices'})
        }
      }catch{ if(alive) setBridge(b=>(b.ok||b.prices>0)?b:{ok:false,newsCount:0,prices:0,source:'',msg:'No live bridge connected — values show “—”'}) }
    }
    poll(); const t=setInterval(poll,60000); return ()=>{alive=false;clearInterval(t)}
  },[bridgeBase,pollBump])
  const status = marketStatus(now)
  // Prices NEVER move on their own. The old simulated tick (random +/-0.35%)
  // was invented intraday movement and has been removed. Prices change only
  // when the live bridge returns a real quote.
  useEffect(()=>{const t=setInterval(()=>{setNow(new Date())},1000); return ()=>clearInterval(t)},[])

  // Live prices carry their own change % and turnover (Rs Arba) when the bridge has them.
  // Fundamentals are merged ONLY from the bridge; missing stays undefined ("—").
  const liveStocks:Stock[] = useMemo(()=>stocks.map(s=>{const m=liveMeta[s.symbol]; const f=liveFund[s.symbol]
    return {...s, ltp:prices[s.symbol]??s.ltp, change:m?.change??s.change, turnover:m?.turnover??s.turnover,
      pe: f?.pe ?? undefined, eps: f?.eps ?? undefined, dividend: f?.dividendPct ?? undefined,
      bookValue: f?.bookValue ?? undefined, pbv: f?.pbv ?? undefined}}),[prices,liveMeta,liveFund])
  // Backtest only on REAL imported history (empty until you import a CSV).
  const btNow = useMemo(()=>backtest(histData),[histData])
  // Live headlines + fixed BASE_WEIGHTS drive every stock's committee score.
  // Liquidity is relative to the median turnover of whatever universe is loaded.
  const scored = useMemo(()=>{
    const turns=liveStocks.map(s=>s.turnover).sort((a,b)=>a-b)
    const med=turns.length? turns[Math.floor(turns.length/2)] : 8
    return liveStocks.map(s=>({s,v:agentVotes(s,liveNews,weights,med,{ fund: liveFund[s.symbol], moves: moves[s.symbol], sectorIdx: sectorIndexFor(s.sector, liveIndices), nepseChange: liveNepse?.changePct ?? null })})).map(x=>({...x,score:x.v.composite}))
  },[liveStocks,liveNews,weights,liveFund,moves,liveIndices,liveNepse])
  const current = scored.find(x=>x.s.symbol===selected) || scored[0]
  const sectorList=['All sectors',...new Set(stocks.map(s=>s.sector))]
  const filtered = scored.filter(x=>(sector==='All sectors'||x.s.sector===sector)&&(!newsFilter||x.s.sector.toLowerCase().includes(newsFilter.toLowerCase()))&&(x.s.symbol+x.s.name).toLowerCase().includes(query.toLowerCase()))
    .sort((a,b)=> sortBy==='score'? b.score-a.score : sortBy==='change'? b.s.change-a.s.change : b.s.turnover-a.s.turnover)
  // Strict Top Picks gate (real-money discipline): >=3 agents agree bullish,
  // composite > 0.3, and confidence >= 68%. Otherwise the desk says WAIT.
  const agentCount=(v:AgentVotes)=>[v.tech,v.fund,v.news,v.risk,v.market,v.company,v.liquidity,v.valuation,v.rotation].filter(x=>x>0.15).length
  const topPicks=[...scored]
    .filter(x=>verdict(x.v.composite).label.startsWith('BUY')||verdict(x.v.composite).label==='ACCUMULATE')
    .filter(x=>agentCount(x.v)>=5 && x.v.composite>0.3 && Math.round(55+Math.abs(x.v.composite)*55)>=68)
    .sort((a,b)=>b.score-a.score).slice(0,3)
  // Headline tone: ONLY from live headlines; null when the bridge has none.
  const mktSentiment: number | null = liveNews.length ? liveNews.reduce((a,n)=>a+n.impact,0)/liveNews.length : null
  const nepsePct = liveNepse?.changePct ?? null
  // "Climate" now has no invented score: it's just the real index move.
  const climatePill = nepsePct === null ? {cls:'hold', text:'Climate — (no live index)'}
    : nepsePct > 0.25 ? {cls:'buy', text:`Index +${fmt(nepsePct)}% — selective ideas OK`}
    : nepsePct < -0.25 ? {cls:'sell', text:`Index ${fmt(nepsePct)}% — light sizing / watch only`}
    : {cls:'hold', text:`Index ${nepsePct>=0?'+':''}${fmt(nepsePct)}% — flat, watch only`}
  const conf = Math.round(55 + Math.abs(current.v.composite)*55)
  const suggestedQty = Math.max(0,Math.floor((capital*0.25)/current.s.ltp/10)*10)
  const target = current.s.ltp*(1+ (current.v.composite>0? 0.08+current.v.composite*0.12 : 0.03))
  const stop = current.s.ltp*(1-0.07)

  const portfolio = holdings.reduce((acc,h)=>{const p=prices[h.symbol]??0; acc.cost+=h.qty*h.avg; acc.value+=h.qty*p; return acc},{cost:0,value:0})
  const pnl = portfolio.value-portfolio.cost

  // ---- Prediction journal: record calls, judge them against current prices ----
  function recordCalls(list:{symbol:string;call:string;score:number;price:number}[]){
    const ts=Date.now(); const today=new Date(ts).toISOString().slice(0,10)
    const fresh=list.filter(n=>!journal.some(e=>e.symbol===n.symbol && e.call===n.call && new Date(e.ts).toISOString().slice(0,10)===today))
    if(!fresh.length) return 0
    setJournal(prev=>[...fresh.map(n=>({...n,ts})), ...prev].slice(0,300))
    return fresh.length
  }
  function recordToday(){
    const list=topPicks.map(x=>({symbol:x.s.symbol,call:verdict(x.v.composite).label,score:+x.v.composite.toFixed(3),price:x.s.ltp}))
    if(!list.some(x=>x.symbol===current.s.symbol)) list.push({symbol:current.s.symbol,call:verdict(current.v.composite).label,score:+current.v.composite.toFixed(3),price:current.s.ltp})
    const n=recordCalls(list)
    setJournalMsg(n? `Recorded ${n} call${n>1?'s':''} — the journal now tracks how they play out.` : 'Today’s calls for these stocks are already recorded (same verdict). A changed verdict gets recorded again.')
  }
  const journalStats = useMemo(()=>{
    const rows=journal.map(e=>{ const nowP=prices[e.symbol]??e.price; const r=(nowP-e.price)/e.price*100
      const bull=e.call==='BUY'||e.call==='ACCUMULATE'; const bear=e.call==='REDUCE'||e.call==='AVOID'; const decided=bull||bear
      const judged=decided && Math.abs(r)>0.05 // too small a move yet = still open
      const hit=judged? (bull? r>0 : r<0) : null
      return {...e, nowP, r, hit, decided} })
    const judgedRows=rows.filter(e=>e.hit!==null); const hits=judgedRows.filter(e=>e.hit).length
    return { rows, decided:judgedRows.length, hits, hitRate: judgedRows.length? hits/judgedRows.length*100 : 0, avgMove: judgedRows.length? judgedRows.reduce((a,e)=>a+e.r,0)/judgedRows.length : 0 }
  },[journal,prices])

  // ---- Alerts: watchlist target/stop hits + verdict flips on watched names ----
  useEffect(()=>{
    const out:{key:string;kind:'up'|'down'|'info';msg:string}[]=[]
    for(const h of holdings){ const p=prices[h.symbol]??h.avg; const r=(p-h.avg)/h.avg*100
      if(r>=8) out.push({key:`tgt-${h.symbol}`,kind:'up',msg:`${h.symbol} reached the target zone: +${r.toFixed(1)}% above your idea price Rs ${fmt(h.avg)} → now Rs ${fmt(p)}. Review — trail the stop, don't let a winner turn into a loss.`})
      else if(r<=-7) out.push({key:`stop-${h.symbol}`,kind:'down',msg:`${h.symbol} hit the stop zone: ${r.toFixed(1)}% below your idea price Rs ${fmt(h.avg)} → now Rs ${fmt(p)}. Discipline: honour the stop-loss.`})
    }
    const watched=new Set<string>([...holdings.map(h=>h.symbol), selected, ...(pickedTrade?[pickedTrade.symbol]:[])])
    for(const x of topPicks) watched.add(x.s.symbol)
    for(const {s,v} of scored){ if(!watched.has(s.symbol)) continue
      const label=verdict(v.composite).label; const prev=prevVerdicts.current[s.symbol]
      if(prev && prev!==label){ const bullN=label==='BUY'||label==='ACCUMULATE'; const bearN=label==='AVOID'||label==='REDUCE'
        out.push({key:`flip-${s.symbol}-${prev}-${label}`,kind: bullN?'up':bearN?'down':'info',msg:`${s.symbol} verdict flipped ${prev} → ${label} (score ${v.composite.toFixed(2)}${s.symbol===selected?' · the stock you are viewing':''}).`}) }
      prevVerdicts.current[s.symbol]=label
    }
    const fresh=out.filter(a=>!alertKeys.current.has(a.key))
    if(fresh.length){ fresh.forEach(a=>alertKeys.current.add(a.key))
      const tstr=new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})
      setAlerts(prev=>[...fresh.map(a=>({time:tstr,kind:a.kind,msg:a.msg})),...prev].slice(0,8)) }
  },[scored,holdings,prices,selected,pickedTrade?.symbol])

  function trade(side:'BUY'|'SELL'){
    const s=current.s; const qty = side==='BUY'? suggestedQty||10 : Math.min(10, holdings.find(h=>h.symbol===s.symbol)?.qty||0)
    if(side==='SELL' && !qty){setTradeMsg('No '+s.symbol+' shares in your paper portfolio to sell.'); return}
    setHoldings(prev=>{
      const ex=prev.find(h=>h.symbol===s.symbol)
      if(side==='BUY'){ if(ex) return prev.map(h=>h.symbol===s.symbol?{...h,qty:h.qty+qty,avg:(h.avg*h.qty+s.ltp*qty)/(h.qty+qty)}:h); return [...prev,{symbol:s.symbol,qty,avg:s.ltp}] }
      if(!ex) return prev
      const left=ex.qty-qty; return left>0? prev.map(h=>h.symbol===s.symbol?{...h,qty:left}:h) : prev.filter(h=>h.symbol!==s.symbol)
    })
    if(side==='BUY') recordCalls([{symbol:s.symbol,call:'BUY',score:+current.v.composite.toFixed(3),price:s.ltp}])
    setTradeMsg(side==='BUY'?`Trade idea saved: ${qty} × ${s.symbol} at Rs ${fmt(s.ltp)} (target Rs ${fmt(target)}, stop Rs ${fmt(stop)}). Logged in the prediction journal so you can see how it plays out. Observation only — execute in your own broker/MeroShare app if you choose.`:`Removed ${qty} × ${s.symbol} from today's plan.`)
  }
  // Price chart uses ONLY real observed prices (bridge polls of this symbol).
  // Demo ticks are excluded when live data exists. No invented history.
  const observedPrices = useMemo(()=> (priceHistory[current.s.symbol]||[]),[priceHistory,current.s.symbol])
  const chartData = observedPrices.length>=2 ? observedPrices : [current.s.ltp]

  // Timing engine: current session phase + countdown to next open/close
  const phaseNow = useMemo(()=>{
    const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Kathmandu',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(now)
    const mins=(+parts.find(p=>p.type==='hour')!.value%24)*60+(+parts.find(p=>p.type==='minute')!.value)
    let label='Off-hours — plan tomorrow\'s trades using news + last close'; let name=''
    if(status.open){ if(mins<690){label='Opening 30 min — observe, don\'t chase';name=sessionPhases[0].name}
      else if(mins<780){label='Morning trend window — best entry zone';name=sessionPhases[1].name}
      else if(mins<840){label='Midday lull — manage, don\'t add';name=sessionPhases[2].name}
      else {label='Closing hour — exits & closing positioning';name=sessionPhases[3].name} }
    const target = status.open? 15*60 : 11*60
    const diff = status.open? target-mins : (mins<11*60? 11*60-mins : (24*60-mins)+11*60)
    const countdown = status.open? `Closes in ${Math.floor(diff/60)}h ${diff%60}m` : `Next open in ~${Math.floor(diff/60)}h ${diff%60}m (trading days)`
    return {label,name,countdown}
  },[now,status.open])

  // One-tap refresh: re-runs the agents on the CURRENT real data and logs any
  // score change. It never invents a price move — live bridge symbols are
  // never touched; the poller is the only thing that updates prices.
  function doRefresh(){
    setTick(t=>t+1); setNow(new Date())
    const entries: {time:string;msg:string}[]=[]
    const tstr=new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',second:'2-digit'})
    for(const {s,v} of scored){ const p=prevScores.current.get(s.symbol); const vd=verdict(v.composite)
      if(p===undefined) entries.push({time:tstr,msg:`Baseline set — ${s.symbol}: ${vd.label} (${v.composite.toFixed(2)})`})
      else if(Math.abs(v.composite-p)>0.015) entries.push({time:tstr,msg:`${s.symbol} ${v.composite>p?'▲':'▼'} score ${p.toFixed(2)} → ${v.composite.toFixed(2)} (${vd.label}) — driven by ${v.news>=v.tech?'news agent':v.tech>=v.fund?'technical agent':'fundamentals'}`}) }
    if(prevScores.current.size) entries.unshift({time:tstr,msg:`Refresh complete — no prices invented (live prices come only from the bridge). NEPSE index ${liveNepse? fmt(liveNepse.current)+' ('+(nepsePct!==null&&nepsePct>=0?'+':'')+(nepsePct!==null?fmt(nepsePct):'—')+'%)' : '— not connected'}, timing: ${phaseNow.label}.`})
    scored.forEach(x=>prevScores.current.set(x.s.symbol,x.v.composite))
    setRefreshLog(prev=>[...entries,...prev].slice(0,30))
    // Pull the bridge again immediately when connected (real prices only).
    setPollBump(b=>b+1)
  }
  useEffect(()=>{ if(!prevScores.current.size) scored.forEach(x=>prevScores.current.set(x.s.symbol,x.v.composite)) },[scored])

  return <main>
    <header className="topbar">
      <div className="brand"><span className="flag" aria-hidden="true"><i/></span><div><strong>{brand}</strong><small>NEPSE AI Trading Desk · Nepal Stock Exchange</small></div></div>
      <div className="topRight">
        <span className={bridge.ok?'live':'closedBadge'}><i/>{bridge.prices>0?'● LIVE DATA':bridge.ok?'◐ LIVE NEWS':'Not connected'}</span>
        <span className={status.open?'live':'closedBadge'}><i/>{status.open?'Market Open':'Market Closed'}</span>
        <span>{status.label} · {status.next}</span>
        <span>{now.toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',second:'2-digit'})} NPT</span>
        <a href="https://www.nepalstock.com" target="_blank" rel="noreferrer">nepalstock.com ↗</a>
      </div>
    </header>

    <section className="panel dailyPlan">
      <div className="panelHead wrap"><h2>Today's observation plan</h2><span className={"pill "+climatePill.cls}>{climatePill.text}</span></div>
      <p className="hint" style={{marginBottom:10}}>{status.open? `Session live — ${phaseNow.label}. ${phaseNow.countdown}.` : `Market closed — ${status.next}. Use today to read the latest headlines and pre-position ideas for the open.`} Top watch: <b>{topPicks.map(p=>p.s.symbol).join(', ')||'none — WAIT'}</b>. {liveNews.length? <>Latest live headline: {[...liveNews].sort((a,b)=>Math.abs(b.impact)-Math.abs(a.impact))[0].title}.</> : 'Connect the bridge to see live headlines.'}</p>
      <div className="planList">
        {[
          {k:'news', t:'Read News Watch headlines', d:'Note which sectors the latest news favours.'},
          {k:'macro', t:'Check the official NEPSE index + turnover', d: liveNepse? `Official index ${fmt(liveNepse.current)} (${nepsePct!==null&&nepsePct>=0?'+':''}${nepsePct!==null?fmt(nepsePct):'—'}%)${bridge.prices>0? `, turnover Rs ${liveBreadth.total.toFixed(2)} Arb, advancers ${liveBreadth.adv}/${liveBreadth.totalCount}`:''}.` : 'No live index yet — connect the bridge or check nepalstock.com.'},
          {k:'picks', t:'Review top picks & agent votes', d:'Open each pick, read the 9 agents (incl. Company, Liquidity, Valuation, Rotation), check target/stop-loss.'},
          {k:'timing', t: status.open? 'Trade only in the right window (avoid first 30 min chase)' : 'Plan Sunday open: observe first 30 min, enter in morning trend window', d:'Timing engine below shows the current phase live.'},
          {k:'watch', t:'Save ideas to watchlist, observe — never auto-trade here', d:'This desk only observes and suggests. You decide and execute elsewhere.'},
        ].map((p,i)=><label key={p.k} className={"planItem "+(planDone[p.k]?'done':'')}>
          <input type="checkbox" checked={!!planDone[p.k]} onChange={e=>setPlanDone(prev=>({...prev,[p.k]:e.target.checked}))}/>
          <span><b>{i+1}. {p.t}</b><small>{p.d}</small></span></label>)}
      </div>
      <p className="hint" style={{marginTop:8}}>Tick items off as you observe. Saved on this device only.</p>
    </section>
    <div className="notice">{bridge.ok? <><b>Live bridge connected.</b> {bridge.msg}. The app re-polls the bridge every minute; {bridge.prices>0? `${bridge.prices} stocks now use real NEPSE prices (${bridge.source}).` : 'no live price source answered, so prices are not updated — connect the bridge or check nepalstock.com before deciding.'}</> : <><b>No live data.</b> Prices, index, fundamentals and headlines below only exist once the bridge is connected (see Live Feed Connector at the bottom) — until then they show “—” instead of invented numbers.</>}{status.open
      ? <>Market is open (Sun–Thu, 11am–3pm NPT) — {bridge.prices>0?'live quotes above update every minute.':'waiting for live quotes from the bridge.'} Research support, not financial advice.</>
      : <><b>Market closed today.</b> NEPSE trades Sunday–Thursday, 11:00am–3:00pm NPT — Friday, Saturday and public holidays are closed. {status.next}. Verify any figure on nepalstock.com before risking money. Research support, not financial advice.</>}</div>

    {alerts.length>0 && <section className="panel alertsPanel" role="status" aria-live="polite">
      <div className="panelHead wrap"><h2>🔔 Alerts — target/stop hits &amp; verdict flips</h2>
        <button className="chip" onClick={()=>setAlerts([])}>Clear alerts ✕</button></div>
      <ul className="alertList">{alerts.slice(0,5).map((a,i)=><li key={i} className={a.kind}><b>{a.time}</b> {a.msg}</li>)}</ul>
      <p className="hint">Checked on every tick while the page is open and on every refresh: saved ideas vs +8% target / −7% stop, plus verdict changes on watched names (watchlist, top picks, the stock you're viewing). Alerts are a prompt to review — the app never trades for you.</p>
    </section>}

    <section className="hero">
      <div className="heroChart">
        <div className="heroHead"><div><h1>NEPSE Index {liveNepse? <span className="hint">(official · ShareSansar datewise close, refreshed {new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})})</span> : <span className="hint">(connect the bridge for the official index)</span>}</h1><p className="bigNum">{liveNepse? <>{fmt(liveNepse.current)} <span className={(liveNepse.changePct??0)>=0?'up':'down'}>{(liveNepse.changePct??0)>=0?'▲':'▼'} {liveNepse.pointChange!==null&&liveNepse.pointChange!==undefined? (liveNepse.pointChange>=0?'+':'')+fmt(liveNepse.pointChange):''} ({liveNepse.changePct!==null&&liveNepse.changePct!==undefined? fmt(liveNepse.changePct):'—'}%) today</span></> : <span className="hint">—</span>}</p></div>
        <div className="heroStats"><span>Turnover{bridge.prices>0? <b>Rs {liveBreadth.total.toFixed(2)} Arb</b> : <b>— <span className="hint">(connect bridge)</span></b>}</span><span>Market mood<b className={mktSentiment===null?'':mktSentiment>=0?'up':'down'}>{mktSentiment===null?'— (no live headlines)':`${mktSentiment>=0?'Cautious positive':'Cautious'} (${mktSentiment>=0?'+':''}${mktSentiment.toFixed(2)})`}</b><span className="hint"> live-headline tone</span></span><span>Advancers{bridge.prices>0? <b>{liveBreadth.adv} / {liveBreadth.totalCount}</b> : <b>—</b>}</span></div></div>
        {liveNepse? <div className="indexStrip" role="status" aria-label="Official index closing levels">{(liveIndices||[]).slice(0,8).map(r=><span key={r.name} className="idxChip"><small>{r.name}</small><b>{fmt(r.current)}</b><span className={(r.changePct??0)>=0?'up':'down'}>{r.changePct!==null&&r.changePct!==undefined? ((r.changePct>=0?'+':'')+fmt(r.changePct)+'%'):'—'}</span></span>)}</div>
        : <p className="hint">Official NEPSE + sector sub-indices appear here once the bridge is connected (ShareSansar datewise close — the same figures nepalstock.com shows). No chart is drawn from invented points.</p>}
      </div>
      <aside className="topPicks"><h2>Top AI picks today</h2>
        <p className="hint" style={{marginBottom:8}}>Strict gate: ≥5 of 9 agents bullish, score &gt; 0.30, confidence ≥ 68%. If nothing passes, the desk says WAIT — that's the discipline.</p>
        {topPicks.length? topPicks.map((x,i)=><button key={x.s.symbol} className="pick" onClick={()=>setSelected(x.s.symbol)}>
          <span className="rank">{i+1}</span><span className="pickMain"><b>{x.s.symbol}</b><small>{x.s.name} · {agentCount(x.v)}/9 agents · conf {Math.round(55+Math.abs(x.v.composite)*55)}%</small></span>
          <span className={"pill "+verdict(x.v.composite).cls}>{verdict(x.v.composite).label}</span><span className={x.s.change>=0?'up':'down'}>{x.s.change>=0?'+':''}{x.s.change}%</span></button>)
        : <p style={{color:'#fbbf24',fontWeight:700}}>⏸ No pick passes the strict gate right now — WAIT. Check the screener below; only act when ≥5 of 9 agents agree.</p>}
        <p className="hint">Tap a pick to open its full analysis. This list re-scores on every bridge poll (about every minute).</p>
      </aside>
    </section>

    <section className="panel pickTrade">
      <div className="panelHead wrap"><h2>🎯 Pick a Trade — best possible trade right now</h2>
        <span className={"pill "+climatePill.cls}>{climatePill.text}</span></div>
      <p className="hint" style={{marginBottom:12}}>One tap scans all {ANALYSED_COMPANY_COUNT} analysed stocks through the strict gate (≥5/9 agents, score &gt; 0.30, confidence ≥ 68%) and the timing window. The climate pill is only the real official index move — no invented macro score. It returns the single best plan — or an honest WAIT.</p>
      <button id="pickTradeBtn" className="pickBtn" disabled={picking} onClick={()=>{
        setPicking(true); setPickedTrade(null)
        setTimeout(()=>{
          const cands = scored.filter(x=>agentCount(x.v)>=5 && x.v.composite>0.3 && Math.round(55+Math.abs(x.v.composite)*55)>=68)
            .sort((a,b)=>b.v.composite-a.v.composite)
          if(!cands.length){ setPickedTrade(null); setTradeMsg('⏸ WAIT — no stock passes the strict gate right now. Protecting your capital means doing nothing is sometimes the best trade.'); setPicking(false); return }
          const best=cands[0]; const candidates=cands.length
          const tgt = best.s.ltp*(1+Math.max(0.08, best.v.composite*0.18)); const stp = best.s.ltp*0.93
          const qty = Math.max(10, Math.floor((capital*0.25)/best.s.ltp/10)*10)
          const win = status.open ? phaseNow.label : `Next open (${status.next.replace(/^Next session: /,'')}) — observe first 30 min, enter 11:30–13:00 window`
          setPickedTrade({ symbol:best.s.symbol, score:best.v.composite, agents:agentCount(best.v), confidence:Math.round(55+Math.abs(best.v.composite)*55),
            ltp:best.s.ltp, target:tgt, stop:stp, qty, riskRs:qty*(best.s.ltp-stp), rewardRs:qty*(tgt-best.s.ltp), window:win,
            reason:`${best.s.symbol} leads ${candidates} qualifying candidate${candidates>1?'s':''} of ${ANALYSED_COMPANY_COUNT} analysed: ${agentCount(best.v)}/9 agents bullish (Tech ${best.v.tech>=0?'+':''}${best.v.tech.toFixed(2)}, Fund ${best.v.fund>=0?'+':''}${best.v.fund.toFixed(2)}, News ${best.v.news>=0?'+':''}${best.v.news.toFixed(2)}, Company ${best.v.company>=0?'+':''}${best.v.company.toFixed(2)}, Liq ${best.v.liquidity>=0?'+':''}${best.v.liquidity.toFixed(2)}), score ${best.v.composite.toFixed(2)}. Index ${liveNepse? fmt(liveNepse.current)+' ('+(nepsePct!==null&&nepsePct>=0?'+':'')+(nepsePct!==null?fmt(nepsePct):'—')+'%)' : '— not connected'} — ${nepsePct!==null&&nepsePct>0.25?'supports the entry':nepsePct!==null&&nepsePct<-0.25?'cautious: keep size at ¼ capital max':'flat: keep size small and verify on nepalstock.com'}.`,
            at:new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}) })
          recordCalls([{symbol:best.s.symbol,call:verdict(best.v.composite).label,score:+best.v.composite.toFixed(3),price:best.s.ltp}])
          setSelected(best.s.symbol); setPicking(false)
        },700)
      }}>{picking?'Scanning all stocks…':'🎯 Pick a Trade'}</button>

      {pickedTrade && <div className="tradePlan" role="status">
        <div className="planHead"><b>{pickedTrade.symbol} — BEST TRADE</b><span className="pill buy">Score {pickedTrade.score.toFixed(2)} · {pickedTrade.agents}/9 · {pickedTrade.confidence}% conf</span><small>{pickedTrade.at} NPT</small></div>
        <div className="planGrid">
          <span>Entry (LTP)<b>Rs {fmt(pickedTrade.ltp)}</b></span><span>Suggested qty<b>{pickedTrade.qty} shares ≈ {rs(pickedTrade.qty*pickedTrade.ltp)}</b></span>
          <span className="up">Target<b>Rs {fmt(pickedTrade.target)}</b></span><span className="down">Stop-loss<b>Rs {fmt(pickedTrade.stop)}</b></span>
          <span>Risk if wrong<b className="down">−{rs(pickedTrade.riskRs)}</b></span><span>Reward if right<b className="up">+{rs(pickedTrade.rewardRs)}</b></span>
        </div>
        <p><b>When:</b> {pickedTrade.window}</p>
        <p><b>Why this one:</b> {pickedTrade.reason}</p>
        <p className="hint">Observation only — execute yourself in your broker/MeroShare. Honour the stop-loss exactly; never risk money you can't afford to lose. This is the best *candidate* by the trained rules, not a guarantee.</p>
        <div className="tradeBtns"><button className="buyBtn" onClick={()=>{setSelected(pickedTrade.symbol); document.querySelector('.detail')?.scrollIntoView({behavior:'smooth'})}}>View full analysis ↑</button></div>
      </div>}
      {tradeMsg && !pickedTrade && <output className="waitMsg" role="status">{tradeMsg}</output>}
    </section>

    <article className="panel journalPanel" style={{marginTop:18}}>
      <div className="panelHead wrap"><h2>Prediction journal — what the desk said vs what happened</h2>
        <button id="recordCallsBtn" className="chip" onClick={recordToday}>＋ Record today's calls</button></div>
      <div className="committee" style={{marginTop:0,marginBottom:12}}>
        <span>Calls recorded<b>{journalStats.rows.length}</b></span>
        <span>Calls judged<b>{journalStats.decided}</b></span>
        <span>Hit rate<b className={journalStats.hitRate>=50?'up':'down'}>{journalStats.decided? journalStats.hitRate.toFixed(0)+'%' : '—'}</b></span>
        <span>Avg move since call<b className={journalStats.avgMove>=0?'up':'down'}>{journalStats.avgMove>=0?'+':''}{journalStats.avgMove.toFixed(2)}%</b></span>
      </div>
      {journalStats.rows.length? <div className="tableWrap" style={{maxHeight:280,overflowY:'auto'}}><table>
        <thead><tr><th>When</th><th>Stock</th><th>Call</th><th>Score</th><th>Price then</th><th>Price now</th><th>Move</th><th>Result</th></tr></thead>
        <tbody>{journalStats.rows.slice(0,12).map((e,i)=><tr key={i} style={{cursor:'default'}}>
          <td>{new Date(e.ts).toLocaleString('en-IN',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})}</td>
          <td><button className="link" onClick={()=>setSelected(e.symbol)}>{e.symbol}</button></td>
          <td><span className={"pill "+(e.call==='BUY'||e.call==='ACCUMULATE'?'buy':e.call==='AVOID'||e.call==='REDUCE'?'sell':'hold')}>{e.call}</span></td>
          <td>{e.score.toFixed(2)}</td><td>{fmt(e.price)}</td><td>{fmt(e.nowP)}</td>
          <td className={e.r>=0?'up':'down'}>{e.r>=0?'+':''}{e.r.toFixed(2)}%</td>
          <td>{e.hit===null? <span className="pill hold">{e.decided?'Flat — open':'Neutral call'}</span> : <span className={"pill "+(e.hit?'buy':'sell')}>{e.hit?'Right':'Wrong'}</span>}</td></tr>)}
        </tbody></table></div>
        : <p className="empty">Nothing recorded yet. Tap “Pick a Trade”, save a trade idea, or press “Record today’s calls” — each call is logged with its price and verdict, then judged against later prices (BUY/ACCUMULATE is right if the price rises, REDUCE/AVOID is right if it falls; HOLD/WAIT is tracked but not scored).</p>}
      <p className="hint">Showing the latest 12 calls. Kept on this device only. The hit-rate compares the current price with the price when the call was made — a running observation record, not a backtest and not a promise.{journalMsg? ' '+journalMsg:''}</p>
    </article>

    <section className="grid2">
      <article className="panel detail">
        <div className="detailHead"><div><h2>{current.s.symbol} <span className={"pill "+verdict(current.v.composite).cls}>{verdict(current.v.composite).label}</span></h2><p>{current.s.name} · {current.s.sector}</p></div>
        <div className="ltp"><b>Rs {fmt(current.s.ltp)}</b><span className={current.s.change>=0?'up':'down'}>{liveMeta[current.s.symbol]? <>{current.s.change>=0?'+':''}{current.s.change}% today</> : <>snapshot — not live</>}</span></div></div>
        <Chart data={chartData} label={observedPrices.length>=2? current.s.symbol+' observed live prices (this session) — real polls only' : current.s.symbol+' price (connect bridge; chart builds from observed live prices)'} color={current.v.composite>=0?'#3ddc97':'#ff5a5a'}/>
        <div className="facts"><span>LTP<b>Rs {fmt(current.s.ltp)}</b></span><span>P/E<b>{current.s.pe!==undefined? fmt(current.s.pe):'—'}</b></span><span>EPS<b>{current.s.eps!==undefined? fmt(current.s.eps):'—'}</b></span><span>Book value<b>{current.s.bookValue!==undefined? fmt(current.s.bookValue):'—'}</b></span><span>P/BV<b>{current.s.pbv!==undefined? fmt(current.s.pbv):'—'}</b></span><span>Dividend %<b>{current.s.dividend!==undefined? fmt(current.s.dividend)+'%':'—'}</b></span><span>RSI (est. from observed moves)<b>{(()=>{const t=techFromMoves(moves[current.s.symbol]); return t.rsiEst!==null? t.rsiEst : '—'})()}</b></span><span>Turnover<b>Rs {fmt(current.s.turnover,4)} Arb</b></span></div>
        <p className="hint">P/E, EPS, book value, P/BV and dividend are fetched live from Merolagani via the bridge; “—” means the source has no value (e.g. BBC EPS 0) — never guessed. RSI here is an estimate from this app's observed moves, not the exchange RSI.</p>

        <h3>AI agent committee — why this verdict?</h3>
        <div className="agents">
          <Bar label="Technical agent (observed trend + est. RSI)" value={current.v.tech}/>
          <Bar label="Fundamental agent (real P/E, EPS, dividend)" value={current.v.fund}/>
          <Bar label="News agent (live Nepal headlines)" value={current.v.news}/>
          <Bar label="Risk agent (observed-move volatility)" value={current.v.risk}/>
          <Bar label="Market agent (real sector + NEPSE index)" value={current.v.market}/>
          <Bar label="Company agent (real EPS + dividend facts)" value={current.v.company}/>
          <Bar label="Liquidity agent (real turnover — can you exit?)" value={current.v.liquidity}/>
          <Bar label="Valuation agent (real P/E vs dividend)" value={current.v.valuation}/>
          <Bar label="Sector Rotation agent (vs real sector index)" value={current.v.rotation}/>
        </div>
        <div className="companyBox">
          <b>{current.s.symbol} — real facts only:</b> <span>{current.s.eps!==undefined? `EPS Rs ${fmt(current.s.eps)}` : 'EPS — (source: none)'}{current.s.pe!==undefined? ` · P/E ${fmt(current.s.pe)}` : ''}{current.s.dividend!==undefined? ` · Dividend ${fmt(current.s.dividend)}%` : ''}{current.s.bookValue!==undefined? ` · Book value Rs ${fmt(current.s.bookValue)}` : ''}. The old hand-written “company scenario” stories were demo fiction and have been removed.</span>
        </div>
        <div className="committee"><span>Committee score<b>{current.v.composite.toFixed(2)} / +1.00</b></span><span>Confidence<b>{conf}%</b></span><span>Target (mechanical rule)<b className="up">Rs {fmt(target)}</b></span><span>Stop-loss (−7%)<b className="down">Rs {fmt(stop)}</b></span></div>
        <p className="hint">Target/stop are mechanical rules (target from score, stop fixed −7%), not forecasts. With no bridge data all agents are neutral → HOLD/WAIT.</p>

        <div className="tradeBox">
          <label>Your trading capital (Rs)<input type="number" min={10000} step={5000} value={capital} onChange={e=>setCapital(Math.max(0,+e.target.value))}/></label>
          <p>Suggested trade idea: <b>{suggestedQty} shares</b> ≈ {rs(suggestedQty*current.s.ltp)} (¼ of capital, lots of 10) · Target <b className="up">Rs {fmt(target)}</b> · Stop-loss <b className="down">Rs {fmt(stop)}</b></p>
          <p className="hint">Observation only — this app never buys or sells. Save good ideas below, then execute yourself in your broker/MeroShare app.</p>
          <div className="tradeBtns"><button className="buyBtn" onClick={()=>trade('BUY')}>＋ Save trade idea</button><button className="sellBtn" onClick={()=>trade('SELL')}>Remove idea</button></div>
          {tradeMsg && <output role="status">{tradeMsg}</output>}
        </div>
      </article>

      <div className="sideCol">
        <article className="panel"><h2>Saved trade ideas (watchlist)</h2>
          {holdings.length===0? <p className="empty">No ideas saved yet. Open a stock and tap “Save trade idea” — it tracks live P&amp;L vs your idea price so you can observe how the suggestion performs. Nothing is bought or sold here.</p> :
          <><table className="mini"><thead><tr><th>Stock</th><th>Qty</th><th>Avg</th><th>Now</th><th>P&amp;L</th></tr></thead><tbody>
            {holdings.map(h=>{const p=prices[h.symbol]??h.avg; const d=(p-h.avg)*h.qty; return <tr key={h.symbol}><td><button className="link" onClick={()=>setSelected(h.symbol)}>{h.symbol}</button></td><td>{h.qty}</td><td>{fmt(h.avg)}</td><td>{fmt(p)}</td><td className={d>=0?'up':'down'}>{d>=0?'+':''}{fmt(d,0)}</td></tr>})}
          </tbody></table><p className="portTotal">Value <b>{rs(portfolio.value)}</b> · P&amp;L <b className={pnl>=0?'up':'down'}>{pnl>=0?'+':''}{rs(pnl)}</b></p></>}
        </article>

        <article className="panel"><div className="panelHead"><h2>Nepal news → market impact</h2>{newsFilter&&<button className="chip" onClick={()=>setNewsFilter(null)}>Show all sectors ✕</button>}</div>
          {liveNews.length? <div className="newsList">{liveNews.slice(0,6).map((n,i)=>{ const sec = NEWS_SECTOR_RULES.find(([re])=>re.test(n.title))?.[1]; return <button key={i} className={"news "+(newsFilter===sec?'on':'')} onClick={()=>setNewsFilter(sec||null)}>
            <span className={"impact "+(n.impact>=0?'pos':'neg')}>{n.impact>=0?'Positive':'Negative'} {n.impact>=0?'+':''}{n.impact.toFixed(2)}</span>
            <b>{n.title}</b><small>{n.source} · {n.published||'just now'}{sec?` · sector: ${sec}`:''}</small></button>})}
          </div> : <p className="empty">No live headlines yet — connect the bridge. The old hand-written demo stories that sat here are gone, so nothing fake is shown as news.</p>}
          <p className="hint">Tap a headline to filter the screener to its sector. Scores are keyword tone (−1…+1) — verify the headline at its source before acting.</p>
        </article>
      </div>
    </section>

    <article className="panel">
      <div className="coverageStrip">
        <b>Coverage: {ANALYSED_COMPANY_COUNT} of ~{TOTAL_LISTED_COMPANIES} listed companies are modelled (12 sectors).</b>
        <span>{Object.entries(SECTOR_TOTAL_COMPANIES).map(([sec,total])=>{
          const have = stocks.filter(s=>s.sector===sec || (sec==='Commercial Bank'&&s.sector==='Commercial Bank')).length
          return `${sec} ${have}/${total}`}).join(' · ')}</span>
        <span className="hint">No simulated metrics: prices, index and fundamentals for modelled names come from the bridge; companies not modelled here are simply not scored.</span>
      </div>
      {bridge.prices===0 && <p className="hint" style={{marginBottom:8}}><b>Prices below are a static snapshot, not live quotes.</b> Connect the bridge (Live Feed Connector at the bottom) for real ShareSansar prices, or check nepalstock.com — fundamentals and index show “—” until then.</p>}
      <div className="panelHead wrap"><h2>Stock screener — all analysed NEPSE stocks ({ANALYSED_COMPANY_COUNT})</h2>
        <div className="controls">
          <input type="search" aria-label="Search symbol or company" placeholder="Search symbol / company…" value={query} onChange={e=>setQuery(e.target.value)}/>
          <select aria-label="Sector" value={sector} onChange={e=>setSector(e.target.value)}>{sectorList.map(s=><option key={s}>{s}</option>)}</select>
          <select aria-label="Sort by" value={sortBy} onChange={e=>setSortBy(e.target.value as any)}><option value="score">Sort: AI score</option><option value="change">Sort: % change</option><option value="turnover">Sort: turnover</option></select>
        </div></div>
      <div className="tableWrap"><table>
        <thead><tr><th>Symbol</th><th>Company</th><th>Sector</th><th>LTP (Rs)</th><th>Today</th><th>AI score</th><th>Verdict</th><th>Target</th></tr></thead>
        <tbody>{filtered.map(x=>{const vd=verdict(x.v.composite); return <tr key={x.s.symbol} className={selected===x.s.symbol?'sel':''} onClick={()=>setSelected(x.s.symbol)} tabIndex={0} onKeyDown={e=>e.key==='Enter'&&setSelected(x.s.symbol)}>
          <td><b>{x.s.symbol}</b></td><td>{x.s.name}</td><td>{x.s.sector}</td><td>{fmt(x.s.ltp)}</td>
          <td className={x.s.change>=0?'up':'down'}>{x.s.change>=0?'+':''}{x.s.change}%</td>
          <td><span className="scoreBar"><i style={{width:Math.round(((x.v.composite+1)/2)*100)+'%'}} className={x.v.composite>=0?'pos':'neg'}/></span>{x.v.composite.toFixed(2)}</td>
          <td><span className={"pill "+vd.cls}>{vd.label}</span></td><td className="up">Rs {fmt(x.s.ltp*(1+Math.max(0.03,x.v.composite*0.15)))}</td></tr>})}
        </tbody></table></div>
        {!filtered.length && <p className="empty">No stocks match. <button className="link" onClick={()=>{setQuery('');setNewsFilter(null);setSector('All sectors')}}>Clear filters</button></p>}
    </article>

    <section className="panel sectors"><h2>Sector tracker {liveIndices? <span className="hint">— official sub-indices (ShareSansar datewise close)</span> : <span className="hint">— connect the bridge for official sub-indices</span>}</h2><div className="sectorGrid">{(liveIndices||[]).filter(r=>!/^nepse index$/i.test(r.name)&&!/sensitive|float/i.test(r.name)).map(r=>{ const sname = Object.keys(SECTOR_INDEX_NAMES).find(k=>SECTOR_INDEX_NAMES[k].some(key=>r.name.toLowerCase().includes(key.toLowerCase()))); return <button key={r.name} className="sectorCard" onClick={()=>{ if(sname) setSector(sname) }}><span>{r.name}</span><b>{fmt(r.current)}</b><span className={(r.changePct??0)>=0?'up':'down'}>{r.changePct!==null&&r.changePct!==undefined? ((r.changePct>=0?'▲ +':'▼ ')+fmt(r.changePct)+'%'):'—'}</span></button>})}{!liveIndices && <p className="empty">No official sector indices yet — they load from the bridge (/api/indices). Tap a sector in the screener to filter meanwhile.</p>}</div></section>

    <section className="grid2" style={{marginTop:18}}>
      <article className="panel">
        <div className="panelHead"><h2>Market climate — from real data only</h2><span className="pill hold">No invented macro scores</span></div>
        <p style={{fontSize:13.5}}>The old “macro engine” showed hand-typed scores (policy rate, political stability…) that no source verified. It has been removed. Climate below is computed only from live bridge data:</p>
        <div className="committee" style={{marginTop:0,marginBottom:12}}>
          <span>NEPSE Index<b>{liveNepse? fmt(liveNepse.current) : '—'}</b></span>
          <span>Index today<b className={(liveNepse?.changePct??0)>=0?'up':'down'}>{liveNepse?.changePct!==null&&liveNepse?.changePct!==undefined? ((liveNepse.changePct>=0?'+':'')+fmt(liveNepse.changePct)+'%') : '—'}</b></span>
          <span>Turnover (356 scrips)<b>{bridge.prices>0? 'Rs '+liveBreadth.total.toFixed(2)+' Arb' : '—'}</b></span>
          <span>Advancers<b>{bridge.prices>0? `${liveBreadth.adv} / ${liveBreadth.totalCount}` : '—'}</b></span>
          <span>Live-headline tone<b className={mktSentiment===null?'':mktSentiment>=0?'up':'down'}>{mktSentiment===null?'—':`${mktSentiment>=0?'+':''}${mktSentiment.toFixed(2)}`}</b></span>
        </div>
        <p className="hint">If the bridge is disconnected these show “—” rather than a made-up climate number. Check the official index and turnover on nepalstock.com before risking money.</p>
      </article>

      <article className="panel">
        <h2>Timing engine — when to trade NEPSE</h2>
        <p className="nowPhase">Now: <b>{phaseNow.label}</b> · {status.open?'session live':'market closed'} · {phaseNow.countdown}</p>
        {sessionPhases.map(p=><div key={p.name} className={"phaseRow "+(phaseNow.name===p.name||(!status.open&&p.name.startsWith('Morning'))?'active':'')}>
          <div><b>{p.name}</b><small>{p.window} NPT · risk {p.risk}</small></div><p>{p.note}</p></div>)}
        <p className="hint">Rule the desk follows: no chasing the first 30 minutes, entries in the morning trend window, exits into the closing hour. Perfect entries don't exist — disciplined windows + stop-losses are what actually protect profit.</p>
      </article>
    </section>

    <article className="panel" style={{marginTop:18}}>
      <div className="panelHead"><h2>News impact — live headlines scored into stocks</h2><span className="pill hold">Rule-based tone, not a forecast</span></div>
      <p className="hint" style={{marginBottom:10}}>The previous panel invented “bull/base/bear” stories with made-up severities. Removed. Impact now comes only from live headlines: each headline gets a keyword tone score (−1…+1); sector-matched headlines feed that sector's News agent. Verify any headline at its source before acting.</p>
      <div className="newsList">{liveNews.length? liveNews.slice(0,10).map((n,i)=><div key={i} className="news" style={{cursor:'default'}}><span className={"impact "+(n.impact>=0?'pos':'neg')}>{n.impact>=0?'Positive':'Negative'} {n.impact>=0?'+':''}{n.impact.toFixed(2)}</span><b>{n.title}</b><small>{n.source} · {n.published||'just now'}</small></div>) : <p className="empty">No live headlines yet — connect the bridge. Demo story-headlines are no longer shown as if they were news.</p>}</div>
    </article>

    <article className="panel" style={{marginTop:18}}>
      <div className="panelHead"><h2>Refresh log — what changed &amp; why</h2><button id="refreshBtn" className="buyBtn" onClick={doRefresh}>↻ Refresh analysis now</button></div>
      {refreshLog.length? <ul className="log">{refreshLog.map((l,i)=><li key={i}><b>{l.time}</b> {l.msg}</li>)}</ul> : <p className="empty">No refresh yet this session — refresh re-scores every stock from the latest real bridge data and logs any change above. It never invents a price move.</p>}
    </article>

    <section className="panel" style={{marginTop:18}}>
      <div className="panelHead wrap"><h2>Training Lab — backtest on YOUR real NEPSE history (starts empty)</h2>
        <div className="controls">
          <select aria-label="Filter by scenario" value={scenario} onChange={e=>setScenario(e.target.value)}>{SCENARIOS.map(s=><option key={s}>{s}</option>)}</select>
          <button className="chip" onClick={()=>fileRef.current?.click()}>⬆ Import real NEPSE CSV</button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" hidden aria-label="Import CSV file" onChange={e=>{
            const f=e.target.files?.[0]; if(!f) return
            f.text().then(txt=>{ const lines=txt.trim().split(/\r?\n/).slice(1); const rows:HistDay[]=[]
              for(const ln of lines){ const p=ln.split(',').map(x=>x.trim()); const idx=+p[1], ch=+p[2]
                if(p[0]&&!isNaN(idx)&&!isNaN(ch)) rows.push({date:p[0],idx,change:ch,turnover:+p[3]||0,scenario:p[4]||'Imported',driver:p[5]||'Imported CSV row'}) }
              if(rows.length){ setHistData(rows); setHistImported(true); setRefreshLog(prev=>[{time:new Date().toLocaleTimeString('en-IN'),msg:`Imported ${rows.length} real rows from ${f.name}. Backtester now runs on your data only.`},...prev]) }
              else setRefreshLog(prev=>[{time:new Date().toLocaleTimeString('en-IN'),msg:`Could not parse ${f.name}. Use columns: date,index,change%,turnover,scenario,driver`},...prev])
            })}}/>
        </div></div>
      {!histImported && <p className="empty" style={{marginBottom:10}}>No history loaded. The old version ran this lab on <b>invented demo sessions</b> — that fake history has been deleted, so there are no made-up win rates to look trustworthy. Import your own real NEPSE CSV above (columns <code>date,index,change%,turnover,scenario,driver</code> — download from nepalstock.com / Merolagani / your broker) and every number below becomes real.</p>}
      {(()=>{ const filtered=histData.filter(d=>scenario==='All scenarios'||d.scenario===scenario); const bt=backtest(filtered)
        if(!histImported) return <>
        <div className="committee" style={{marginTop:0,marginBottom:10}}>
          <span>Sessions analysed<b>{filtered.length}</b></span>
          <span>Rule triggers<b>{bt.trades}</b></span>
          <span>Win rate (net of costs)<b className={bt.winRate>=50?'up':'down'}>{bt.winRate.toFixed(0)}%</b></span>
          <span>Avg next-day gross<b>{bt.avgNext>=0?'+':''}{bt.avgNext.toFixed(2)}%</b></span>
          <span>Avg net after costs<b className={bt.avgNet>=0?'up':'down'}>{bt.avgNet>=0?'+':''}{bt.avgNet.toFixed(2)}% vs buy-hold {bt.bhAvg>=0?'+':''}{bt.bhAvg.toFixed(2)}%</b></span>
        </div>
        <p className="hint" style={{marginBottom:6}}><b>Real costs are included:</b> every trade is charged ≈{ROUND_TRIP_COST_PCT.toFixed(2)}% round trip (broker commission ~0.8%, SEBON fee 0.03%, slippage 0.3%) plus 7.5% short-term capital gains tax on any gain. A trade only counts as a win if it is profitable <i>after</i> those costs — so small next-day pops that look green gross often turn red net.</p>
        <p className="hint">Trained rule: after an up-day with strong turnover, momentum often continues next session. The backtester above proves (or disproves) that rule on filtered history before you risk money on it. Filter a scenario — e.g. “Bear market” — to see the same rule's win rate change.</p>
        <div className="tableWrap" style={{maxHeight:300,overflowY:'auto'}}><table>
          <thead><tr><th>Date</th><th>Index</th><th>Change</th><th>Turnover Rs Arb</th><th>Scenario</th><th>Driver</th></tr></thead>
          <tbody>{[...filtered].reverse().slice(0,80).map((d,i)=><tr key={i} style={{cursor:'default'}}><td>{d.date}</td><td>{fmt(d.idx)}</td><td className={d.change>=0?'up':'down'}>{d.change>=0?'+':''}{d.change}%</td><td>{d.turnover}</td><td>{d.scenario}</td><td style={{textAlign:'left',whiteSpace:'normal'}}>{d.driver}</td></tr>)}</tbody>
        </table></div>
        <p className="hint">Showing latest 80 of {filtered.length} sessions. <b>Import your real data:</b> download history from nepalstock.com / Merolagani / a broker, save as CSV with columns <code>date,index,change%,turnover,scenario,driver</code>, then import above — the AI retrains instantly on your file.</p>
        <h3 style={{margin:'16px 0 8px'}}>Trained-rule accuracy by scenario — where it actually worked</h3>
        <div className="tableWrap"><table>
          <thead><tr><th>Scenario</th><th>Sessions</th><th>Triggers</th><th>Win rate (net)</th><th>Avg gross</th><th>Avg net after costs</th><th>Buy-hold avg</th><th>Verdict</th></tr></thead>
          <tbody>{scenarioAccuracy(histData).map(r=>{const works = r.winRate>=55 && r.avgNet>r.bhAvg; return <tr key={r.scenario} style={{cursor:'default'}}>
            <td style={{textAlign:'left'}}>{r.scenario}</td><td>{r.sessions}</td><td>{r.triggers}</td>
            <td className={r.winRate>=55?'up':r.winRate>=45?'':'down'}>{r.winRate.toFixed(0)}%</td>
            <td className={r.avgNext>=0?'up':'down'}>{r.avgNext>=0?'+':''}{r.avgNext.toFixed(2)}%</td>
            <td className={r.avgNet>=0?'up':'down'}><b>{r.avgNet>=0?'+':''}{r.avgNet.toFixed(2)}%</b></td>
            <td>{r.bhAvg>=0?'+':''}{r.bhAvg.toFixed(2)}%</td>
            <td><span className={"pill "+(works?'buy':r.winRate<40?'sell':'hold')}>{works?'Rule works here':r.winRate<40?'Rule fails — avoid':'Marginal'}</span></td></tr>})}
          </tbody></table></div>
        <p className="hint">Win rate and “Rule works here” are judged on <b>net</b> returns — after the ~{ROUND_TRIP_COST_PCT.toFixed(2)}% round-trip cost and 7.5% CGT — compared against simply holding (buy-hold avg). Real-money rule: only trust the signal in scenarios marked “Rule works here”. In failing scenarios, the desk's correct action is WAIT — exactly what the strict Top Picks gate does.</p>
        </>})()}
    </section>

    <section className="grid2" style={{marginTop:18}}>
      <article className="panel">
        <div className="panelHead"><h2>News Watch — news never closes</h2><span className={"pill "+(bridge.ok?'buy':'hold')}>{bridge.ok?`● LIVE · ${bridge.newsCount} headlines`:'No live headlines'}</span></div>
        <p style={{fontSize:13.5}}>Markets close Fri/Sat + holidays — <b>news doesn't</b>. The bridge polls Nepali sources 24/7 and banks headlines, so before Sunday 11am the agents already know the weekend mood and pre-score every stock.</p>
        <p style={{fontSize:12.5,marginBottom:8}}><b>Sources watched:</b> Online Khabar · Setopati · Himalayan Times · Republica · <b>Merolagani</b> · <b>Nepalytix</b> · <b>ShareSansar</b> · <b>NepaliShareMarket (NSM)</b> — market portals weighted for trading impact.</p>
        <div className="newsList">
          {liveNews.length? liveNews.slice(0,6).map((n,i)=><div key={i} className="news" style={{cursor:'default'}}><span className={"impact "+(n.impact>=0?'pos':'neg')}>{n.impact>=0?'Positive':'Negative'} {n.impact>=0?'+':''}{n.impact.toFixed(2)}</span><b>{n.title}</b><small>{n.source} · {n.published||'just now'}</small></div>)
          : <p className="empty">No live headlines yet — connect the bridge. Demo stories are no longer shown as if they were news.</p>}
        </div>
        <p className="hint">{status.open? 'Market open — News Watch scores headlines live into the News agent.' : `Market closed (${status.next}). Weekend/holiday headlines are being banked — at the next open they feed directly into Monday/Sunday pre-market scores.`}</p>
      </article>

      <article className="panel" id="selfTraining">
        <div className="panelHead"><h2>Agent weights — fixed, disclosed</h2><span className="pill hold">Not auto-tuned on fake data</span></div>
        <div className="committee" style={{marginTop:0,marginBottom:12}}>
          <span>Fixed weights<b>T{Math.round(weights.tech*100)} F{Math.round(weights.fund*100)} N{Math.round(weights.news*100)} C{Math.round(weights.company*100)} L{Math.round(weights.liquidity*100)} V{Math.round(weights.valuation*100)} Rot{Math.round(weights.rotation*100)} R{Math.round(weights.risk*100)} M{Math.round(weights.market*100)}</b></span>
        </div>
        <p className="hint" style={{marginBottom:10}}><b>Removed:</b> the old “Self-Training Engine” replayed <b>fictional demo headlines</b> against <b>invented demo sessions</b> and changed the weights from that — a model trained on nothing real. It is gone. Weights are now fixed constants shown above, so a stock's score is reproducible. They change only if you (a) import a real NEPSE CSV in the Training Lab above and review the net-of-cost backtest, or (b) change <code>BASE_WEIGHTS</code> in <code>src/data.ts</code> yourself.</p>
        <p className="hint">What does move scores: live headlines (News agent), fetched EPS/P/E/dividend/book value (Fundamental, Valuation, Company agents), the official index + sector sub-indices (Market, Rotation), real turnover (Liquidity), and this app's observed moves (Technical, Risk — labelled estimates).</p>
      </article>
    </section>

    <section className="panel" id="connector" style={{marginTop:18}}>
      <h2>Live Feed Connector — bind real NEPSE data in real time</h2>
      <p style={{fontSize:14}}><b>Published from Freecode:</b> the built-in bridge deploys with the app and runs at the same address (<code>/api/nepse</code>, <code>/api/news</code>, <code>/api/indices</code>, <code>/api/fundamentals?s=NABIL</code>) — nothing to paste. <b>Hosted on GitHub Pages:</b> deploy <code>bridge/worker.js</code> once on Cloudflare Workers, then paste its URL here. Status: <b>{bridge.ok? (bridge.prices>0? `● LIVE — ${bridge.prices} live prices + ${bridge.newsCount} headlines${liveNepse?' + official index':' · index unavailable'}` : `◐ LIVE NEWS — ${bridge.newsCount} headlines, no live prices`) : 'Not connected'}</b>.</p>
      <div className="controls" style={{marginTop:10}}>
        <input style={{width:380,maxWidth:'100%'}} type="url" aria-label="Live bridge URL" placeholder="https://nepse-bridge.you.workers.dev" value={feedUrl} onChange={e=>setFeedUrl(e.target.value)}/>
        <button className="chip" onClick={async()=>{
          const base=feedUrl.trim().replace(/\/$/,'')
          if(!base){ setBridgeBase(''); setFeedStatus('Bridge URL cleared — using the built-in bridge at this site’s /api (live only on the published Worker app).'); return }
          setFeedStatus('Connecting…'); setBridgeBase(base)
          try{
            const [nr,pr]=await Promise.all([fetch(base+'/api/news'),fetch(base+'/api/nepse')])
            const n=await nr.json().catch(()=>null); const p=await pr.json().catch(()=>null)
            const items=n&&n.items?n.items.length:0; const prices=p&&p.prices?Object.keys(p.prices).length:0
            setFeedStatus(`Saved ✓ Bridge answered: HTTP ${nr.status} · ${items} headlines · ${prices? `${prices} live prices (${p.source||'price source'})` : 'no live prices — price source said: '+(p&&p.error? String(p.error).slice(0,90):'no response')}. The app now polls this bridge every minute.`)
          }catch(err){ setFeedStatus('Saved, but this browser could not reach that URL. The preview sandbox has no internet — test from the published app or a normal browser.') }
        }}>Save & test bridge</button>
      </div>
      <p className="hint" role="status">{feedStatus}</p>
      <ol style={{fontSize:13.5,margin:'8px 0 0',paddingLeft:20}}>
        <li><b>Prices:</b> the bridge reads ShareSansar’s “Today’s Share Price” table (every listed scrip — LTP, % change, turnover), with Merolagani’s live market table as backup. NEPSE’s own API is not used because it refuses anonymous requests (401 Unauthorized).</li>
        <li><b>News:</b> verified RSS feeds only — Google News “NEPSE Nepal stock market” (last 3 days), Online Khabar, Kathmandu Post, Ratopati, Khabarhub, Bizmandu, Setopati — tone-scored and fed into the News agent.</li>
        <li><b>Index:</b> ShareSansar <code>datewise-indices</code> gives the official NEPSE Index and sector sub-indices — the same closing figures nepalstock.com shows.</li>
        <li><b>Fundamentals:</b> Merolagani company pages give EPS, P/E, book value, PBV and % dividend. If the source has no value (e.g. EPS 0 for BBC) the bridge returns null and the app shows “—”, never a guess.</li>
        <li><b>Freshness:</b> the app polls the bridge every 60 seconds; the bridge caches prices ~15s, index ~60s, fundamentals ~1h. Personal use only; respect the sites’ terms.</li>
      </ol>
    </section>

    <footer><p><b>Observation only:</b> this app watches the market and suggests trade ideas — it never buys, sells, or moves money. Always decide and execute yourself (broker/MeroShare), respect the stop-loss, and never risk money you can't afford to lose. <b>How to use:</b> 1) Check the official index + timing window → 2) Read the top picks &amp; agent votes → 3) Check live headlines affecting the sector → 4) Save ideas to the watchlist and observe → 5) Execute in your broker only when the window + news + fundamentals agree.</p>
    <p className="muted">Exact-data contract: prices, the NEPSE index, sector sub-indices and Merolagani fundamentals (EPS/P/E/book value/PBV/dividend) come from the live bridge; missing values show “—”. RSI/momentum/volatility are labelled estimates from this app's observed moves; news impact is keyword tone. Research support, not financial advice.</p></footer>
  </main>
}

createRoot(document.getElementById('root')!).render(<App/>)
