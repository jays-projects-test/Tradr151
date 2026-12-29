// Tradr151 market intelligence: observed sales only. No manufactured market metrics.
const $m=id=>document.getElementById(id);
const WORKSPACE_KEY='tradr151_workspace_v1';
let marketView='movers', externalFeed={updated_at:null, sales:[], listings:[]}, quoteCards=[], guideHistory=[], guideDays=7;
const DAY=86400000;
const today=()=>new Date();
const clean=s=>String(s??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
const fmt=n=>window.TradrCurrency.format(n,'GBP',{maximumFractionDigits:0});
const med=a=>{if(!a.length)return null;let z=[...a].sort((x,y)=>x-y),i=z.length>>1;return z.length%2?z[i]:(z[i-1]+z[i])/2};
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const age=s=>{let d=new Date(s.date+'T12:00:00Z').getTime();return (Date.now()-d)/DAY};
function getState(){try{return window.TradrBridge?.getWorkspace()||{cards:{},comps:{},watchlist:[],portfolio:{}}}catch{return {cards:{},comps:{},watchlist:[],portfolio:{}}}}
// Reject impossible records, unknown grades, missing provenance, out-of-date timestamps.
function validSale(s){return s&&typeof s.card_id==='string'&&/^(en|ja|fr):[a-z0-9_-]+$/i.test(s.card_id)&&['raw','psa9','psa10'].includes(s.grade)&&Number.isFinite(+s.price)&&+s.price>0&&+s.price<10000000&&/^\d{4}-\d{2}-\d{2}$/.test(s.date)&&Number.isFinite(Date.parse(s.date+'T12:00:00Z'))&&age(s)>=-1&&typeof s.source==='string'&&s.source.length>1&&['user-verified','verified-provider','provider-reported'].includes(s.provenance)}
window.TradrExternalSales=(key,grade)=>(externalFeed.sales||[]).filter(s=>validSale(s)&&s.card_id===key&&s.grade===grade).map(s=>({date:s.date,price:+s.price,grade:s.grade,source:s.source,external_id:s.external_id||''}));
function allSales(state){let base=[];for(const [key,sales] of Object.entries(state.comps||{})){for(const s of sales||[]){const norm={card_id:key,date:s.date,price:+s.price,grade:s.grade,source:s.source||'User-entered',provenance:s.provenance||'user-verified',external_id:s.external_id||''};if(validSale(norm))base.push(norm)}}const external=(externalFeed.sales||[]).filter(validSale); // Deduplicate source+external_id first, then identical date/grade/price/source.
let unique=new Map();for(let s of [...base,...external]){let token=s.external_id?`${s.source}|${s.external_id}`:`${s.card_id}|${s.date}|${s.grade}|${s.price}|${s.source}`;unique.set(token,s)}return [...unique.values()]}
function metrics(sales,card_id){let rows=sales.filter(s=>s.card_id===card_id&&s.grade==='raw'),n30=rows.filter(s=>age(s)>=0&&age(s)<30),p30=rows.filter(s=>age(s)>=30&&age(s)<60),n90=rows.filter(s=>age(s)>=0&&age(s)<90),p90=rows.filter(s=>age(s)>=90&&age(s)<180);let current=med(n30.map(s=>s.price)),previous=med(p30.map(s=>s.price));let change=current!==null&&previous!==null&&previous>0?100*(current/previous-1):null;let soldVolume=n30.reduce((a,b)=>a+b.price,0);return {rows,n30,p30,n90,p90,current,previous,change,soldVolume};}
function sentiment(rows,cards){let eligible=cards.filter(c=>c.m.n30.length>=3&&c.m.p30.length>=3);if(eligible.length<20)return null;let avgChange=med(eligible.map(c=>c.m.change).filter(Number.isFinite));let breadth=eligible.filter(c=>c.m.change>0).length/eligible.length;let volumeNow=eligible.reduce((n,c)=>n+c.m.n30.length,0),volumeBefore=eligible.reduce((n,c)=>n+c.m.p30.length,0);if(volumeBefore<1)return null;let momentum=clamp(50+avgChange*3,0,100),vol=clamp(50+((volumeNow/volumeBefore)-1)*100,0,100),breadthScore=breadth*100;
// Insufficient representative volatility and search-interest series: no full Fear & Greed score.
const spread=med(eligible.map(c=>Math.abs(c.m.change)).filter(Number.isFinite))||0;const stability=clamp(100-spread*3,0,100);const score=Math.round(.30*momentum+.25*vol+.30*breadthScore+.15*stability);return {partial:true,score,momentum,vol,breadth:breadthScore,stability,eligible:eligible.length};}
function renderMarket(){const state=getState(),sales=allSales(state),ids=[...new Set(sales.filter(s=>s.grade==='raw').map(s=>s.card_id))];let cards=ids.map(id=>({id,card:state.cards[id],m:metrics(sales,id)}));let changed=cards.filter(c=>c.m.change!==null&&c.m.n30.length>=3&&c.m.p30.length>=3);let filtered=changed.slice();if(marketView==='gainers')filtered=changed.filter(c=>c.m.change>0).sort((a,b)=>b.m.change-a.m.change);else if(marketView==='losers')filtered=changed.filter(c=>c.m.change<0).sort((a,b)=>a.m.change-b.m.change);else if(marketView==='signals')filtered=changed.filter(c=>c.m.n90.length>=5).sort((a,b)=>b.m.change-a.m.change);else filtered.sort((a,b)=>Math.abs(b.m.change)-Math.abs(a.m.change));
let month=sales.filter(s=>s.grade==='raw'&&age(s)>=0&&age(s)<30),vol=month.reduce((n,s)=>n+s.price,0);$m('marketVolume').textContent=month.length?fmt(vol):'—';$m('marketVolumeMeta').textContent=month.length?`${month.length} recorded raw sales · 30D`:'No qualifying sales';const trackedIds=new Set([...ids,...quoteCards.map(c=>`${c.language||'en'}:${c.id}`)]);$m('marketAssets').textContent=trackedIds.size;$m('marketAssetsMeta').textContent=`${quoteCards.length} guide-listed · ${changed.length} with comparable sales`;
let positive=changed.filter(c=>c.m.change>0).length;if(changed.length>=5){$m('marketBreadth').textContent=Math.round(positive/changed.length*100)+'%';$m('marketBreadthMeta').textContent=`${positive} / ${changed.length} rising`; }else{$m('marketBreadth').textContent='—';$m('marketBreadthMeta').textContent='Needs ≥5 comparable cards'}
$m('marketSentiment').textContent='—';$m('marketMood').textContent='Awaiting full index inputs';const info=sentiment(sales,cards);if(info){$m('marketSentiment').textContent=info.score+'/100';$m('marketMood').textContent=`Observed sample · ${info.eligible} cards`;}
let feedCount=(externalFeed.sales||[]).filter(validSale).length; $m('feedState').textContent=feedCount?`${feedCount} external records + local research`:'Catalogue online · sales feed not connected';$m('feedSettingsStatus').textContent=feedCount?`${feedCount} feed sales`:'No verified sales feed';$m('feedTimestamp').textContent=externalFeed.updated_at?'Feed '+new Date(externalFeed.updated_at).toLocaleDateString('en-GB'):'';
const host=$m('marketTable');host.innerHTML=filtered.length?filtered.slice(0,25).map(c=>{let card=c.card||{name:c.id,setName:'Saved sale history',image:null};let picture=card.image?`<img src="${clean(card.image)}/low.webp" alt="" loading="lazy">`:'';return `<button class="market-line" data-market-id="${clean(c.id)}"><span class="asset">${picture}<span><b>${clean(card.name)}</b><small>${clean(card.setName||c.id)} · ${c.m.n30.length}+${c.m.p30.length} sales</small></span></span><span class="change ${c.m.change>=0?'rise':'fall'}">${c.m.change>=0?'+':''}${c.m.change.toFixed(1)}%</span><span class="price">${fmt(c.m.current)}</span></button>`}).join(''):'<div class="market-empty">No verified 30-day movers yet. Each card needs at least 3 matched raw sales in both the latest and preceding 30-day periods. Search a card or import a CSV.</div>';
host.querySelectorAll('[data-market-id]').forEach(el=>el.addEventListener('click',()=>{let id=el.dataset.marketId,c=state.cards[id];if(c&&window.TradrBridge)window.TradrBridge.openCard(c)}));}
function rsi(sales){const groups=new Map();for(let s of sales.filter(s=>s.grade==='raw')){if(!groups.has(s.date))groups.set(s.date,[]);groups.get(s.date).push(s.price)}let closes=[...groups.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([d,v])=>({d,close:med(v)}));if(closes.length<15)return null;let gains=0,losses=0;for(let i=closes.length-14;i<closes.length;i++){let delta=closes[i].close-closes[i-1].close;if(delta>0)gains+=delta;else losses-=delta}if(losses===0)return 100;return +(100-100/(1+gains/losses)).toFixed(1)}
function renderIndicators(){let c=window.TradrBridge?.getCurrent(),host=$m('advancedIndicators');if(!host||!c)return;let key=window.TradrBridge.cardKey(c),sales=allSales(getState()).filter(s=>s.card_id===key),m=metrics(sales,key),r=rsi(sales),raw=sales.filter(s=>s.grade==='raw'),psa9=sales.filter(s=>s.grade==='psa9'),psa10=sales.filter(s=>s.grade==='psa10'),rawMedian=med(raw.map(s=>s.price)),p9Median=med(psa9.map(s=>s.price)),p10Median=med(psa10.map(s=>s.price));let latest=raw.length?raw.sort((a,b)=>a.date.localeCompare(b.date)).at(-1).price:null;let position=latest&&raw.length>=5?(latest-Math.min(...raw.map(s=>s.price)))/(Math.max(...raw.map(s=>s.price))-Math.min(...raw.map(s=>s.price))||1)*100:null;
let pricediff=rawMedian&&p10Median?((p10Median/rawMedian-1)*100):null;
const item=(label,value,note)=>`<div class="indicator"><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`;
host.innerHTML=item('RSI · 14 daily closes',r!==null?String(r):'—',r===null?'Requires 15 distinct daily raw-sale medians':r<30?'Oversold by RSI; not automatically undervalued':r>70?'Overbought by RSI; not automatically overpriced':'Neutral momentum')+item('30D price movement',m.change!==null?(m.change>=0?'+':'')+m.change.toFixed(1)+'%':'—',`${m.n30.length} recent / ${m.p30.length} previous sales`)+item('Recorded price range',position!==null?position.toFixed(0)+'%':'—','Latest raw sale within observed min–max')+item('PSA 10 premium',pricediff!==null?pricediff.toFixed(0)+'%':'—',pricediff!==null?'PSA 10 median vs raw median; not net grading profit':'Requires matched raw and PSA 10 sold comps');
}
let quoteUpdatedAt=null;
function renderQuotes(){const cards=quoteCards;if(!cards.length)return;$m('quoteBoard').innerHTML=cards.map(c=>{const usd=c.tcgplayer_variants?.[0],eur=c.cardmarket_guide_eur;const freshness=c.stale?' · cached':'';const us=usd?window.TradrCurrency.format(usd.guide_usd,'USD'):'—';const eu=Number.isFinite(eur)?window.TradrCurrency.format(eur,'EUR'):'—';return `<div class="quote-line"><div class="asset">${c.image?`<img src="${clean(c.image)}/low.webp" loading="lazy" alt="">`:''}<span><b>${clean(c.name)}</b><small>${clean(c.set)} · ${clean(c.id)}${freshness}</small></span></div><div class="quote-values"><b>${us}</b><small>TCGplayer · ${clean(usd?.variant||'no quote')}</small></div><div class="quote-values"><b>${eu}</b><small>Cardmarket guide</small></div></div>`}).join('');if(quoteUpdatedAt)$m('quoteBoard').insertAdjacentHTML('beforeend',`<p class="quote-time">Last feed file update: ${new Date(quoteUpdatedAt).toLocaleString('en-GB')} · Indicative guides, not sold transactions</p>`)}
async function loadQuotes(){try{let r=await fetch(`data/quotes.json?t=${Math.floor(Date.now()/300000)}`,{cache:'no-cache'});if(!r.ok)throw Error('Unavailable');const data=await r.json();const cards=(data.cards||[]).filter(x=>x&&x.id);quoteCards=cards;renderMarket();quoteUpdatedAt=data.updated_at;renderQuotes();}catch(e){console.info('No quote history yet:',e.message)}}
async function loadExternalFeed(){try{let res=await fetch(`data/market-feed.json?t=${Math.floor(Date.now()/300000)}`,{cache:'no-cache'});if(!res.ok)throw Error('Feed not published');let feed=await res.json();if(!feed||!Array.isArray(feed.sales)||!Array.isArray(feed.listings))throw Error('Invalid feed schema');externalFeed=feed}catch(e){console.info('Tradr151: optional feed unavailable',e.message)}renderMarket();renderIndicators();if(window.TradrBridge?.getCurrent())document.dispatchEvent(new Event("tradr:external-loaded"))}
// RFC 4180-ish CSV parser (quotes and commas supported) without external packages.
function csvRows(text){let rows=[],row=[],field='',quoted=false;for(let i=0;i<text.length;i++){let c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){field+='"';i++}else quoted=!quoted}else if(c===','&&!quoted){row.push(field);field=''}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);if(row.some(x=>x.trim()))rows.push(row);row=[];field=''}else field+=c}row.push(field);if(row.some(x=>x.trim()))rows.push(row);return rows}
async function importSalesCSV(file){const epoch=window.TradrBridge?.getWorkspaceEpoch();if(epoch===undefined)throw Error('Workspace is still loading. Please try again.');const text=await file.text();if(epoch!==window.TradrBridge?.getWorkspaceEpoch())throw Error('Account changed while importing; choose the file again.');let grid=csvRows(text);if(grid.length<2)throw Error('CSV has no sale records');let cols=grid[0].map(x=>x.trim().toLowerCase());const required=['card_id','date','grade','price_gbp','source'];if(required.some(x=>!cols.includes(x)))throw Error('Required columns: '+required.join(', '));const rows=grid.slice(1).map(a=>Object.fromEntries(cols.map((x,i)=>[x,(a[i]||'').trim()])));let good=[],bad=0;for(let x of rows){let item={card_id:x.card_id,date:x.date,grade:x.grade.toLowerCase(),price:Number(x.price_gbp),source:x.source,external_id:x.external_id||'',provenance:'user-verified'};if(validSale(item))good.push(item);else bad++}if(!good.length)throw Error('No valid records. Check exact card IDs like en:base1-4, dates and GBP amounts.');let w=getState();w.comps ||= {};let existing=new Set(allSales(w).map(s=>s.external_id?`${s.source}|${s.external_id}`:`${s.card_id}|${s.date}|${s.grade}|${s.price}|${s.source}`));let added=0;for(let s of good){let token=s.external_id?`${s.source}|${s.external_id}`:`${s.card_id}|${s.date}|${s.grade}|${s.price}|${s.source}`;if(existing.has(token))continue;existing.add(token);(w.comps[s.card_id] ||= []).push({date:s.date,grade:s.grade,price:s.price,source:s.source,provenance:s.provenance,external_id:s.external_id});added++}window.TradrBridge?.save();renderMarket();renderIndicators();return `${added} matched sales imported · ${bad} rejected · ${good.length-added} duplicate(s). User-verified, not independently audited.`}


function guideMoveRows(days){
  const groups=new Map();
  for(const p of guideHistory){
    if(!p || !p.card_id || !p.provider || !p.variant || !p.currency || !Number.isFinite(+p.price) || +p.price<=0)continue;
    const ts=Date.parse(p.observed_at);if(!Number.isFinite(ts))continue;
    const key=[p.card_id,p.provider,p.variant,p.currency].join('|');
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push({...p,ts});
  }
  const now=Date.now(),rows=[];
  for(const observations of groups.values()){
    observations.sort((a,b)=>a.ts-b.ts);
    const latest=observations.at(-1);if(!latest || now-latest.ts>3*DAY)continue;
    const previous=observations.filter(p=>p.ts<=latest.ts-days*DAY).at(-1);
    if(!previous)continue;
    const pct=100*(Number(latest.price)/Number(previous.price)-1);if(!Number.isFinite(pct))continue;
    rows.push({card_id:latest.card_id,name:latest.name||latest.card_id,provider:latest.provider,variant:latest.variant,currency:latest.currency,price:+latest.price,pct});
  }
  rows.sort((a,b)=>Math.abs(b.pct)-Math.abs(a.pct));
  const unique=new Map();for(const row of rows)if(!unique.has(row.card_id))unique.set(row.card_id,row);
  return [...unique.values()];
}
function renderGuideMovers(){
  const host=$m('guideMovers');if(!host)return;
  const rows=guideMoveRows(guideDays);
  const makeList=(heading,items)=>{
    const html=items.slice(0,5).map(p=>{
      return '<div class="guide-mover-row"><div class="guide-asset"><b>'+clean(p.name)+'</b><small>'+clean(p.provider)+' · '+clean(p.variant)+'</small></div><div class="guide-result '+(p.pct>=0?'up':'down')+'"><strong>'+(p.pct>=0?'+':'')+p.pct.toFixed(1)+'%</strong><small>'+window.TradrCurrency.format(p.price,p.currency)+'</small></div></div>';
    }).join('');
    return '<div class="guide-group"><b>'+heading+'</b>'+(html||'<p class="muted small">No qualifying movement</p>')+'</div>';
  };
  if(!rows.length){
    host.innerHTML='<div class="market-empty">Historical guide-price changes are not available yet. Daily snapshots are being collected; '+guideDays+'-day rankings require older comparable observations.</div>';
    return;
  }
  const up=rows.filter(r=>r.pct>0).sort((a,b)=>b.pct-a.pct),down=rows.filter(r=>r.pct<0).sort((a,b)=>a.pct-b.pct);
  host.innerHTML=makeList('Biggest gainers',up)+makeList('Biggest losers',down)+'<p class="muted small">Coverage: '+rows.length+' cards with '+guideDays+'-day matched guide quotes. Not verified sales.</p>';
}
async function loadGuideHistory(){
  try{
    const r=await fetch('data/quote-history.json?t='+Math.floor(Date.now()/300000),{cache:'no-cache'});
    if(!r.ok)throw Error('History not published');
    const data=await r.json();guideHistory=Array.isArray(data.observations)?data.observations:[];
  }catch(e){console.info('Guide history unavailable:',e.message);}
  renderGuideMovers();
}

function init(){window.addEventListener('tradr:currency',()=>{renderMarket();renderGuideMovers();renderQuotes();renderIndicators()});document.querySelectorAll('[data-guide-days]').forEach(b=>b.addEventListener('click',()=>{guideDays=Number(b.dataset.guideDays)||7;document.querySelectorAll('[data-guide-days]').forEach(x=>x.classList.toggle('selected',x===b));renderGuideMovers()}));document.querySelectorAll('[data-market-view]').forEach(b=>b.addEventListener('click',()=>{marketView=b.dataset.marketView;document.querySelectorAll('[data-market-view]').forEach(x=>x.classList.toggle('selected',x===b));renderMarket()}));$m('salesCsv')?.addEventListener('change',async e=>{let file=e.target.files?.[0];if(!file)return;try{$m('importStatus').textContent=await importSalesCSV(file)}catch(err){$m('importStatus').textContent='Import failed: '+err.message}e.target.value=''});document.addEventListener('click',e=>{if(e.target.closest('[data-tab="discover"]'))renderMarket();if(e.target.closest('[data-index], [data-market-id], [data-open]'))setTimeout(renderIndicators,150)});$m('saveSales')?.addEventListener('click',()=>setTimeout(()=>{renderMarket();renderIndicators()},50));$m('clearSales')?.addEventListener('click',()=>setTimeout(()=>{renderMarket();renderIndicators()},50));window.addEventListener('tradr:changed',()=>{renderMarket();renderIndicators()});loadExternalFeed();loadQuotes();loadGuideHistory();}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
