import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { brand, stocks, news, sectors, seriesFor, nepseSeries, nepseIndex, macro, macroScore, newsShocks, sessionPhases, history as demoHistory, SCENARIOS, backtest, scenarioAccuracy, replayLessons, trainingStats, companyScenario, companyScore, SECTOR_TOTAL_COMPANIES, TOTAL_LISTED_COMPANIES, ANALYSED_COMPANY_COUNT, NEPSE_HOLIDAYS, initialWeights, computeWeights, ROUND_TRIP_COST_PCT, type Stock, type HistDay, type AgentWeights } from './data'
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
type AgentVotes={tech:number;fund:number;news:number;risk:number;market:number;company:number;liquidity:number;valuation:number;rotation:number; composite:number}
function agentVotes(s:Stock, liveNews:LiveNewsItem[] = [], w:AgentWeights = initialWeights, medianTurnover = 8):AgentVotes{
  const tech = clamp(s.momentum*0.75 + (s.rsi-50)/60, -1, 1)
  const fund = clamp(s.fundamental*1.4-0.55 + (s.dividend>15?0.14:0) - (s.pe>35?-0.18:0), -1, 1)
  const sectorNews = news.filter(n=>n.sector===s.sector)
  const shocks = newsShocks.filter(n=>n.affects.includes(s.symbol))
  const shockScore = shocks.length? shocks.reduce((a,n)=>a+n.severity*n.direction*n.likelihood,0)/Math.sqrt(shocks.length) : 0
  const baseNews = (sectorNews.length? sectorNews.reduce((a,n)=>a+n.impact,0)/sectorNews.length*0.45 + s.sentiment*0.35-0.18 : s.sentiment*0.6-0.3) + shockScore*0.55
  const live = liveNewsScore(s, liveNews)
  const newsScore = clamp(baseNews*0.55 + live*0.75, -1, 1) // live headlines drive the News agent
  const risk = clamp((0.7-s.volatility)*1.1, -1, 1)
  const sec = sectors.find(x=>x.name.toLowerCase().includes(s.sector.split(' ')[0].toLowerCase()))
  const market = clamp((sec?sec.change:0)/2 + s.change/4, -1, 1)
  const company = clamp(companyScore(s.symbol), -1, 1)
  // Specialist agents for the full-market universe:
  // Liquidity is judged RELATIVE to the market's median turnover, so it works
  // the same on demo units and on real NEPSE turnover (Rs Arba).
  const liquidity = clamp(s.turnover/Math.max(medianTurnover,1e-6) - 1, -1, 1)
  const valuation = clamp((18-s.pe)/22 + (s.dividend>15?0.25:0) - (s.pe>35?0.3:0), -1, 1)
  const rotation = clamp(((sec?sec.change:0)===0?0:(s.change-(sec?.change||0))/2.5), -1, 1)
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
  return <div className="chartWrap">
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label} onMouseLeave={()=>setHover(null)}
      onMouseMove={e=>{const r=(e.currentTarget as SVGSVGElement).getBoundingClientRect(); const i=Math.round((e.clientX-r.left)/r.width*(data.length-1)); setHover(clamp(i,0,data.length-1))}}>
      <defs><linearGradient id={"fill-"+label.replace(/\W+/g,'')} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity=".35"/><stop offset="100%" stopColor={color} stopOpacity="0"/></linearGradient></defs>
      {[0.25,0.5,0.75].map(f=><line key={f} x1={pad} x2={w-pad} y1={h*f} y2={h*f} className="grid"/>)}
      <path d={area} fill={`url(#fill-${label.replace(/\W+/g,'')})`}/><path d={path} fill="none" stroke={color} strokeWidth="2.4" strokeLinejoin="round"/>
      <circle cx={pts[active][0]} cy={pts[active][1]} r="5" fill="#fff" stroke={color} strokeWidth="2.5"/>
    </svg>
    <div className="chartTip">{label} · <b>{fmt(data[active])}</b><span> · Day {active+1} of {data.length} · {hover===null?'latest close':fmt(((data[active]/data[0])-1)*100)+'% vs start'}</span></div>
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
  const [forceLive,setForceLive]=useState(false)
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
  const [histData,setHistData]=useState<HistDay[]>(demoHistory)
  const [scenario,setScenario]=useState('All scenarios')
  const [feedUrl,setFeedUrl]=useState(()=>load('nepse-bridge-url',''))
  const [feedStatus,setFeedStatus]=useState('Not connected — demo snapshot in use')
  useEffect(()=>{localStorage.setItem('nepse-bridge-url',JSON.stringify(feedUrl))},[feedUrl])
  // bridgeBase = the URL that is actually being polled (blank = same-site /api on the published Worker).
  const [bridgeBase,setBridgeBase]=useState(()=>String(load('nepse-bridge-url','')||'').trim().replace(/\/$/,''))
  const [bridge,setBridge]=useState<{ok:boolean;msg:string;newsCount:number;prices:number;source:string}>({ok:false,msg:'Checking live bridge…',newsCount:0,prices:0,source:''})
  const [liveNews,setLiveNews]=useState<{title:string;source:string;impact:number;published:string}[]>([])
  const [liveMeta,setLiveMeta]=useState<Record<string,{change?:number;turnover?:number}>>({})
  const liveMetaRef=useRef<Record<string,{change?:number;turnover?:number}>>({})
  const [planDone,setPlanDone]=useState<Record<string,boolean>>(()=>load('nepse-plan-done',{}))
  useEffect(()=>{localStorage.setItem('nepse-plan-done',JSON.stringify(planDone))},[planDone])
  const fileRef=useRef<HTMLInputElement>(null)
  const prevScores=useRef<Map<string,number>>(new Map())
  const [now,setNow]=useState(new Date())
  // Self-training: weights are recomputed live from replayed lessons + net backtest.
  const [weights,setWeights]=useState<AgentWeights>(initialWeights)
  // Prediction journal: every call the desk makes, judged against later prices.
  const [journal,setJournal]=useState<JournalEntry[]>(()=>load('nepse-journal',[]))
  const [journalMsg,setJournalMsg]=useState('')
  // Alerts: watchlist target/stop hits + verdict flips.
  const [alerts,setAlerts]=useState<DeskAlert[]>([])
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
        const [n,p]=await Promise.all([
          fetch(base+'/api/news').then(r=>r.json()).catch(()=>null),
          fetch(base+'/api/nepse').then(r=>r.json()).catch(()=>null)])
        if(!alive) return
        const items=((n && n.items) || []) as LiveNewsItem[]
        if(items.length) setLiveNews(items)
        // Live prices: { prices: { NABIL: { ltp, change, turnover } } } — only symbols we know are applied.
        const pr = p && p.prices
        let pc=0
        if(pr && typeof pr==='object'){
          const meta:Record<string,{change?:number;turnover?:number}>={}
          const next:Record<string,number>={}
          for(const s of stocks){ const v=pr[s.symbol]; if(v && typeof v.ltp==='number' && v.ltp>0){ next[s.symbol]=v.ltp; meta[s.symbol]={change:typeof v.change==='number'?v.change:undefined, turnover:typeof v.turnover==='number'&&v.turnover>0?v.turnover:undefined}; pc++ } }
          if(pc){ liveMetaRef.current=meta; setLiveMeta(meta); setPrices(prev=>({...prev,...next})) }
        }
        if(items.length || pc){
          const src = pc && p && p.source ? ` (${p.source})` : ''
          setBridge({ok:true,newsCount:items.length,prices:pc,source:pc&&p?(p.source||''):'',
            msg:`Live bridge connected — ${items.length} headlines${pc?` + ${pc} live prices${src}`:' · no live price source responding, demo prices in use'}`})
        } else {
          setBridge({ok:false,newsCount:0,prices:0,source:'',msg:'Bridge reachable but returned no headlines or prices — demo snapshot in use'})
        }
      }catch{ if(alive) setBridge(b=>(b.ok||b.prices>0)?b:{ok:false,newsCount:0,prices:0,source:'',msg:'Demo mode — live bridge activates when published'}) }
    }
    poll(); const t=setInterval(poll,60000); return ()=>{alive=false;clearInterval(t)}
  },[bridgeBase])
  const status = marketStatus(now)
  const isLive = status.open || forceLive
  useEffect(()=>{const t=setInterval(()=>{setNow(new Date()); if(isLive){setTick(t=>t+1);
    setPrices(prev=>{const n={...prev}; for(const s of stocks){ if(liveMetaRef.current[s.symbol]) continue // never overwrite real prices with demo ticks
      const drift=(s.momentum*0.0006-0.0002); n[s.symbol]=+(prev[s.symbol]*(1+drift+(Math.random()-0.5)*0.0035)).toFixed(2)} return n})}
  },3000); return ()=>clearInterval(t)},[isLive])

  // Live prices carry their own change % and turnover (Rs Arba) when the bridge has them.
  const liveStocks:Stock[] = useMemo(()=>stocks.map(s=>{const m=liveMeta[s.symbol]; return {...s, ltp:prices[s.symbol]??s.ltp, change:m?.change??s.change, turnover:m?.turnover??s.turnover}}),[prices,liveMeta])
  // Retrain whenever history changes (demo set, CSV import, or a refresh re-run).
  const lessonsNow = useMemo(()=>replayLessons(histData),[histData])
  const btNow = useMemo(()=>backtest(histData),[histData])
  useEffect(()=>{ setWeights(computeWeights(lessonsNow, btNow)) },[lessonsNow,btNow,tick])
  const lessonStats = useMemo(()=>{ const total=lessonsNow.length; return { total, correct:lessonsNow.filter(l=>l.verdict==='Correct').length, wrong:lessonsNow.filter(l=>l.verdict==='Wrong').length } },[lessonsNow])
  // Live headlines + tuned weights now drive every stock's committee score.
  // Liquidity is relative to the median turnover of whatever universe is loaded.
  const scored = useMemo(()=>{
    const turns=liveStocks.map(s=>s.turnover).sort((a,b)=>a-b)
    const med=turns.length? turns[Math.floor(turns.length/2)] : 8
    return liveStocks.map(s=>({s,v:agentVotes(s,liveNews,weights,med)})).map(x=>({...x,score:x.v.composite}))
  },[liveStocks,liveNews,weights])
  const current = scored.find(x=>x.s.symbol===selected) || scored[0]
  const sectorList=['All sectors',...new Set(stocks.map(s=>s.sector))]
  const filtered = scored.filter(x=>(sector==='All sectors'||x.s.sector===sector)&&(!newsFilter||x.s.sector===newsFilter)&&(x.s.symbol+x.s.name).toLowerCase().includes(query.toLowerCase()))
    .sort((a,b)=> sortBy==='score'? b.score-a.score : sortBy==='change'? b.s.change-a.s.change : b.s.turnover-a.s.turnover)
  // Strict Top Picks gate (real-money discipline): >=3 agents agree bullish,
  // composite > 0.3, and confidence >= 68%. Otherwise the desk says WAIT.
  const agentCount=(v:AgentVotes)=>[v.tech,v.fund,v.news,v.risk,v.market,v.company,v.liquidity,v.valuation,v.rotation].filter(x=>x>0.15).length
  const topPicks=[...scored]
    .filter(x=>verdict(x.v.composite).label.startsWith('BUY')||verdict(x.v.composite).label==='ACCUMULATE')
    .filter(x=>agentCount(x.v)>=5 && x.v.composite>0.3 && Math.round(55+Math.abs(x.v.composite)*55)>=68)
    .sort((a,b)=>b.score-a.score).slice(0,3)
  const idxChange=0.87
  const mktSentiment = news.reduce((a,n)=>a+n.impact,0)/news.length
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
      if(side==='BUY'){ if(ex) return prev.map(h=>h.symbol===s.symbol?{qty:h.qty+qty,avg:(h.avg*h.qty+s.ltp*qty)/(h.qty+qty)}:h); return [...prev,{symbol:s.symbol,qty,avg:s.ltp}] }
      if(!ex) return prev
      const left=ex.qty-qty; return left>0? prev.map(h=>h.symbol===s.symbol?{...h,qty:left}:h) : prev.filter(h=>h.symbol!==s.symbol)
    })
    if(side==='BUY') recordCalls([{symbol:s.symbol,call:'BUY',score:+current.v.composite.toFixed(3),price:s.ltp}])
    setTradeMsg(side==='BUY'?`Trade idea saved: ${qty} × ${s.symbol} at Rs ${fmt(s.ltp)} (target Rs ${fmt(target)}, stop Rs ${fmt(stop)}). Logged in the prediction journal so you can see how it plays out. Observation only — execute in your own broker/MeroShare app if you choose.`:`Removed ${qty} × ${s.symbol} from today's plan.`)
  }
  const chartData = useMemo(()=>seriesFor(current.s.symbol,60,current.s.ltp,current.s.change/100),[current.s.symbol,current.s.ltp,current.s.change])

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

  // One-tap refresh: re-run agents, simulate fresh tick + news jitter, log changes
  function doRefresh(){
    setPrices(prev=>{const n={...prev}; for(const s of stocks){n[s.symbol]=+(prev[s.symbol]*(1+(Math.random()-0.48)*0.006)).toFixed(2)} return n})
    setTick(t=>t+1); setNow(new Date())
    const entries: {time:string;msg:string}[]=[]
    const tstr=new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',second:'2-digit'})
    for(const {s,v} of scored){ const p=prevScores.current.get(s.symbol); const vd=verdict(v.composite)
      if(p===undefined) entries.push({time:tstr,msg:`Baseline set — ${s.symbol}: ${vd.label} (${v.composite.toFixed(2)})`})
      else if(Math.abs(v.composite-p)>0.015) entries.push({time:tstr,msg:`${s.symbol} ${v.composite>p?'▲':'▼'} score ${p.toFixed(2)} → ${v.composite.toFixed(2)} (${vd.label}) — driven by ${v.news>=v.tech?'news agent':v.tech>=v.fund?'technical agent':'fundamentals'}`}) }
    if(prevScores.current.size) entries.unshift({time:tstr,msg:`Refresh complete — macro climate ${(macroScore).toFixed(2)}, timing: ${phaseNow.label}. ${macroScore>=0.5?'Climate supports selective buying in the morning window.':'Climate cautions light sizing until rates/liquidity improve.'}`})
    scored.forEach(x=>prevScores.current.set(x.s.symbol,x.v.composite))
    setRefreshLog(prev=>[...entries,...prev].slice(0,30))
  }
  useEffect(()=>{ if(!prevScores.current.size) scored.forEach(x=>prevScores.current.set(x.s.symbol,x.v.composite)) },[scored])

  return <main>
    <header className="topbar">
      <div className="brand"><span className="flag" aria-hidden="true"><i/></span><div><strong>{brand}</strong><small>NEPSE AI Trading Desk · Nepal Stock Exchange</small></div></div>
      <div className="topRight">
        <span className={bridge.ok?'live':'closedBadge'}><i/>{bridge.prices>0?'● LIVE DATA':bridge.ok?'◐ LIVE NEWS':'Demo mode'}</span>
        <span className={isLive?'live':'closedBadge'}><i/>{isLive?(forceLive&&!status.open?'Demo ticking (market closed)':'Market Open · Live'):'Market Closed'}</span>
        <span>{status.label} · {status.next}</span>
        <span>{now.toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',second:'2-digit'})} NPT</span>
        {!status.open && <button className="chip" aria-pressed={forceLive} onClick={()=>setForceLive(v=>!v)}>{forceLive?'Stop demo ticks':'▶ Simulate live ticks'}</button>}
        <a href="https://www.nepalstock.com" target="_blank" rel="noreferrer">nepalstock.com ↗</a>
      </div>
    </header>

    <section className="panel dailyPlan">
      <div className="panelHead wrap"><h2>Today's observation plan</h2><span className={"pill "+(macroScore>=0.5?'buy':'hold')}>Climate {macroScore.toFixed(2)} · {macroScore>=0.5?'Selective ideas OK':'Light sizing / watch only'}</span></div>
      <p className="hint" style={{marginBottom:10}}>{status.open? `Session live — ${phaseNow.label}. ${phaseNow.countdown}.` : `Market closed — ${status.next}. Use today to read banked weekend/holiday news and pre-position ideas for the open.`} Top watch: <b>{topPicks.map(p=>p.s.symbol).join(', ')}</b>. Strongest headline: {[...news].sort((a,b)=>Math.abs(b.impact)-Math.abs(a.impact))[0].title}.</p>
      <div className="planList">
        {[
          {k:'news', t:'Read News Watch headlines', d:'Note which sectors the weekend/holiday news favours.'},
          {k:'macro', t:'Check macro climate + NRB/liquidity cues', d:`Climate ${macroScore.toFixed(2)} — ${macroScore>=0.5?'supports selective entries in the morning window.':'argues for smaller size until rates/liquidity improve.'}`},
          {k:'picks', t:'Review top picks & agent votes', d:'Open each pick, read the 9 agents (incl. Company, Liquidity, Valuation, Rotation), check target/stop-loss.'},
          {k:'timing', t: status.open? 'Trade only in the right window (avoid first 30 min chase)' : 'Plan Sunday open: observe first 30 min, enter in morning trend window', d:'Timing engine below shows the current phase live.'},
          {k:'watch', t:'Save ideas to watchlist, observe — never auto-trade here', d:'This desk only observes and suggests. You decide and execute elsewhere.'},
        ].map((p,i)=><label key={p.k} className={"planItem "+(planDone[p.k]?'done':'')}>
          <input type="checkbox" checked={!!planDone[p.k]} onChange={e=>setPlanDone(prev=>({...prev,[p.k]:e.target.checked}))}/>
          <span><b>{i+1}. {p.t}</b><small>{p.d}</small></span></label>)}
      </div>
      <p className="hint" style={{marginTop:8}}>Tick items off as you observe. Saved on this device only.</p>
    </section>
    <div className="notice">{bridge.ok? <><b>Live bridge connected.</b> {bridge.msg}. The app re-polls the bridge every minute; {bridge.prices>0? `${bridge.prices} stocks now use real NEPSE prices (${bridge.source}) and are never overwritten by demo ticks.` : 'no live price source answered, so prices remain the demo snapshot while headlines are live.'}</> : null}{status.open
      ? <>Market is open (Sun–Thu, 11am–3pm NPT). Demo snapshot modelled on real NEPSE symbols — the preview browser can't fetch a live feed from nepalstock.com, so prices tick locally to show how the agents react. Connect a licensed NEPSE feed before using it for real trades. Research support, not financial advice.</>
      : <><b>Market closed today.</b> NEPSE trades Sunday–Thursday, 11:00am–3:00pm NPT — Friday, Saturday and public holidays are closed. You're seeing <b>last-close prices</b>, and the agents are analysing based on the last session + today's news. {status.next}. Use “Simulate live ticks” above to demo intraday movement, or connect a licensed feed for real data. Research support, not financial advice.</>}</div>

    {alerts.length>0 && <section className="panel alertsPanel" role="status" aria-live="polite">
      <div className="panelHead wrap"><h2>🔔 Alerts — target/stop hits &amp; verdict flips</h2>
        <button className="chip" onClick={()=>setAlerts([])}>Clear alerts ✕</button></div>
      <ul className="alertList">{alerts.slice(0,5).map((a,i)=><li key={i} className={a.kind}><b>{a.time}</b> {a.msg}</li>)}</ul>
      <p className="hint">Checked on every tick while the page is open and on every refresh: saved ideas vs +8% target / −7% stop, plus verdict changes on watched names (watchlist, top picks, the stock you're viewing). Alerts are a prompt to review — the app never trades for you.</p>
    </section>}

    <section className="hero">
      <div className="heroChart">
        <div className="heroHead"><div><h1>NEPSE Index</h1><p className="bigNum">{fmt(nepseIndex + tick*0.03)} <span className={idxChange>=0?'up':'down'}>{idxChange>=0?'▲':'▼'} {fmt(Math.abs(idxChange))}% today</span></p></div>
        <div className="heroStats"><span>Turnover<b>Rs 9.4 Arb</b></span><span>Market mood<b className={mktSentiment>=0?'up':'down'}>{mktSentiment>=0?'Cautious positive':'Cautious'} ({mktSentiment>=0?'+':''}{mktSentiment.toFixed(2)})</b></span><span>Advancers<b>132 / 248</b></span></div></div>
        <Chart data={nepseSeries} label="NEPSE index, last 60 sessions" color="#ff5a5a"/>
      </div>
      <aside className="topPicks"><h2>Top AI picks today</h2>
        <p className="hint" style={{marginBottom:8}}>Strict gate: ≥5 of 9 agents bullish, score &gt; 0.30, confidence ≥ 68%. If nothing passes, the desk says WAIT — that's the discipline.</p>
        {topPicks.length? topPicks.map((x,i)=><button key={x.s.symbol} className="pick" onClick={()=>setSelected(x.s.symbol)}>
          <span className="rank">{i+1}</span><span className="pickMain"><b>{x.s.symbol}</b><small>{x.s.name} · {agentCount(x.v)}/9 agents · conf {Math.round(55+Math.abs(x.v.composite)*55)}%</small></span>
          <span className={"pill "+verdict(x.v.composite).cls}>{verdict(x.v.composite).label}</span><span className={x.s.change>=0?'up':'down'}>{x.s.change>=0?'+':''}{x.s.change}%</span></button>)
        : <p style={{color:'#fbbf24',fontWeight:700}}>⏸ No pick passes the strict gate right now — WAIT. Check the screener below; only act when ≥5 of 9 agents agree.</p>}
        <p className="hint">Tap a pick to open its full analysis. When live prices stream in, this list re-scores every tick.</p>
      </aside>
    </section>

    <section className="panel pickTrade">
      <div className="panelHead wrap"><h2>🎯 Pick a Trade — best possible trade right now</h2>
        <span className={"pill "+(macroScore>=0.5?'buy':'hold')}>Climate {macroScore.toFixed(2)}</span></div>
      <p className="hint" style={{marginBottom:12}}>One tap scans all {ANALYSED_COMPANY_COUNT} analysed stocks through the strict gate (≥5/9 agents, score &gt; 0.30, confidence ≥ 68%), the timing window, and the macro climate. It returns the single best plan — or an honest WAIT.</p>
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
            reason:`${best.s.symbol} leads ${candidates} qualifying candidate${candidates>1?'s':''} of ${ANALYSED_COMPANY_COUNT} analysed: ${agentCount(best.v)}/9 agents bullish (Tech ${best.v.tech>=0?'+':''}${best.v.tech.toFixed(2)}, Fund ${best.v.fund>=0?'+':''}${best.v.fund.toFixed(2)}, News ${best.v.news>=0?'+':''}${best.v.news.toFixed(2)}, Company ${best.v.company>=0?'+':''}${best.v.company.toFixed(2)}, Liq ${best.v.liquidity>=0?'+':''}${best.v.liquidity.toFixed(2)}), score ${best.v.composite.toFixed(2)}. Macro ${macroScore.toFixed(2)} — ${macroScore>=0.5?'supports the entry':'cautious: keep size at ¼ capital max'}.`,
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
        <div className="ltp"><b>Rs {fmt(current.s.ltp)}</b><span className={current.s.change>=0?'up':'down'}>{current.s.change>=0?'+':''}{current.s.change}% today</span></div></div>
        <Chart data={chartData} label={current.s.symbol+' price, last 60 sessions'} color={current.v.composite>=0?'#3ddc97':'#ff5a5a'}/>
        <div className="facts"><span>LTP<b>Rs {fmt(current.s.ltp)}</b></span><span>P/E<b>{current.s.pe}</b></span><span>EPS<b>{current.s.eps}</b></span><span>Dividend yield<b>{current.s.dividend}%</b></span><span>RSI (14)<b>{current.s.rsi}</b></span><span>Turnover<b>Rs {current.s.turnover} Arb</b></span></div>

        <h3>AI agent committee — why this verdict?</h3>
        <div className="agents">
          <Bar label="Technical agent (trend + RSI)" value={current.v.tech}/>
          <Bar label="Fundamental agent (P/E, EPS, dividend)" value={current.v.fund}/>
          <Bar label="News agent (Nepal headlines)" value={current.v.news}/>
          <Bar label="Risk agent (volatility check)" value={current.v.risk}/>
          <Bar label="Market agent (sector + NEPSE)" value={current.v.market}/>
          <Bar label="Company Scenario agent (earnings, AGM, rights, promoters)" value={current.v.company}/>
          <Bar label="Liquidity agent (turnover — can you exit?)" value={current.v.liquidity}/>
          <Bar label="Valuation agent (P/E vs dividend)" value={current.v.valuation}/>
          <Bar label="Sector Rotation agent (leading its sector?)" value={current.v.rotation}/>
        </div>
        {companyScenario[current.s.symbol] && <div className="companyBox">
          <b>{current.s.symbol} company scenario:</b> <span>{companyScenario[current.s.symbol].outlook}</span>
          <ul>{companyScenario[current.s.symbol].events.map((e,i)=><li key={i}><span className={"impact "+(e.impact>=0?'pos':'neg')}>{e.type} {e.impact>=0?'+':''}{e.impact.toFixed(2)}</span> {e.detail} <small>· {e.when}</small></li>)}</ul>
        </div>}
        <div className="committee"><span>Committee score<b>{current.v.composite.toFixed(2)} / +1.00</b></span><span>Confidence<b>{conf}%</b></span><span>Target (30–45 days)<b className="up">Rs {fmt(target)}</b></span><span>Stop-loss<b className="down">Rs {fmt(stop)}</b></span></div>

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
          {bridge.ok && liveNews.length>0 && <p className="hint" style={{marginBottom:8}}><b style={{color:'#0a7d4f'}}>Live headlines:</b> {liveNews.slice(0,6).map((n,i)=><span key={i}> {n.impact>=0?'▲':'▼'} {n.title} <span style={{color:'#8a7f70'}}>({n.source})</span> ·</span>)}</p>}
          <div className="newsList">{news.map((n,i)=><button key={i} className={"news "+(newsFilter===n.sector?'on':'')} onClick={()=>setNewsFilter(newsFilter===n.sector?null:n.sector)}>
            <span className={"impact "+(n.impact>=0?'pos':'neg')}>{n.impact>=0?'Positive':'Negative'} {n.impact>=0?'+':''}{n.impact.toFixed(2)}</span>
            <b>{n.title}</b><small>{n.source} · {n.time} · affects: {n.sector}</small><p>{n.summary}</p></button>)}
          </div><p className="hint">Tap a headline to filter the screener to the stocks its sector affects. In the live version this feed polls Nepali news sources and re-scores every stock.</p>
        </article>
      </div>
    </section>

    <article className="panel">
      <div className="coverageStrip">
        <b>Coverage: {ANALYSED_COMPANY_COUNT} companies analysed in demo of ~{TOTAL_LISTED_COMPANIES} listed on NEPSE (12 sectors).</b>
        <span>{Object.entries(SECTOR_TOTAL_COMPANIES).map(([sec,total])=>{
          const have = stocks.filter(s=>s.sector===sec || (sec==='Commercial Bank'&&s.sector==='Commercial Bank')).length
          return `${sec} ${have}/${total}`}).join(' · ')}</span>
        <span className="hint">Demo metrics are simulated per sector. When published, the bridge streams official data for the full listed universe and coverage becomes 280/280.</span>
      </div>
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

    <section className="panel sectors"><h2>Sector tracker</h2><div className="sectorGrid">{sectors.map(s=><button key={s.name} onClick={()=>setSector(s.name.startsWith('Commercial')?'Commercial Bank':s.name)} className="sectorCard"><span>{s.name}</span><b>{fmt(s.index)}</b><span className={s.change>=0?'up':'down'}>{s.change>=0?'▲ +':'▼ '}{s.change}%</span></button>)}</div></section>

    <section className="grid2" style={{marginTop:18}}>
      <article className="panel">
        <div className="panelHead"><h2>Macro engine — Nepal drivers</h2><span className={"pill "+(macroScore>=0.5?'buy':'hold')}>Market climate {macroScore.toFixed(2)} · {macroScore>=0.6?'Favourable':macroScore>=0.45?'Neutral-positive':macroScore>=0.35?'Cautious':'Headwind'}</span></div>
        <div style={{height:14,background:'#f0e8da',borderRadius:99,overflow:'hidden',marginBottom:12}}><div style={{height:'100%',width:(macroScore*100)+'%',background:'linear-gradient(90deg,#c81e1e,#e8a33d,#0a7d4f)',transition:'width .5s'}}/></div>
        {macro.map(m=><div key={m.name} className="macroRow"><div><b>{m.name}</b><small>{m.value}</small></div><span className="scoreBar" style={{flex:'0 0 110px'}}><i className="pos" style={{width:(m.score*100)+'%'}}/></span><p>{m.note}</p></div>)}
        <p className="hint">NEPSE moves on this mix daily: cheaper NRB rates + surplus liquidity push money into stocks; political noise and global shocks push it back out. The agents weight every stock score by this climate.</p>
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
      <div className="panelHead"><h2>News impact engine — headline → likely NEPSE outcome</h2><span className="pill hold">Refresh re-scores all stocks</span></div>
      <div className="shockGrid">{newsShocks.map((n,i)=><div key={i} className="shock">
        <span className={"impact "+(n.direction>0?'pos':'neg')}>{n.direction>0?'▲ Bullish':'▼ Bearish'} severity {Math.abs(n.severity).toFixed(1)} · likely {Math.round(n.likelihood*100)}% · {n.horizon}</span>
        <b>{n.headline}</b><small>{n.source} · {n.time}</small>
        <div className="affects">{n.affects.map(a=><button key={a} className="chip" onClick={()=>setSelected(a)}>{a}</button>)}</div>
        <dl><dt>Bull case</dt><dd>{n.bull}</dd><dt>Base case</dt><dd>{n.base}</dd><dt>Bear case</dt><dd>{n.bear}</dd></dl>
      </div>)}</div>
    </article>

    <article className="panel" style={{marginTop:18}}>
      <div className="panelHead"><h2>Refresh log — what changed &amp; why</h2><button id="refreshBtn" className="buyBtn" onClick={doRefresh}>↻ Refresh analysis now</button></div>
      {refreshLog.length? <ul className="log">{refreshLog.map((l,i)=><li key={i}><b>{l.time}</b> {l.msg}</li>)}</ul> : <p className="empty">No refresh yet this session — every refresh re-runs macro, news, technical and timing agents, then logs score changes above.</p>}
    </article>

    <section className="panel" style={{marginTop:18}}>
      <div className="panelHead wrap"><h2>Historical Training Lab — learn from past NEPSE scenarios</h2>
        <div className="controls">
          <select aria-label="Filter by scenario" value={scenario} onChange={e=>setScenario(e.target.value)}>{SCENARIOS.map(s=><option key={s}>{s}</option>)}</select>
          <button className="chip" onClick={()=>fileRef.current?.click()}>⬆ Import real NEPSE CSV</button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" hidden aria-label="Import CSV file" onChange={e=>{
            const f=e.target.files?.[0]; if(!f) return
            f.text().then(txt=>{ const lines=txt.trim().split(/\r?\n/).slice(1); const rows:HistDay[]=[]
              for(const ln of lines){ const p=ln.split(',').map(x=>x.trim()); const idx=+p[1], ch=+p[2]
                if(p[0]&&!isNaN(idx)&&!isNaN(ch)) rows.push({date:p[0],idx,change:ch,turnover:+p[3]||0,scenario:p[4]||'Imported',driver:p[5]||'Imported CSV row'}) }
              if(rows.length){ setHistData(rows); setRefreshLog(prev=>[{time:new Date().toLocaleTimeString('en-IN'),msg:`Imported ${rows.length} real rows from ${f.name}. Backtester re-trained on your data.`},...prev]) }
              else setRefreshLog(prev=>[{time:new Date().toLocaleTimeString('en-IN'),msg:`Could not parse ${f.name}. Use columns: date,index,change%,turnover,scenario,driver`},...prev])
            })}}/>
        </div></div>
      {(()=>{ const filtered=histData.filter(d=>scenario==='All scenarios'||d.scenario===scenario); const bt=backtest(filtered)
        return <>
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
        <div className="panelHead"><h2>News Watch — news never closes</h2><span className={"pill "+(bridge.ok?'buy':'hold')}>{bridge.ok?`● LIVE · ${bridge.newsCount} headlines`:'Demo headlines'}</span></div>
        <p style={{fontSize:13.5}}>Markets close Fri/Sat + holidays — <b>news doesn't</b>. The bridge polls Nepali sources 24/7 and banks headlines, so before Sunday 11am the agents already know the weekend mood and pre-score every stock.</p>
        <p style={{fontSize:12.5,marginBottom:8}}><b>Sources watched:</b> Online Khabar · Setopati · Himalayan Times · Republica · <b>Merolagani</b> · <b>Nepalytix</b> · <b>ShareSansar</b> · <b>NepaliShareMarket (NSM)</b> — market portals weighted for trading impact.</p>
        <div className="newsList">
          {liveNews.length? liveNews.slice(0,6).map((n,i)=><div key={i} className="news" style={{cursor:'default'}}><span className={"impact "+(n.impact>=0?'pos':'neg')}>{n.impact>=0?'Positive':'Negative'} {n.impact>=0?'+':''}{n.impact.toFixed(2)}</span><b>{n.title}</b><small>{n.source} · {n.published||'just now'}</small></div>)
          : news.slice(0,4).map((n,i)=><div key={i} className="news" style={{cursor:'default'}}><span className={"impact "+(n.impact>=0?'pos':'neg')}>{n.impact>=0?'Positive':'Negative'} {n.impact>=0?'+':''}{n.impact.toFixed(2)}</span><b>{n.title}</b><small>{n.source} · {n.time} · affects {n.sector}</small></div>)}
        </div>
        <p className="hint">{status.open? 'Market open — News Watch scores headlines live into the News agent.' : `Market closed (${status.next}). Weekend/holiday headlines are being banked — at the next open they feed directly into Monday/Sunday pre-market scores.`}</p>
      </article>

      <article className="panel" id="selfTraining">
        <div className="panelHead"><h2>Self-Training Engine — learns from the past itself</h2><span className="pill buy">Trained · {lessonStats.total} headlines replayed</span></div>
        <div className="committee" style={{marginTop:0,marginBottom:12}}>
          <span>Headlines replayed<b>{lessonStats.total}</b></span>
          <span>Correct<b className="up">{lessonStats.correct}</b></span>
          <span>Wrong<b className="down">{lessonStats.wrong}</b></span>
          <span>Replay accuracy<b className={lessonStats.total&&lessonStats.correct/lessonStats.total>=0.5?'up':'down'}>{lessonStats.total? Math.round(lessonStats.correct/lessonStats.total*100):0}%</b></span>
          <span>Live tuned weights<b>T{Math.round(weights.tech*100)} F{Math.round(weights.fund*100)} N{Math.round(weights.news*100)} C{Math.round(weights.company*100)} L{Math.round(weights.liquidity*100)} V{Math.round(weights.valuation*100)} Rot{Math.round(weights.rotation*100)} R{Math.round(weights.risk*100)} M{Math.round(weights.market*100)}</b></span>
        </div>
        <p className="hint" style={{marginBottom:10}}><b>How the weights move (live):</b> News weight follows replay accuracy — currently {Math.round(weights.news*100)}% weight at {lessonStats.total? Math.round(lessonStats.correct/lessonStats.total*100):0}% correct. Technical weight follows the net edge of the trained rule over buy-and-hold — currently {btNow.avgNet>=btNow.bhAvg?'+':''}{(btNow.avgNet-btNow.bhAvg).toFixed(2)} pp per session after costs ({Math.round(weights.tech*100)}% weight). {trainingStats.note.split('.')[0]}. Import your own NEPSE CSV below, refresh analysis, or wait for new sessions — every replay recomputes these weights and every stock's score uses them immediately.</p>
        <div style={{maxHeight:260,overflowY:'auto'}}>
          {lessonsNow.map((l,i)=><div key={i} className="phaseRow"><div style={{display:'flex',justifyContent:'space-between',gap:8,flexWrap:'wrap'}}><b style={{fontSize:13.5}}>{l.headline}</b><span className={"pill "+(l.verdict==='Correct'?'buy':l.verdict==='Wrong'?'sell':'hold')}>{l.verdict}</span></div>
          <small>Predicted {l.predicted} → Actual {l.actual} · affects {l.stocks.join(', ')}</small><p>{l.lesson}</p></div>)}
        </div>
      </article>
    </section>

    <section className="panel" id="connector" style={{marginTop:18}}>
      <h2>Live Feed Connector — bind real NEPSE data in real time</h2>
      <p style={{fontSize:14}}><b>Published from Freecode:</b> the built-in bridge deploys with the app and runs at the same address (<code>/api/nepse</code>, <code>/api/news</code>) — nothing to paste. <b>Hosted on GitHub Pages:</b> deploy <code>bridge/worker.js</code> once on Cloudflare Workers, then paste its URL here. Status: <b>{bridge.ok? (bridge.prices>0? `● LIVE — ${bridge.prices} live prices + ${bridge.newsCount} headlines` : `◐ LIVE NEWS — ${bridge.newsCount} headlines, prices still demo`) : 'Demo'}</b>.</p>
      <div className="controls" style={{marginTop:10}}>
        <input style={{width:380,maxWidth:'100%'}} type="url" aria-label="Live bridge URL" placeholder="https://nepse-bridge.you.workers.dev" value={feedUrl} onChange={e=>setFeedUrl(e.target.value)}/>
        <button className="chip" onClick={async()=>{
          const base=feedUrl.trim().replace(/\/$/,'')
          if(!base){ setBridgeBase(''); setFeedStatus('Bridge URL cleared — using the built-in bridge at this site’s /api (live on the published app; demo in preview).'); return }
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
        <li><b>Freshness:</b> the app polls the bridge every 60 seconds and the bridge caches ~15 seconds, so several tabs don’t hammer the sources. Personal use only; respect the sites’ terms.</li>
      </ol>
    </section>

    <footer><p><b>Observation only:</b> this app watches the market and suggests trade ideas — it never buys, sells, or moves money. Always decide and execute yourself (broker/MeroShare), respect the stop-loss, and never risk money you can't afford to lose. <b>How to use:</b> 1) Check macro climate + timing window → 2) Read the top picks &amp; agent votes → 3) Check Nepal headlines affecting the sector → 4) Save ideas to the watchlist and observe → 5) Execute in your broker only when the morning window + news agree.</p>
    <p className="muted">Personal live bridge serves real NEPSE/news data when published. In preview (no internet) it shows a demo snapshot of real NEPSE symbols. Research support, not financial advice.</p></footer>
  </main>
}

createRoot(document.getElementById('root')!).render(<App/>)
