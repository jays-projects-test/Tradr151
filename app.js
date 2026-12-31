const $ = id => document.getElementById(id);
const STORAGE='tradr151_workspace_v1', CONFIG='tradr151_config_v1';
const blank=()=>({cards:{},watchlist:[],portfolio:{},comps:{}});
const DEFAULT_CLOUD={url:"https://myjfyfculzfzhvlaylec.supabase.co",key:"sb_publishable_a_jC7aDLUIynLaqSINofgg_00Lnkm3Z"};
const savedCloud=readJson(CONFIG,{});
// Move only the retired Tradr151 default to the new backend; retain unrelated custom settings.
let config=(!Object.hasOwn(savedCloud,'url')||savedCloud.url.replace(/\/$/,'')==='https://fhibcwfsptiqacsphiek.supabase.co')?{...DEFAULT_CLOUD}:{...DEFAULT_CLOUD,...savedCloud};
let workspace=blank(); let db=null,user=null,current=null;
window.TradrMarketConfig=()=>({url:config.url,key:config.key});
function readJson(key,fallback){try{return JSON.parse(localStorage.getItem(key))||fallback}catch{return fallback}}
function saveLocal(){revision++;if(user)markDirty(true);persistScoped();refreshCounts();window.dispatchEvent(new Event("tradr:changed"))}
function msg(el,s){$(el).textContent=s}
function escapeHtml(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
const money=(n,c='GBP')=>window.TradrCurrency.format(n,c,{empty:'No data'});
function cardKey(card){return card.storageKey||`${card.language||'en'}:${card.id}`}
function getStored(key){return workspace.cards[key]}
function setCard(card){const key=cardKey(card);workspace.cards[key]=card;saveLocal();pushCloud();return key}
function refreshCounts(){msg('trackedCount',Object.keys(workspace.cards).length);msg('wishCount',workspace.watchlist.length);msg('compsCount',Object.values(workspace.comps).flat().length)}
function changeTab(id){document.querySelectorAll('.tab').forEach(e=>e.hidden=e.id!==id);document.querySelectorAll('.nav').forEach(e=>e.classList.toggle('active',e.dataset.tab===id));msg('pageTitle',({detail:'Card research',discover:'Market',watchlist:'Watchlist',portfolio:'Portfolio',research:'Gem scanner',settings:'Preferences'})[id]||id);if(id==='watchlist')renderList('watchlist');if(id==='portfolio')renderList('portfolio');if(id==='research')scan();window.scrollTo({top:0,behavior:'smooth'})}
document.querySelectorAll('.nav').forEach(b=>b.addEventListener('click',()=>changeTab(b.dataset.tab)));$('backButton').addEventListener('click',()=>changeTab('discover'));
async function fetchJSON(url){const res=await fetch(url,{headers:{'Accept':'application/json'}});if(!res.ok)throw Error(`Catalog request returned ${res.status}`);return res.json()}
function itemFromSearch(item,lang){return {id:item.id,localId:item.localId,name:item.name,image:item.image||null,setName:item.set?.name||`Set ${String(item.id||'').split('-')[0]}`,language:lang,rarity:item.rarity||null,pricing:null}}
function cardImageSrc(c){return !c.image?'':(c.provider==='CSV'||c.provider==='TCGCSV'||/\.(png|jpe?g|webp)(\?|$)/i.test(c.image))?c.image:c.image+'/low.webp'}
function makeCardImage(c){return c.image?`<img src="${escapeHtml(cardImageSrc(c))}" onerror="this.style.display='none'" alt="${escapeHtml(c.name)}">`:'<div class="placeholder">No image available</div>'}
async function searchCards(){let q=$('search').value.trim();if(!q){msg('searchStatus','Enter a card name or card number first.');return}const lang=$('language').value;msg('searchStatus','Searching cards…');$('results').innerHTML='';try{
const URLBASE=`https://api.tcgdex.net/v2/${lang}/cards`;
const matches=await fetchJSON(`${URLBASE}?${/^[0-9]+\s*\/\s*[0-9]+$/.test(q)?'localId':'name'}=${encodeURIComponent(/^[0-9]+\s*\/\s*[0-9]+$/.test(q)?q.split('/')[0].trim():q)}`);
if(!Array.isArray(matches))throw Error('Unexpected catalogue response');let cards=matches.slice(0,56).map(v=>itemFromSearch(v,lang));
if(!cards.length){msg('searchStatus','No exact search results. Try the Pokémon name without its number or a different language.');return}
$('results').innerHTML=cards.map((c,i)=>`<button class="card" data-index="${i}">${makeCardImage(c)}<b>${escapeHtml(c.name)}</b><small>${escapeHtml(c.setName)} · ${escapeHtml(c.localId||'—')}</small><div class="view">Research card →</div></button>`).join('');
$('results').querySelectorAll('.card').forEach(el=>el.addEventListener('click',()=>openCard(cards[+el.dataset.index])));
msg('searchStatus',`${cards.length} catalogue matches displayed. Select the correct set and printing. Results may be limited to the first 56.`);
}catch(e){msg('searchStatus',`Search unavailable: ${e.message}. Check your network and try again.`)}}
$('searchButton').addEventListener('click',searchCards);$('search').addEventListener('keydown',e=>{if(e.key==='Enter')searchCards()});
$('photoInput').addEventListener('change',async e=>{
  const f=e.target.files?.[0],epoch=scopeEpoch;if(!f)return;
  if(!['image/jpeg','image/png','image/webp'].includes(f.type)||f.size>5_500_000){
    msg('photoStatus','Use a JPEG, PNG or WebP under 5 MB.');return;
  }
  const url=URL.createObjectURL(f);
  $('photoPreview').hidden=false;$('photoPreview').innerHTML='';
  const image=document.createElement('img');image.src=url;image.onload=()=>URL.revokeObjectURL(url);$('photoPreview').append(image);
  if(!db||!user){msg('photoStatus','Photo loaded. Sign in to use AI card identification, or search manually.');return;}
  try{
    msg('photoStatus','AI is examining your card...');
    const client=db, accountId=user.id, requestConfig={...config}; const session=(await client.auth.getSession()).data.session;
    if(!validScope(epoch,client,accountId))return;
    if(!session?.access_token)throw Error('Session expired. Please sign in again.');
    const encoded=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onerror=()=>reject(Error('Unable to read image'));
      reader.onload=()=>resolve(String(reader.result).split(',')[1]||'');
      reader.readAsDataURL(f);
    });
    if(!validScope(epoch,client,accountId))return;
    const response=await fetch(requestConfig.url+'/functions/v1/identify-card',{
      method:'POST',
      headers:{'Content-Type':'application/json',apikey:requestConfig.key,Authorization:'Bearer '+session.access_token},
      body:JSON.stringify({imageBase64:encoded,mimeType:f.type})
    });
    const data=await response.json();
    if(!validScope(epoch,client,accountId))return;
    if(data.error==='ai_not_configured'){msg('photoStatus','AI service is installed, but the Gemini API key still needs to be added to Supabase. Manual search is available.');return;}
    if(!response.ok)throw Error(data.message||data.error||'Recognition unavailable');
    const card=data.result||{};
    if(!card.name){msg('photoStatus','AI could not identify this card reliably. Search it by name or number.');return;}
    $('search').value=card.name;
    const number=card.printedNumber?' · #'+card.printedNumber:'';
    msg('photoStatus','Possible match: '+card.name+number+'. Verify the language, set, edition and finish in the results below.');
    await searchCards();
  }catch(error){if(epoch!==scopeEpoch)return;msg('photoStatus','AI identification unavailable: '+error.message+'. You can still search manually.');}
});
async function openCard(c){const epoch=scopeEpoch;if(c.provider==='TCGCSV' && window.TradrMarket?.openCard){window.TradrMarket.openCard(c.tcgplayerId);return;}current=c;changeTab('detail');msg('detailName',c.name);msg('detailSet',c.setName);msg('detailMeta',`${c.language.toUpperCase()} · card ${c.localId||'—'} · ${c.id}`);$('detailImage').innerHTML=makeCardImage(c);msg('snapshotSource','Loading available prices…');if(c.provider==='Manual'||c.provider==='CSV'){msg('snapshotSource','Added from your collection · matching market prices are not yet linked');setCard(current);renderDetail();return;}try{const data=await fetchJSON(`https://api.tcgdex.net/v2/${c.language}/cards/${encodeURIComponent(c.id)}`);if(epoch!==scopeEpoch||current!==c)return;current={...c,...itemFromSearch({...data,set:data.set||{name:c.setName}},c.language),pricing:data.pricing||null};current.setName=data.set?.name||c.setName;current.image=data.image||c.image;msg('detailSet',current.setName);$('detailImage').innerHTML=makeCardImage(current);msg('snapshotSource','Market price guide · converted to your selected currency using reference FX rates');}catch(e){if(epoch!==scopeEpoch||current!==c)return;msg('snapshotSource',`Card pricing unavailable (${e.message}); manual GBP sold comps still work`)}setCard(current);renderDetail()}
function providerQuotes(c){const p=c.pricing||{};let tc=p.tcgplayer||{},cm=p.cardmarket||{};let price=null,kind='';for(let k of ['holofoil','holo','normal','reverseHolofoil','reverse','firstEditionHolofoil']){if(tc[k]?.marketPrice!=null){price=tc[k].marketPrice;kind=k;break}}
if(price===null){for(let v of Object.entries(tc)){if(v[1]?.marketPrice!=null){price=v[1].marketPrice;kind=v[0];break}}}
let eu=cm.avg??cm.trend??cm.avg7??null;return {usd:price,usdVariant:kind,eur:eu}}
function sortedComps(key,grade){const local=(workspace.comps[key]||[]).filter(x=>x.grade===grade&&Number.isFinite(x.price));const ext=typeof window.TradrExternalSales==='function'?window.TradrExternalSales(key,grade):[];let combined=new Map();for(const s of [...local,...ext]){const token=s.external_id?`${s.source}|${s.external_id}`:`${key}|${s.date}|${s.grade}|${s.price}|${s.source||'User-entered'}`;combined.set(token,s)}return [...combined.values()].sort((a,b)=>a.date.localeCompare(b.date))}
function median(values){if(!values.length)return null;let sorted=[...values].sort((a,b)=>a-b),i=Math.floor(sorted.length/2);return sorted.length%2?sorted[i]:(sorted[i-1]+sorted[i])/2}
function metricsFor(key,grade){let sales=sortedComps(key,grade),values=sales.map(s=>s.price),recent=sales.filter(s=>Date.now()-new Date(s.date+'T12:00:00').getTime()<90*86400000),prior=sales.filter(s=>{let age=Date.now()-new Date(s.date+'T12:00:00').getTime();return age>=90*86400000&&age<180*86400000});return {sales,count:sales.length,median:median(values),mean:values.length?values.reduce((sum,v)=>sum+v,0)/values.length:null,last:sales.length?sales.at(-1).price:null,high:values.length?Math.max(...values):null,low:values.length?Math.min(...values):null,recent:median(recent.map(x=>x.price)),prior:median(prior.map(x=>x.price)),recentCount:recent.length,priorCount:prior.length}}
function signalFor(key){const m=metricsFor(key,'raw');if(m.count<5||m.recentCount<3)return {label:'INSUFFICIENT DATA',score:null,confidence:'Low',reason:'Add at least 5 recorded raw sales, including 3 from the past 90 days, before computing a directional signal.',metrics:m};
let base=m.recent??m.median;let discount=m.last&&base?(base-m.last)/base:0;let momentum=m.prior&&m.recent?(m.recent-m.prior)/m.prior:0;let demand=Math.min(1,m.recentCount/10);let prices=m.sales.map(x=>x.price);let mean=prices.reduce((a,b)=>a+b,0)/prices.length;let variance=prices.reduce((a,b)=>a+(b-mean)**2,0)/prices.length;let cv=mean>0?Math.sqrt(variance)/mean:1;const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
let discountScore=clamp(50+discount*180,0,100),momentumScore=clamp(50+momentum*140,0,100),demandScore=clamp(demand*100,0,100),riskScore=clamp(100-cv*180,0,100),depthScore=clamp(m.count*10,0,100);
const score=Math.round(discountScore*.30+momentumScore*.25+demandScore*.20+riskScore*.15+depthScore*.10);
let label=score>=67&&discount>.04?'BUY':score<=40&&discount<-.05?'SELL':'HOLD';let confidence=m.count>=12&&m.recentCount>=6?'Medium':'Low';
return {label,score,confidence,reason:`${m.count} matched raw-sale observations; ${m.recentCount} within 90 days. Last sale vs recent median: ${(discount*100).toFixed(1)}% ${discount>=0?'below':'above'}. Historical period momentum: ${(momentum*100).toFixed(1)}%. Sale-price variation: ${(cv*100).toFixed(1)}%. Social hype and PSA population not yet integrated.`,metrics:m}}
function statCard(name,value,detail=''){return `<div class="stat"><span>${escapeHtml(name)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(detail)}</small></div>`}
function renderDetail(preserveInput=false){if(!current)return;let key=cardKey(current),raw=metricsFor(key,'raw'),p10=metricsFor(key,'psa10'),provider=providerQuotes(current);$('priceGrid').innerHTML=statCard('Raw • observed median',money(raw.median),'Matched completed sales')+statCard('PSA 10 • observed average',money(p10.mean),'Matched PSA 10 completed sales')+statCard('Raw • observed high',money(raw.high),'Within recorded sale history')+statCard('Raw • observed low',money(raw.low),'Within recorded sale history')+statCard('Live market guide',provider.usd!==null?money(provider.usd,'USD'):provider.eur!==null?money(provider.eur,'EUR'):'No data',provider.usd!==null?`TCGplayer / ${provider.usdVariant}`:provider.eur!==null?'Cardmarket guide quote':'Provider does not supply price');
let s=signalFor(key);$('signalPanel').innerHTML=`<div class="signal ${s.score===null?'insufficient':s.label.toLowerCase()}">${s.label}</div>${s.score===null?'':`<div class="scorebar"><div style="width:${s.score}%"></div></div>`}<div class="signalDetails"><div><span>Score</span><strong>${s.score===null?'Not rated':s.score+'/100'}</strong></div><div><span>Confidence</span><strong>${s.confidence}</strong></div><div><span>Raw sales</span><strong>${raw.count}</strong></div><div><span>Raw period high/low</span><strong>${raw.count?money(raw.low)+' / '+money(raw.high):'No data'}</strong></div></div><p class="muted small">${escapeHtml(s.reason)}</p>`;
$('watchButton').textContent=workspace.watchlist.includes(key)?'★ Remove watchlist':'☆ Add to watchlist';$('holdButton').textContent=workspace.portfolio[key]?'✓ In portfolio':'＋ Add to portfolio';if(!preserveInput)$('salesInput').value=(workspace.comps[key]||[]).map(v=>`${v.date},${v.price},${v.grade}`).join('\n');renderChart(raw.sales)}
$('watchButton').addEventListener('click',()=>{if(!current)return;let k=cardKey(current);workspace.watchlist=workspace.watchlist.includes(k)?workspace.watchlist.filter(x=>x!==k):[...workspace.watchlist,k];saveLocal();pushCloud();renderDetail()});$('holdButton').addEventListener('click',()=>{if(!current)return;let k=cardKey(current);if(workspace.portfolio[k])delete workspace.portfolio[k];else workspace.portfolio[k]={quantity:1,cost:0};saveLocal();pushCloud();renderDetail()});
function parseSales(lines){let rows=[];for(let [i,line] of lines.split(/\r?\n/).entries()){if(!line.trim())continue;let [date,amount,grade,...rest]=line.split(',').map(x=>x.trim().toLowerCase());if(rest.length||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(new Date(date+'T12:00:00').getTime())||new Date(date+'T12:00:00').toISOString().slice(0,10)!==date||new Date(date+'T12:00:00').getTime()>Date.now()||!Number.isFinite(+amount)||+amount<=0||!['raw','psa9','psa10'].includes(grade))throw Error(`Line ${i+1}: use YYYY-MM-DD, positive price, raw/psa9/psa10`);rows.push({date,price:+amount,grade})}return rows}
$('saveSales').addEventListener('click',()=>{try{let rows=parseSales($('salesInput').value);workspace.comps[cardKey(current)]=rows;saveLocal();pushCloud();renderDetail();msg('salesFeedback',`${rows.length} comps saved. Mark only independently verified completed sales.`)}catch(e){msg('salesFeedback',e.message)}});$('clearSales').addEventListener('click',()=>{if(!current)return;workspace.comps[cardKey(current)]=[];saveLocal();pushCloud();renderDetail();msg('salesFeedback','Sale records cleared.')});
function renderChart(sales){if(sales.length<2){$('trendChart').innerHTML='<p class="muted small">Enter two or more raw sales to display a price history chart.</p>';return}let width=740,height=200,pad=30,vals=sales.map(s=>s.price),min=Math.min(...vals),max=Math.max(...vals),span=max-min||1;let points=vals.map((v,i)=>`${pad+i*(width-2*pad)/(vals.length-1)},${height-pad-(v-min)/span*(height-2*pad)}`);$('trendChart').innerHTML=`<svg viewBox="0 0 ${width} ${height+20}" role="img" aria-label="Historical ${window.TradrCurrency.get()} completed sale prices"><line class="chartGrid" x1="${pad}" x2="${width-pad}" y1="${pad}" y2="${pad}"/><line class="chartGrid" x1="${pad}" x2="${width-pad}" y1="${height-pad}" y2="${height-pad}"/><polyline points="${points.join(' ')}" stroke="#27b1ff" stroke-width="3" fill="none" stroke-linejoin="round"/><text x="${pad}" y="18" class="chartLabel">${money(max)}</text><text x="${pad}" y="${height+4}" class="chartLabel">${money(min)}</text><text x="${width-pad}" y="${height+4}" text-anchor="end" class="chartLabel">${escapeHtml(sales.at(-1).date)}</text>${points.map((xy,i)=>{const [x,y]=xy.split(',');return `<circle cx="${x}" cy="${y}" r="4" fill="#27b1ff"><title>${escapeHtml(sales[i].date)}: ${money(vals[i])}</title></circle>`}).join('')}</svg>`}
function costDisplay(cost){const amount=window.TradrCurrency.convert(cost,'GBP');return amount===null?'':amount.toFixed(2)}
function renderList(type){let entries=type==='watchlist'?workspace.watchlist:Object.keys(workspace.portfolio);let dest=$(type==='watchlist'?'watchlistItems':'portfolioItems');if(!entries.length){dest.innerHTML='<div class="listEmpty">No cards saved yet. Search for a card to get started.</div>';return}dest.innerHTML=entries.filter(k=>workspace.cards[k]).map(k=>{let c=workspace.cards[k],m=metricsFor(k,'raw');return `<div class="listEntry">${c.image?`<img src="${escapeHtml(cardImageSrc(c))}" alt="">`:''}<div class="grow"><h4>${escapeHtml(c.name)}</h4><p>${escapeHtml(c.setName)} · ${escapeHtml(c.localId)} · ${escapeHtml(workspace.portfolio[k]?.grade||c.grade||'Raw')} · ${m.count?`Sold median: ${money(m.median)}`:'No sales valuation'}</p></div>${type==='portfolio'?`<label class="small">Qty <input data-qty="${escapeHtml(k)}" type="number" min="1" max="9999" value="${workspace.portfolio[k].quantity}" style="width:65px"></label><label class="small">Paid/card ${window.TradrCurrency.get()} <input data-cost="${escapeHtml(k)}" type="number" min="0" step=".01" value="${costDisplay(workspace.portfolio[k].cost)}" data-cost-factor="${window.TradrCurrency.convert(1,'GBP')??''}" ${window.TradrCurrency.convert(1,'GBP')===null?'disabled placeholder="FX unavailable"':''} style="width:90px"></label>`:''}<button class="secondary" data-open="${escapeHtml(k)}">Research</button><button class="secondary" data-remove="${escapeHtml(k)}">Remove</button></div>`}).join('');dest.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>openCard(workspace.cards[b.dataset.open]));dest.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{let k=b.dataset.remove;if(type==='watchlist')workspace.watchlist=workspace.watchlist.filter(v=>v!==k);else delete workspace.portfolio[k];saveLocal();pushCloud();renderList(type)});dest.querySelectorAll('[data-qty],[data-cost]').forEach(el=>el.onchange=()=>{let k=el.dataset.qty||el.dataset.cost;if(el.dataset.qty)workspace.portfolio[k].quantity=Math.max(1,Math.floor(Number(el.value)||1));else {const factor=Number(el.dataset.costFactor),value=Number(el.value);if(!el.value.trim()||!(factor>0)||!Number.isFinite(value)||value<0){renderList(type);return}workspace.portfolio[k].cost=Math.round(value/factor*100)/100;}saveLocal();pushCloud()})}
function scan(){let keys=Object.keys(workspace.cards);let ranked=keys.map(k=>({key:k,...signalFor(k)})).filter(v=>v.score!==null).sort((a,b)=>b.score-a.score);$('scannerResults').innerHTML=ranked.length?ranked.map(v=>{let c=workspace.cards[v.key];return `<div class="listEntry"><div class="grow"><h4>${escapeHtml(c.name)} · ${escapeHtml(c.setName)}</h4><p>${v.label} · Score ${v.score}/100 · ${v.confidence} confidence · ${v.metrics.count} sold observations</p></div><button class="secondary" data-open="${escapeHtml(v.key)}">View</button></div>`}).join(''):'<div class="listEmpty">No eligible cards yet. Save at least five raw sold comps (three recent) for one or more cards to start screening.</div>';$('scannerResults').querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>openCard(workspace.cards[b.dataset.open]))}
$('scanButton').addEventListener('click',scan);
function saveFile(name,data){const b=new Blob([data],{type:'application/json'}),u=URL.createObjectURL(b),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),3000)}$('exportButton').onclick=()=>saveFile('tradr151-backup.json',JSON.stringify(workspace,null,2));$('importFile').onchange=async e=>{try{let file=e.target.files?.[0],epoch=scopeEpoch;if(!file)return;let data=JSON.parse(await file.text());if(epoch!==scopeEpoch)throw Error('Account changed while importing; choose the file again.');if(!data||typeof data.cards!=='object'||!Array.isArray(data.watchlist)||typeof data.portfolio!=='object'||typeof data.comps!=='object')throw Error('Unrecognized backup format');workspace=data;saveLocal();pushCloud();alert('Workspace imported')}catch(e){alert('Import failed: '+e.message)}};
$('supaUrl').value=config.url||'';$('supaKey').value=config.key||'';
$('saveSettings').addEventListener('click',async()=>{let url=$('supaUrl').value.trim(),key=$('supaKey').value.trim();if(url&&!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(url)){alert('Enter a valid Supabase project URL.');return}if(/service.role|service_role|sb_secret_/i.test(key)){alert('Never use a secret/service-role key here.');return}config={url:url.replace(/\/$/,''),key};localStorage.setItem(CONFIG,JSON.stringify(config));await initSupabase();alert('Settings saved')});
// BEGIN SCOPED AUTH
// A legacy unscoped workspace may belong to a different person. Never import it automatically.
let scopeEpoch=0, connectionEpoch=0, revision=0, cloudReady=false, authSubscription=null, writeQueue=Promise.resolve();
function workspaceKey(account=null){return STORAGE+':v2:'+encodeURIComponent(config.url||'local')+':'+(account?'user:'+encodeURIComponent(account.id):'guest')}
let activeWorkspaceKey=workspaceKey();
function scopeDirty(){try{return localStorage.getItem(activeWorkspaceKey+':dirty')==='1'}catch{return true}}
function markDirty(value){try{localStorage.setItem(activeWorkspaceKey+':dirty',value?'1':'0')}catch(e){console.warn('Local sync marker failed',e)}}
function persistScoped(){try{localStorage.setItem(activeWorkspaceKey,JSON.stringify(workspace))}catch(e){console.warn('Local save failed',e)}}
function selectWorkspace(account,force=false){
  const next=workspaceKey(account);user=account;
  if(!force&&next===activeWorkspaceKey){updateAuth();return false}
  scopeEpoch++;revision=0;cloudReady=false;writeQueue=Promise.resolve();activeWorkspaceKey=next;
  workspace=readJson(next,blank());current=null;
  for(const id of ['salesInput','search','photoInput','importFile','salesCsv','portfolioCsv']){const el=$(id);if(el)el.value=''}
  for(const id of ['results','photoPreview','detailImage','priceGrid','trendChart','advancedIndicators','scannerResults']){const el=$(id);if(el)el.innerHTML=''}
  for(const id of ['detailName','detailSet','detailMeta','snapshotSource','photoStatus','salesFeedback','importStatus']){const el=$(id);if(el)el.textContent=''}
  changeTab('discover');renderList('watchlist');renderList('portfolio');refreshCounts();updateAuth();window.dispatchEvent(new Event('tradr:changed'));return true;
}
function validScope(epoch,client,accountId){return epoch===scopeEpoch&&db===client&&user?.id===accountId}
async function initSupabase(){
  const generation=++connectionEpoch;authSubscription?.unsubscribe();authSubscription=null;db=null;selectWorkspace(null,true);
  if(!config.url||!config.key)return;
  try{
    const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2');if(generation!==connectionEpoch)return;
    const client=createClient(config.url,config.key);db=client;
    const {data}=await client.auth.getUser();if(generation!==connectionEpoch||db!==client)return;
    selectWorkspace(data?.user||null);if(user)void pullCloud();
    const sub=client.auth.onAuthStateChange((_event,session)=>{
      if(generation!==connectionEpoch||db!==client)return;
      if(selectWorkspace(session?.user||null)&&user){const epoch=scopeEpoch,id=user.id;setTimeout(()=>{if(validScope(epoch,client,id))void pullCloud()},0)}
    });authSubscription=sub.data.subscription;
  }catch(e){if(generation===connectionEpoch){console.warn('Cloud unavailable',e);msg('connectionLabel','Cloud unavailable • local storage')}}
}
function authRedirect(){return config.url===DEFAULT_CLOUD.url?'https://jays-projects-test.github.io/Tradr151/':location.href.split(/[?#]/)[0]}
function updateAuth(){msg('connectionLabel',user?`Signed in • ${user.email}`:'Guest • local storage');msg('authButton',user?'Sign out':'Sign in')}
$('authButton').addEventListener('click',async()=>{if(user&&db){const client=db;const {error}=await client.auth.signOut();if(error){alert('Sign-out failed. Please try again.');return}if(db===client)selectWorkspace(null);return}if(!db){changeTab('settings');alert('Connect Supabase in Settings before sign-in.');return}$('authDialog').showModal()});
$('authForm').addEventListener('submit',async e=>{e.preventDefault();if(e.submitter?.value==='cancel'){$('authDialog').close();return}try{if(!db)throw Error('Cloud is not connected');const email=$('authEmail').value.trim();const redirect=authRedirect();let {error}=await db.auth.signInWithOtp({email,options:{emailRedirectTo:redirect}});if(error)throw error;msg('authStatus','Check your email for the sign-in link.');}catch(e){msg('authStatus',`Sign-in failed: ${e.message}`)}});
function pushCloud(){
  if(!db||!user||!cloudReady)return Promise.resolve();
  const epoch=scopeEpoch,client=db,id=user.id,savedRevision=revision,payload=JSON.parse(JSON.stringify(workspace));
  writeQueue=writeQueue.catch(()=>{}).then(async()=>{if(!validScope(epoch,client,id)||!cloudReady)return;try{const {error}=await client.from('workspaces').upsert({user_id:id,payload,updated_at:new Date().toISOString()},{onConflict:'user_id'});if(error)throw error;if(validScope(epoch,client,id)&&revision===savedRevision)markDirty(false)}catch(e){if(validScope(epoch,client,id)){cloudReady=false;msg('connectionLabel','Cloud save failed • local copy retained');console.warn('Cloud save failed',e)}}});return writeQueue;
}
async function pullCloud(){
  if(!db||!user)return;
  const epoch=scopeEpoch,client=db,id=user.id,startingRevision=revision;cloudReady=false;
  try{const {data,error}=await client.from('workspaces').select('payload').eq('user_id',id).maybeSingle();
    if(!validScope(epoch,client,id))return;
    if(error)throw error;
    if(revision!==startingRevision||startingRevision!==0||scopeDirty()){msg('connectionLabel','Cloud sync paused • local changes retained; export backup before signing in again');return}
    if(data?.payload){workspace=data.payload;current=null;persistScoped();refreshCounts();renderList('watchlist');renderList('portfolio');window.dispatchEvent(new Event('tradr:changed'))}
    cloudReady=true;updateAuth();
  }catch(e){if(validScope(epoch,client,id)){msg('connectionLabel','Cloud read failed • local copy retained');console.warn('Cloud read failed',e)}}
}

// END SCOPED AUTH
refreshCounts();initSupabase();

window.TradrBridge={getWorkspace:()=>workspace,getWorkspaceEpoch:()=>scopeEpoch,getCurrent:()=>current,save:()=>{saveLocal();pushCloud();if(current)renderDetail()},openCard,changeTab,metricsFor,signalFor,cardKey};
window.addEventListener('tradr:currency',e=>{if(current)renderDetail(true);renderList('watchlist');const active=document.activeElement;if(e.detail.reason==='rates'&&active?.matches('#portfolioItems input'))active.addEventListener('blur',()=>renderList('portfolio'),{once:true});else renderList('portfolio')});
window.dispatchEvent(new Event("tradr:ready"));
