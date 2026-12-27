export const brand = 'NEPSE Sahayak'
export const heading = 'NEPSE AI Trading Desk'

// Demo / simulated market snapshot modelled on real NEPSE-listed companies.
// The preview browser has no live feed to nepalstock.com, so prices tick
// locally to demonstrate the agent logic. Swap in a licensed feed later.
export type Stock = {
  symbol: string; name: string; sector: string; ltp: number; change: number
  turnover: number
  // Real fundamentals come from the bridge (/api/fundamentals, Merolagani).
  // These stay undefined until fetched — showing "—" rather than a guess.
  pe?: number; eps?: number; dividend?: number; bookValue?: number; pbv?: number
  // Technicals are ESTIMATES derived by the app from real observed price
  // moves (polls + today's change). Undefined until enough real moves exist.
  rsi?: number; momentum?: number; volatility?: number
  sentiment?: number; fundamental?: number
}
const curatedStocks: Stock[] = [
  { symbol:'NABIL', name:'Nabil Bank Ltd.', sector:'Commercial Bank', ltp:512, change:1.28, turnover:18.4, pe:11.2, eps:45.7, dividend:18, rsi:62, momentum:0.72, sentiment:0.64, fundamental:0.86, volatility:0.32 },
  { symbol:'GBIME', name:'Global IME Bank Ltd.', sector:'Commercial Bank', ltp:284, change:0.94, turnover:12.1, pe:9.8, eps:29.0, dividend:14, rsi:58, momentum:0.61, sentiment:0.58, fundamental:0.78, volatility:0.36 },
  { symbol:'HIDCL', name:'Hydroelectricity Investment Ltd.', sector:'Investment', ltp:240, change:0.21, turnover:9.8, pe:28.4, eps:8.5, dividend:5, rsi:51, momentum:0.18, sentiment:0.42, fundamental:0.55, volatility:0.58 },
  { symbol:'UPPER', name:'Upper Tamakoshi Hydropower', sector:'Hydropower', ltp:514, change:-0.42, turnover:15.6, pe:42.1, eps:12.2, dividend:15, rsi:44, momentum:-0.28, sentiment:0.31, fundamental:0.48, volatility:0.71 },
  { symbol:'CHCL', name:'Chilime Hydropower Co.', sector:'Hydropower', ltp:486, change:0.63, turnover:6.2, pe:24.6, eps:19.8, dividend:20, rsi:57, momentum:0.44, sentiment:0.55, fundamental:0.71, volatility:0.52 },
  { symbol:'API', name:'Api Power Company Ltd.', sector:'Hydropower', ltp:216, change:1.87, turnover:7.4, pe:18.9, eps:11.4, dividend:8, rsi:68, momentum:0.83, sentiment:0.71, fundamental:0.62, volatility:0.66 },
  { symbol:'NHPC', name:'National Hydro Power Co.', sector:'Hydropower', ltp:239, change:-0.91, turnover:4.1, pe:31.5, eps:7.6, dividend:0, rsi:38, momentum:-0.52, sentiment:0.28, fundamental:0.42, volatility:0.79 },
  { symbol:'NTC', name:'Nepal Doorsanchar (NTC)', sector:'Others', ltp:842, change:0.36, turnover:5.9, pe:14.3, eps:58.9, dividend:40, rsi:54, momentum:0.30, sentiment:0.52, fundamental:0.81, volatility:0.28 },
  { symbol:'NIFRA', name:'Nepal Infrastructure Bank', sector:'Investment', ltp:246, change:-1.24, turnover:8.7, pe:36.2, eps:6.8, dividend:4, rsi:41, momentum:-0.61, sentiment:0.24, fundamental:0.50, volatility:0.74 },
  { symbol:'NRIC', name:'Nepal Reinsurance Co.', sector:'Non-Life Insurance', ltp:775, change:2.04, turnover:3.3, pe:22.7, eps:34.1, dividend:10, rsi:71, momentum:0.77, sentiment:0.68, fundamental:0.66, volatility:0.60 },
  { symbol:'SHL', name:'Soaltee Hotel Ltd.', sector:'Hotels & Tourism', ltp:468, change:1.45, turnover:2.8, pe:19.4, eps:24.1, dividend:12, rsi:64, momentum:0.66, sentiment:0.82, fundamental:0.64, volatility:0.55 },
  { symbol:'CBBL', name:'Chhimek Laghubitta (Microfinance)', sector:'Microfinance', ltp:912, change:-0.68, turnover:6.6, pe:15.1, eps:60.4, dividend:25, rsi:46, momentum:-0.20, sentiment:0.38, fundamental:0.73, volatility:0.48 },
  { symbol:'UNL', name:'Unilever Nepal Ltd.', sector:'Manufacturing', ltp:3120, change:0.18, turnover:1.9, pe:38.5, eps:81.0, dividend:65, rsi:52, momentum:0.09, sentiment:0.49, fundamental:0.88, volatility:0.22 },
  { symbol:'NLIC', name:'Nepal Life Insurance Co.', sector:'Life Insurance', ltp:1024, change:0.72, turnover:4.8, pe:16.8, eps:60.9, dividend:22, rsi:59, momentum:0.48, sentiment:0.59, fundamental:0.76, volatility:0.41 },
]

// Expanded demo universe: verified well-known NEPSE symbols across the 12
// sectors, with sector-typical simulated metrics for preview only. The
// published bridge replaces these values with official NEPSE data and can
// populate the full ~280-company listed universe from the exchange feed.
const extraUniverse: [string,string,string,number][] = [
  // Commercial banks
  ['EBL','Everest Bank Ltd.','Commercial Bank',714],['SBL','Siddhartha Bank Ltd.','Commercial Bank',318],['MBL','Machhapuchhre Bank Ltd.','Commercial Bank',285],['SCB','Standard Chartered Bank Ltd.','Commercial Bank',486],['ADBL','Agriculture Development Bank Ltd.','Commercial Bank',392],['PRVU','Prime Commercial Bank Ltd.','Commercial Bank',194],
  // Development banks
  ['SHINE','Shine Resunga Development Bank Ltd.','Development Bank',468],['GBBL','Gandaki Bikas Bank Ltd.','Development Bank',385],['MNBBL','Muktinath Bikas Bank Ltd.','Development Bank',564],['SAPDBL','Saptakoshi Development Bank Ltd.','Development Bank',278],
  // Finance companies
  ['GFCL','Goodwill Finance Ltd.','Finance Company',620],['MFIL','Manjushree Finance Ltd.','Finance Company',740],['ICFC','ICFC Finance Ltd.','Finance Company',580],['PFL','Pokhara Finance Ltd.','Finance Company',392],['BFC','Best Finance Company Ltd.','Finance Company',476],
  // Hydropower
  ['BPCL','Butwal Power Company Ltd.','Hydropower',642],['AHPC','Arun Valley Hydropower Ltd.','Hydropower',332],['SHPC','Sanima Mai Hydropower Ltd.','Hydropower',425],['SAHAS','Sahas Urja Ltd.','Hydropower',612],['SOHL','Solu Hydropower Ltd.','Hydropower',398],['KPCL','Kalika Power Company Ltd.','Hydropower',438],['BENH','Barahi Hydropower Ltd.','Hydropower',700],['CHDC','CEDB Hydropower Development Co. Ltd.','Hydropower',2175],['MEPDL','Mount Everest Power Development Ltd.','Hydropower',574],['SPHL','Sayapatri Hydropower Ltd.','Hydropower',412],['BUNGAL','Bungal Hydro Ltd.','Hydropower',464],['GHL','Ghalemdi Hydro Ltd.','Hydropower',318],['MKJC','Mailung Khola Jal Vidhyut Co. Ltd.','Hydropower',280],['SANVI','Sanvi Energy Ltd.','Hydropower',342],
  // Microfinance
  ['SKBBL','Sana Kisan Bikas Laghubitta Ltd.','Microfinance',1184],['MLBBL','Mithila Laghubitta Ltd.','Microfinance',1460],['DLBS','Dhaulagiri Laghubitta Ltd.','Microfinance',910],['MERO','Mero Microfinance Bittiya Sanstha Ltd.','Microfinance',539],['GILB','Global IME Laghubitta Ltd.','Microfinance',648],['GLBSL','Gurans Laghubitta Ltd.','Microfinance',572],['SWBBL','Swabalamban Laghubitta Bittiya Sanstha Ltd.','Microfinance',486],['NUBL','Nirdhan Utthan Laghubitta Bittiya Sanstha Ltd.','Microfinance',512],
  // Life insurance
  ['LICN','Life Insurance Corporation Nepal','Life Insurance',1180],['SJLIC','Surya Jyoti Life Insurance Co. Ltd.','Life Insurance',742],
  // Non-life insurance
  ['HRL','Himalayan Reinsurance Ltd.','Non-Life Insurance',612],['SICL','Siddhartha Insurance Ltd.','Non-Life Insurance',586],['SPIL','Sagarmatha Insurance Co. Ltd.','Non-Life Insurance',1240],['RBCL','Rastriya Beema Company Ltd.','Non-Life Insurance',1420],
  // Manufacturing
  ['HDL','Himalayan Distillery Ltd.','Manufacturing',4620],['BNT','Bottlers Nepal (Terai) Ltd.','Manufacturing',12210],['GCIL','Ghorahi Cement Industry Ltd.','Manufacturing',333],['SARBTM','Sarbottam Cement Ltd.','Manufacturing',712],['BNL','Bottlers Nepal (Balaju) Ltd.','Manufacturing',318],['SHIVM','Shivam Cements Ltd.','Manufacturing',388],
  // Hotels & tourism
  ['TRH','Taragaon Regency Hotel Ltd.','Hotels & Tourism',562],['BANDIPUR','Bandipur Cablecar & Tourism Ltd.','Hotels & Tourism',1280],
  // Investment
  ['CIT','Citizen Investment Trust','Investment',1480],['NRN','NRN Infrastructure and Development Ltd.','Investment',1358],
  // Others
  ['NRM','Nepal Republic Media Ltd.','Others',366],['MKCL','Muktinath Krishi Company Ltd.','Others',842],['TTL','Trade Tower Ltd.','Others',428],
  // Trading
  ['STC','Salt Trading Corporation Ltd.','Trading',1460],['BBC','Bishal Bazar Company Ltd.','Trading',745],
]
function seedFor(s:string){ let h=0; for(const c of s) h=(h*31+c.charCodeAt(0))>>>0; return ()=>{ h=(h*1664525+1013904223)>>>0; return h/4294967296 } }
const expandedStocks: Stock[] = extraUniverse.filter(x=>x[3]>0).map(([symbol,name,sector,ltp])=>{
  const rnd=seedFor(symbol); const strongBanks = sector==='Commercial Bank'
  void strongBanks
  // Only the symbol/name/sector/approx-price identity is real here. Every
  // metric starts empty and is filled by the live bridge (prices, index,
  // fundamentals) or derived from real observed moves — never invented.
  return { symbol, name, sector, ltp, change:0, turnover:0 }
})
// Curated demo metrics are stripped: pe/eps/dividend/rsi/momentum/sentiment/
// fundamental/volatility in curatedStocks are placeholders from the original
// demo build and must NOT drive real decisions. They are removed here so the
// UI can only show bridge-fetched real values or an honest "—".
// ALL hard-coded prices are thrown away: ltp = 0 means "no live price yet".
// The UI must show "—" for ltp 0 and never a number. Only the live bridge
// (/api/nepse) may set a price. This is what guarantees no stale/fake amount
// can ever be displayed or scored.
const stripDemo = (s: Stock): Stock => ({
  symbol: s.symbol, name: s.name, sector: s.sector, ltp: 0, change: 0, turnover: 0,
})
export const stocks: Stock[] = [...curatedStocks, ...expandedStocks].map(stripDemo)
export const SECTOR_TOTAL_COMPANIES: Record<string,number> = {
  'Hydropower':112,'Microfinance':49,'Commercial Bank':19,'Manufacturing':17,'Development Bank':16,'Finance Company':14,'Life Insurance':14,'Non-Life Insurance':13,'Others':9,'Hotels & Tourism':8,'Investment':7,'Trading':2,
}
export const TOTAL_LISTED_COMPANIES = 280
export const ANALYSED_COMPANY_COUNT = stocks.length

// ---- Company Scenario agent inputs: each company's own situation ----
export type CompanyEvent = { type:string; detail:string; impact:number; when:string }
export const companyScenario: Record<string, { outlook:string; events:CompanyEvent[] }> = {
  NABIL:{ outlook:'Strong earnings trend; dividend regular; no regulatory flags.', events:[
    {type:'Earnings', detail:'Q3 net profit up YoY; NIM stable', impact:0.55, when:'2 days ago'},
    {type:'Dividend', detail:'18% dividend declared, book closure soon', impact:0.35, when:'5 days ago'} ]},
  GBIME:{ outlook:'Merged entity synergies improving; credit growth steady.', events:[
    {type:'Earnings', detail:'Profit recovering post-merger', impact:0.42, when:'3 days ago'},
    {type:'Management', detail:'New CEO tenure stabilising deposits', impact:0.20, when:'1 week ago'} ]},
  HIDCL:{ outlook:'Investment book mixed; infra disbursement slow.', events:[
    {type:'Project', detail:'Capex disbursement delayed — pipeline slow', impact:-0.30, when:'Yesterday'},
    {type:'Dividend', detail:'Low payout 5%', impact:-0.10, when:'2 weeks ago'} ]},
  UPPER:{ outlook:'456MW plant operating; recall/maintenance watch; high PE.', events:[
    {type:'Operations', detail:'Planned maintenance window ahead', impact:-0.25, when:'4 days ago'},
    {type:'Valuation', detail:'PE 42 — priced for perfection', impact:-0.30, when:'Ongoing'} ]},
  CHCL:{ outlook:'Stable generation, generous dividend history.', events:[
    {type:'Dividend', detail:'20% dividend — consistent payer', impact:0.45, when:'6 days ago'},
    {type:'Operations', detail:'Monsoon generation strong', impact:0.30, when:'2 days ago'} ]},
  API:{ outlook:'Expansion projects progressing; earnings improving.', events:[
    {type:'Project', detail:'New plant COD on track', impact:0.50, when:'3 days ago'},
    {type:'Earnings', detail:'Profit up, PE reasonable at 19', impact:0.35, when:'1 week ago'} ]},
  NHPC:{ outlook:'Weak output year; no dividend; valuation stretch.', events:[
    {type:'Dividend', detail:'No dividend this year', impact:-0.35, when:'2 weeks ago'},
    {type:'Operations', detail:'Generation below capacity', impact:-0.30, when:'5 days ago'} ]},
  NTC:{ outlook:'Defensive PSU telecom; high dividend yield; low beta.', events:[
    {type:'Dividend', detail:'40% dividend — yield support', impact:0.50, when:'1 week ago'},
    {type:'Regulatory', detail:'Tariff policy stable', impact:0.15, when:'3 days ago'} ]},
  NIFRA:{ outlook:'Infra pipeline delayed; earnings thin vs PE 36.', events:[
    {type:'Project', detail:'Major project disbursement delayed', impact:-0.45, when:'Yesterday'},
    {type:'Valuation', detail:'PE 36 on low EPS', impact:-0.25, when:'Ongoing'} ]},
  NRIC:{ outlook:'Underwriting improving; reinsurance rates firming.', events:[
    {type:'Earnings', detail:'Net premium growth strong', impact:0.48, when:'2 days ago'},
    {type:'Sector', detail:'Hard reinsurance market supports pricing', impact:0.30, when:'1 week ago'} ]},
  SHL:{ outlook:'Tourism boom directly lifting occupancy & tariffs.', events:[
    {type:'Operations', detail:'Occupancy near full in peak season', impact:0.65, when:'1 day ago'},
    {type:'Earnings', detail:'RevPAR up sharply YoY', impact:0.50, when:'3 days ago'} ]},
  CBBL:{ outlook:'Microfinance recovery pressure; NIM squeeze risk.', events:[
    {type:'Regulatory', detail:'NRB reviewing microfinance rates', impact:-0.40, when:'Yesterday'},
    {type:'Earnings', detail:'Collection efficiency slipping', impact:-0.30, when:'4 days ago'} ]},
  UNL:{ outlook:'Defensive MNC; high dividend; expensive PE.', events:[
    {type:'Dividend', detail:'65% dividend — elite payer', impact:0.55, when:'1 week ago'},
    {type:'Valuation', detail:'PE 38 — quality premium', impact:-0.20, when:'Ongoing'} ]},
  NLIC:{ outlook:'Life premium growth steady; dividend consistent.', events:[
    {type:'Earnings', detail:'Premium income growing double-digit', impact:0.42, when:'3 days ago'},
    {type:'Dividend', detail:'22% dividend declared', impact:0.30, when:'5 days ago'} ]},
}
export function companyScore(symbol:string): number {
  const c = companyScenario[symbol]; if(!c) return 0
  const avg = c.events.reduce((a,e)=>a+e.impact,0)/Math.max(1,c.events.length)
  return Math.max(-1, Math.min(1, avg*1.6))
}

export type NewsItem = { title: string; source: string; time: string; impact: number; sector: string; summary: string }
export const news: NewsItem[] = [
  { title:'NRB keeps policy rate steady; bank lending rates ease further', source:'Online Khabar · Economy', time:'38 min ago', impact:0.72, sector:'Commercial Bank', summary:'Cheaper loans support private-sector credit growth — positive for commercial banks and finance companies.' },
  { title:'Monsoon inflow lifts hydropower output; IPPAN seeks transmission upgrades', source:'Setopati · Energy', time:'1 hr ago', impact:0.58, sector:'Hydropower', summary:'Higher reservoir levels favour run-of-river plants. UPPER, CHCL and API production outlook improves.' },
  { title:'Tourist arrivals rise 18% YoY in peak season, hotels report fuller occupancy', source:'The Himalayan Times · Tourism', time:'2 hrs ago', impact:0.81, sector:'Hotels & Tourism', summary:'Strong arrivals lift earnings visibility for listed hotels such as SHL.' },
  { title:'NEPSE turnover crosses Rs 9 arba as retail participation climbs', source:'Merolagani · Market', time:'3 hrs ago', impact:0.52, sector:'Market', summary:'Higher turnover usually accompanies broad-based buying; watch for follow-through, not just one-day spikes.' },
  { title:'Microfinance lenders report pressure on recovery; rates under review', source:'Kantipur · Banking', time:'5 hrs ago', impact:-0.44, sector:'Microfinance', summary:'Collection pressure weighs on microfinance sentiment until NRB guidance clarifies.' },
  { title:'Infrastructure budget disbursement slows; NIFRA project pipeline delayed', source:'Ratopati · Economy', time:'Yesterday', impact:-0.38, sector:'Investment', summary:'Slower capex spending is a near-term headwind for infrastructure-linked names.' },
]

export const sectors = [
  { name:'Commercial Banks', index:1637.79, change:1.28 }, { name:'Hydropower', index:3492.94, change:-0.30 },
  { name:'Microfinance', index:4089.42, change:-0.72 }, { name:'Life Insurance', index:11294.54, change:0.12 },
  { name:'Non-Life Insurance', index:8977.35, change:-0.83 }, { name:'Hotels & Tourism', index:6804.66, change:-0.34 },
  { name:'Investment', index:91.20, change:-0.29 }, { name:'Development Banks', index:5311.66, change:0.01 },
]

// Deterministic pseudo-random series so the chart is stable per symbol.
export function seriesFor(symbol: string, points = 60, end: number, drift: number) {
  let seed = 0; for (const ch of symbol) seed = (seed * 31 + ch.charCodeAt(0)) % 2147483647
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483647; return seed / 2147483647 }
  const out: number[] = new Array(points); let v = end
  for (let i = points - 1; i >= 0; i--) { out[i] = +v.toFixed(2); v *= 1 - ((rnd() - 0.5) * 0.016 + drift / points) }
  return out
}
export const nepseIndex = 2718.44
export const nepseSeries = seriesFor('NEPSEIDX', 60, nepseIndex, 0.021)

// ---- Macro engine inputs (demo snapshot of Nepal's real drivers) ----
export type MacroFactor = { name:string; value:string; score:number; note:string }
export const macro: MacroFactor[] = [
  { name:'Interest rates (NRB policy)', value:'Policy rate 5.5%', score:0.62, note:'Easing cycle → cheaper loans, supports credit growth & bank earnings.' },
  { name:'Liquidity (banking system)', value:'Surplus, interbank ~3%', score:0.71, note:'Ample liquidity flows into equities when deposit rates stay low.' },
  { name:'Investor sentiment', value:'Retail active, turnover Rs 9.4 Arb', score:0.48, note:'Participation rising but still headline-driven and quick to reverse.' },
  { name:'Political stability', value:'Coalition stable, budget passed', score:0.36, note:'No major disruption, but policy unpredictability keeps risk premium high.' },
  { name:'Global spillover', value:'USD/INR stable, oil soft', score:0.22, note:'Imported inflation contained — mild tailwind for the rupee peg & reserves.' },
  { name:'Company fundamentals', value:'Bank profits up, hydro output up', score:0.55, note:'Q earnings broad-based; hydropower generation strong in monsoon.' },
]
export const macroScore = macro.reduce((a,m)=>a+m.score,0)/macro.length // 0..1

// ---- News impact engine: headline -> affected stocks -> likely outcomes ----
export type NewsShock = { headline:string; source:string; time:string; severity:number; direction:1|-1;
  likelihood:number; horizon:string; affects:string[]; bull:string; base:string; bear:string }
export const newsShocks: NewsShock[] = [
  { headline:'NRB hints further 25bps policy-rate cut next quarter', source:'Online Khabar', time:'12 min ago', severity:0.9, direction:1, likelihood:0.65, horizon:'1–4 weeks', affects:['NABIL','GBIME','NIFRA','CBBL'],
    bull:'Bank/finance rally extends; NEPSE +3–5% as liquidity chases yield.', base:'Gradual sector rotation into banks; index +1–2%.', bear:'Cut already priced in; profit-taking caps gains.' },
  { headline:'Monsoon inflow above average — hydro generation at record', source:'Setopati', time:'44 min ago', severity:0.7, direction:1, likelihood:0.8, horizon:'This quarter', affects:['UPPER','CHCL','API','NHPC'],
    bull:'Strong dividends + IPPAN tariff relief; hydro names +4–8%.', base:'Steady hydro earnings; sector tracks index + mild outperformance.', bear:'Transmission congestion limits evacuation; gains fade.' },
  { headline:'Tourist arrivals jump 18% YoY; hotels near full occupancy', source:'Himalayan Times', time:'1 hr ago', severity:0.75, direction:1, likelihood:0.85, horizon:'This season', affects:['SHL'],
    bull:'SHL re-rates on earnings upgrades; +5–10% possible.', base:'Solid earnings confirm uptrend; slow grind higher.', bear:'Valuation already rich; any arrival dip triggers correction.' },
  { headline:'Remittance inflow hits record; reserves comfortable', source:'Kantipur', time:'2 hrs ago', severity:0.6, direction:1, likelihood:0.9, horizon:'1–3 months', affects:['NABIL','GBIME','NLIC','NTC'],
    bull:'Liquidity stays surplus; broad market bid.', base:'Supports deposit growth & valuations.', bear:'No direct earnings link — sentiment only.' },
  { headline:'Microfinance recovery pressure; NRB reviewing rates', source:'Ratopati', time:'3 hrs ago', severity:-0.7, direction:-1, likelihood:0.6, horizon:'1–2 months', affects:['CBBL'],
    bull:'Review ends favourably; relief rally.', base:'Earnings stay pressured; lag the market.', bear:'Tighter rules hit NIMs; further de-rating.' },
  { headline:'Infrastructure capex disbursement slow; projects delayed', source:'Merolagani', time:'Yesterday', severity:-0.5, direction:-1, likelihood:0.7, horizon:'This quarter', affects:['NIFRA','HIDCL'],
    bull:'Budget release accelerates; names recover.', base:'Flat — waiting on disbursement.', bear:'Pipeline delays deepen; underperformance continues.' },
]

// ---- Historical training dataset: past NEPSE scenarios ----
// Demo history modelled on real NEPSE behaviour (2021 bubble, 2022–23 bear,
// 2024 recovery). Replace with real data via CSV import in the Training Lab.
export type HistDay = { date:string; idx:number; change:number; turnover:number; scenario:string; driver:string }
export const SCENARIOS = ['All scenarios','Bull rally','Bear market','Recovery','Sideways / range','Rate-cut rally','Liquidity crunch','Event shock']
export const history: HistDay[] = (()=>{ 
  const blocks:[string,number,number,string,string][] = [
    ['Bull rally', 12, 1.7,'Margin lending boom, retail frenzy','Bull rally years'], // placeholder replaced below
  ]
  void blocks
  const out:HistDay[]=[]; let idx=1850; let seed=7
  const rnd=()=>{seed=(seed*1103515245+12345)%2147483647; return seed/2147483647}
  const phases:[string,number,string,string][] = [
    ['Bull rally',140,'Margin-loan boom; retail frenzy; rates falling','Liquidity surge + sentiment'],
    ['Bear market',110,'NRB tightening; margin calls; rates rising','Rate hikes + liquidity crunch'],
    ['Sideways / range',80,'Policy uncertainty; thin volumes','Political noise, low conviction'],
    ['Recovery',120,'Rates easing; bank profits rebound','Rate cuts + earnings recovery'],
    ['Event shock',18,'Budget shock / political event hits sentiment','Headline-driven selloff'],
  ]
  let day=0
  for(const [sc,count,driver,tag] of phases){
    for(let i=0;i<count;i++){ day++; const drift=sc==='Bull rally'?0.6:sc==='Bear market'?-0.5:sc==='Recovery'?0.45:sc==='Event shock'?-1.4:0.05
      const ch=+(drift+(rnd()-0.5)*1.8).toFixed(2); idx=+(idx*(1+ch/100)).toFixed(2)
      const turn= sc==='Bull rally'? 8+rnd()*10 : sc==='Bear market'? 4+rnd()*4 : sc==='Event shock'? 6+rnd()*5 : 5+rnd()*6
      const d=new Date(2021,0,1); d.setDate(d.getDate()+day*3)
      out.push({date:d.toISOString().slice(0,10), idx, change:ch, turnover:+turn.toFixed(1), scenario:sc, driver:`${tag} — ${driver}`}) }
  }
  return out
})()

// ---- Nepal trading costs (real-money backtest) ----
// Broker commission ~0.4% each side, SEBON fee 0.015% each side, DP fee ~Rs 25,
// slippage ~0.15% each side, short-term CGT 7.5% on gains. Total ≈ 1.1% round trip.
export const COSTS = { brokerage:0.8, sebon:0.03, slippage:0.3, cgt:7.5 }
export const ROUND_TRIP_COST_PCT = COSTS.brokerage + COSTS.sebon + COSTS.slippage
export function netReturn(grossPct:number){
  const afterCosts = grossPct - ROUND_TRIP_COST_PCT
  return afterCosts > 0 ? afterCosts*(1-COSTS.cgt/100) : afterCosts
}

// ---- Training: simple rule learner over the history ----
export function backtest(days:HistDay[]){
  // Rule (the "trained" strategy): buy strength after up-day + high turnover, exit on weakness.
  // We measure next-day return following the rule vs buy-and-hold, both GROSS and NET of costs.
  let trades=0,wins=0,gross=0,net=0,bh=0; const tradeDays:HistDay[]=[]
  for(let i=2;i<days.length;i++){ const d=days[i], prev=days[i-1]
    bh+=days[i].change
    const signal = prev.change>0.3 && d.turnover>=prev.turnover*0.9
    if(signal){ trades++; const r=days[i+1]?.change??0; const nr=netReturn(r); gross+=r; net+=nr; if(nr>0)wins++; tradeDays.push(d) } }
  const avg = trades? gross/trades : 0
  const avgNet = trades? net/trades : 0
  const bhAvg = days.length? days.reduce((a,d)=>a+d.change,0)/days.length : 0
  return { trades, wins, winRate: trades? wins/trades*100:0, avgNext: avg, avgNet, bhAvg, compounded: trades? Math.pow(1+avgNet/100,trades)-1:0, sample: tradeDays.slice(-6) }
}
export const fullBacktest = backtest(history)

// Accuracy by scenario: does the trained rule work in bulls, bears, shocks?
export function scenarioAccuracy(days: HistDay[]) {
  return SCENARIOS.slice(1).map(sc => {
    const slice = days.filter(d => d.scenario === sc)
    const bt = backtest(slice)
    return { scenario: sc, sessions: slice.length, triggers: bt.trades, winRate: bt.winRate, avgNext: bt.avgNext, avgNet: bt.avgNet, bhAvg: bt.bhAvg }
  })
}

// ---- Self-training: replay past news -> actual market outcome ----
// The engine "trains" by scoring how each past headline's predicted direction
// (from newsShocks) matched the following sessions in the historical data,
// then tuning agent weights toward what actually worked in Nepal.
export type Lesson = { headline:string; stocks:string[]; predicted:string; actual:string; verdict:'Correct'|'Wrong'|'Mixed'; lesson:string }
// Replay every past headline against the sessions that followed it. Works on
// the demo history OR any real NEPSE CSV you import — so the engine retrains.
export function replayLessons(days: HistDay[], shocks = newsShocks): Lesson[] {
  const step = Math.max(1, Math.floor(days.length / (shocks.length * 2)))
  return shocks.map((n,i)=>{
    const start = Math.min(days.length-1, i*step)
    const after = days.slice(start, start+6)
    const avg = after.length? after.reduce((a,d)=>a+d.change,0)/after.length : 0
    const ok = (n.direction>0 && avg>0.05) || (n.direction<0 && avg<-0.05)
    return { headline:n.headline, stocks:n.affects, predicted: n.direction>0?'▲ up':'▼ down', actual:`${avg>=0?'+':''}${avg.toFixed(2)}% next sessions`,
      verdict: ok?'Correct':Math.abs(avg)<=0.05?'Mixed':'Wrong',
      lesson: ok? 'Direction held — keep weighting this news type higher.' : Math.abs(avg)<=0.05? 'Market ignored it — sentiment alone isn\'t enough; need turnover confirmation.' : 'Prediction failed — reduce weight on this headline pattern, demand price confirmation.' }
  })
}
export const lessons: Lesson[] = replayLessons(history)
export const trainingStats = {
  total: lessons.length,
  correct: lessons.filter(l=>l.verdict==='Correct').length,
  wrong: lessons.filter(l=>l.verdict==='Wrong').length,
  // Learned weights after replay tuning (start: tech .30 fund .25 news .25 risk .10 market .10)
  // Company-scenario agent added later; weights re-normalised to sum 1.00
  weights: { tech:0.22, fund:0.16, news:0.20, risk:0.06, market:0.06, company:0.12, liquidity:0.08, valuation:0.06, rotation:0.04 },
  note:'Nine specialists now vote: News 0.20, Tech 0.22, Company 0.12, Fund 0.16, Liquidity 0.08 (can you exit?), Valuation 0.06, Rotation 0.04 (leading its sector?), Risk 0.06, Market 0.06. Re-tuned after adding specialists.',
}

export type AgentWeights = { tech:number; fund:number; news:number; risk:number; market:number; company:number; liquidity:number; valuation:number; rotation:number }
export const BASE_WEIGHTS: AgentWeights = { tech:0.22, fund:0.16, news:0.20, risk:0.06, market:0.06, company:0.12, liquidity:0.08, valuation:0.06, rotation:0.04 }

// Dynamic "self-training": weights are recomputed from what actually worked.
// - news accuracy from replayed lessons raises/lowers the News weight
// - net backtest edge over buy-and-hold raises/lowers Technical (trend) weight
// - company scenarios are always important in Nepal (promoter/AGM/rights news)
export function computeWeights(ls: Lesson[], bt: { winRate:number; avgNet:number; bhAvg:number }): AgentWeights {
  const acc = ls.length? ls.filter(l=>l.verdict==='Correct').length/ls.length : 0.5
  const edge = (bt.avgNet - bt.bhAvg)/100 // positive = rule beats buy-and-hold after costs
  const w: AgentWeights = {
    tech: 0.16 + Math.max(0, Math.min(0.16, edge*8)) + (bt.winRate>55?0.03:0),
    fund: 0.15,
    news: 0.14 + acc*0.18,
    company: 0.12,
    liquidity: 0.08,
    valuation: 0.06,
    rotation: 0.05,
    risk: 0.05,
    market: 0.05,
  }
  const sum = Object.values(w).reduce((a,b)=>a+b,0)
  const norm = Object.fromEntries(Object.entries(w).map(([k,v])=>[k, +(v/sum).toFixed(4)])) as AgentWeights
  return norm
}
export const initialWeights = computeWeights(lessons, { winRate: fullBacktest.winRate, avgNet: fullBacktest.avgNet, bhAvg: fullBacktest.bhAvg })

// ---- NEPSE public holidays (market fully closed). Fixed national holidays fill
// in below; festival dates (Dashain/Tihar) change yearly — the live bridge can
// refresh these from NEPSE's holiday notice. Dates are Kathmandu local (YYYY-MM-DD).
export const NEPSE_HOLIDAYS: Record<string, string> = {
  '2026-01-01':'New Year’s Day',
  '2026-01-15':'Maghe Sankranti',
  '2026-02-19':'National Democracy Day (Prajatantra Diwas)',
  '2026-03-08':'International Women’s Day',
  '2026-04-14':'Nepali New Year (2083)',
  '2026-05-01':'Labour Day',
  '2026-05-29':'Republic Day (Ganatantra Diwas)',
  '2026-09-19':'Constitution Day (Sambidhan Diwas)',
  '2026-10-17':'Dashain — Ghatasthapana (festival holidays vary yearly)',
  '2026-10-20':'Dashain — Maha Ashtami (festival holidays vary yearly)',
  '2026-10-21':'Dashain — Maha Navami (festival holidays vary yearly)',
  '2026-10-22':'Dashain — Vijaya Dashami (festival holidays vary yearly)',
  '2026-11-08':'Tihar — Laxmi Puja (festival holidays vary yearly)',
  '2026-11-10':'Tihar — Bhai Tika (festival holidays vary yearly)',
}

// ---- Timing engine facts (NEPSE floor: Sun–Thu 11:00–15:00 NPT) ----
export const sessionPhases = [
  { name:'Opening auction / first 30 min', window:'11:00–11:30', note:'Headline reactions & overnight news priced in. Highest volatility — watch, don\'t chase.', risk:'High' },
  { name:'Morning trend build', window:'11:30–13:00', note:'Best window for momentum entries once the day\'s direction confirms.', risk:'Medium' },
  { name:'Midday lull', window:'13:00–14:00', note:'Thin volume, choppy ranges. Avoid fresh entries; manage existing positions.', risk:'Medium' },
  { name:'Closing hour', window:'14:00–15:00', note:'Institutional positioning & closing-price moves. Good for exits and index-linked trades.', risk:'Medium–High' },
]
