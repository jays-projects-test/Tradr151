const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const root=__dirname,src=name=>fs.readFileSync(root+'/'+name,'utf8');
const scopedGuest='tradr151_workspace_v1:v2:'+encodeURIComponent('https://myjfyfculzfzhvlaylec.supabase.co')+':guest';
const date=()=>new Date().toISOString().slice(0,10), ago=n=>new Date(Date.now()-n*86400000).toISOString().slice(0,10);
function setup({saved='USD',fail=false,cache=null}={}){
 const storage=new Map([['tradr151_currency',saved],[scopedGuest,JSON.stringify({cards:{'en:sample':{id:'sample',name:'Test Card',language:'en',setName:'Test',localId:'1'}},watchlist:['en:sample'],portfolio:{'en:sample':{quantity:2,cost:80}},comps:{'en:sample':[{date:ago(2),price:80,grade:'raw'},{date:ago(1),price:160,grade:'raw'}]}})]]);
 if(cache)storage.set('tradr151_fx_v1',JSON.stringify(cache));
 const listeners=new Map(),elements=new Map();let calls=0;
 function node(id){if(elements.has(id))return elements.get(id);const handlers={};const value={id,innerHTML:'',textContent:'',value:'0',hidden:false,open:false,dataset:{},style:{},classList:{toggle(){},contains(){return false}},addEventListener(t,fn){handlers[t]=fn},click(){handlers.click?.({target:value})},setAttribute(){},querySelectorAll(){return []},querySelector(){return null},insertAdjacentHTML(_,s){value.innerHTML+=s},showModal(){value.open=true},close(){value.open=false},matches(){return false},handlers};elements.set(id,value);return value}
 const usd=node('usd'),gbp=node('gbp');usd.dataset.currency='USD';gbp.dataset.currency='GBP';
 const label=node('market-label');label.dataset.currencyLabel='Value ({currency})';
 const gemNav=node('gem-nav');const manual=node('portfolioManualForm'),manualCost=node('manual-cost');manualCost.value='80';manual.querySelector=s=>s==='[name="cost"]'?manualCost:null;
 const doc={readyState:'complete',getElementById:node,querySelectorAll:s=>s==='[data-currency]'?[usd,gbp]:s==='[data-currency-label]'?[label]:s==='.nav[data-tab="research"]'?[gemNav]:[],addEventListener(){},activeElement:null};
 const hub={document:doc,console:{warn(){},info(){},log(){}},localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},AbortSignal,URL,Intl,scrollTo(){},setInterval(){},setTimeout,CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail}},Event:class{constructor(type){this.type=type}},addEventListener(t,f){const a=listeners.get(t)||[];a.push(f);listeners.set(t,a)},dispatchEvent(e){for(const f of listeners.get(e.type)||[])f(e)},fetch:async url=>{
 let result;
 if(url.includes('frankfurter')){calls++;if(fail)throw Error('offline');result={base:'USD',date:date(),rates:{GBP:.8,EUR:.9}}}
 else if(url.includes('card-market-sectors'))result={markets:[{id:'pokemon',sector:'tcg',method:'graded',cap_usd:19040000000,change_30d:-5.4},{id:'bitcoin',method:'cap',cap_usd:1e12},{id:'sp500',method:'cap',cap_usd:61.35e12},{id:'magic',sector:'tcg',method:'annual',annual_market_usd:1e9}],sales:[{name:'Record card',price_usd:1e6,category:'pokemon'}]};
 else if(url.includes('financial-markets'))result={assets:{bitcoin:{as_of:date(),market_cap_usd:1e12,change_30d:-16.8}}};
 else if(url.includes('market-board'))result={leaders:[{id:1,name:'Card',usd:100}],week:{gainers:[{id:1,name:'Card',usd:100,change:20}]}};
 else if(url.includes('market-universe'))result={products:{1:{id:1,name:'Card',set:'Set'}},observations:{'1:Normal':[[ago(8),150,160,130],[date(),100,160,90]]}};
 else if(url.includes('quotes.json'))result={cards:[{id:'sample',name:'Card',tcgplayer_variants:[{guide_usd:100}],cardmarket_guide_eur:90}]};
 else if(url.includes('quote-history'))result={observations:[{card_id:'sample',provider:'TCGplayer',variant:'normal',currency:'USD',price:80,observed_at:ago(8)},{card_id:'sample',provider:'TCGplayer',variant:'normal',currency:'USD',price:100,observed_at:date()}]};
 else if(url.includes('market-feed'))result={sales:[],listings:[]};
 else throw Error('mock: '+url);
 return {ok:true,json:async()=>result};
 }};
 hub.window=hub;const ctx=vm.createContext(hub);
 return {hub,storage,node,usd,gbp,label,gemNav,rateCalls:()=>calls,run:name=>vm.runInContext(src(name),ctx,{filename:name}),eval:s=>vm.runInContext(s,ctx)};
}
const tick=()=>new Promise(r=>setImmediate(r));
(async()=>{
 const t=setup();t.run('currency.js');await t.hub.TradrCurrency.refresh();
 const fx=t.hub.TradrCurrency;
 assert.equal(t.rateCalls(),1);assert.equal(fx.format(100,'USD'),'US$100.00'.replace('US',''));assert.equal(fx.convert(80,'GBP'),100);
 t.run('card-markets.js');t.run('market-wide.js');t.run('gem-discovery.js');t.run('app.js');t.run('market.js');t.run('interface-updates.js');await tick();await tick();t.gemNav.click();await tick();assert.match(t.node('gemCandidates').innerHTML,/\$100\.00/);
 assert.match(t.node('marketCapStrip').innerHTML,/\$19\.04B/);
 assert.match(t.node('marketExtraRows').innerHTML,/\$1\.00B/);
 assert.match(t.node('recordSalesList').innerHTML,/\$1\.00M/);
 assert.match(t.node('universeLeaders').innerHTML,/\$100\.00/);
 assert.match(t.node('quoteBoard').innerHTML,/\$100\.00/);
 assert.match(t.node('portfolioItems').innerHTML,/value="100.00"/);assert.equal(t.node('manual-cost').value,'100.00');
 t.eval("renderList('portfolio'); current=workspace.cards['en:sample'];renderDetail()");
 assert.match(t.node('portfolioItems').innerHTML,/value="100.00"/);
 assert.match(t.node('priceGrid').innerHTML,/\$150\.00/);
 const saved=JSON.stringify(JSON.parse(t.storage.get(scopedGuest)));
 await t.hub.TradrMarket.openCard(1);await tick();
 assert.match(t.node('marketCardBody').innerHTML,/\$100\.00/);
 t.node('salesInput').value='unsaved';t.gbp.click();assert.equal(t.node('salesInput').value,'unsaved');assert.equal(fx.get(),'GBP');assert.equal(t.label.textContent,'Value (GBP)');assert.equal(t.node('settingsCurrency').value,'GBP');assert.equal(t.node('manual-cost').value,'80.00');
 assert.match(t.node('marketCapStrip').innerHTML,/£15\.23B/);assert.match(t.node('marketCapStrip').innerHTML,/£800\.00B/);assert.match(t.node('marketCapStrip').innerHTML,/-5\.4%/);
 assert.match(t.node('gemCandidates').innerHTML,/£80\.00/);
 assert.match(t.node('marketExtraRows').innerHTML,/£800\.00M/);
 assert.match(t.node('recordSalesList').innerHTML,/£800,000/);
 assert.match(t.node('universeLeaders').innerHTML,/£80\.00/);assert.match(t.node('marketCardBody').innerHTML,/£80\.00/);assert.match(t.node('quoteBoard').innerHTML,/£80\.00/);assert.match(t.node('guideMovers').innerHTML,/£80\.00/);
 assert.match(t.node('portfolioItems').innerHTML,/value="80.00"/);assert.match(t.node('watchlistItems').innerHTML,/£120\.00/);assert.match(t.node('trendChart').innerHTML,/£160\.00/);assert.match(t.node('priceGrid').innerHTML,/£120\.00/);
 assert.equal(JSON.stringify(JSON.parse(t.storage.get(scopedGuest))),saved);
 t.node('settingsCurrency').handlers.change({target:{value:'USD'}});assert.match(t.node('marketCapStrip').innerHTML,/\$19\.04B/);assert.equal(fx.convert(90,'EUR'),100);assert.equal(fx.convert(null,'USD'),null);assert.equal(fx.convert('', 'USD'),null);assert.equal(fx.format(null,'USD'),'—');assert.equal(fx.format(0,'USD'),'$0.00');
 const offline=setup({saved:'GBP',fail:true});offline.run('currency.js');await offline.hub.TradrCurrency.refresh();assert.equal(offline.hub.TradrCurrency.get(),'GBP');assert.equal(offline.hub.TradrCurrency.format(100,'USD'),'FX unavailable');assert.equal(offline.hub.TradrCurrency.format(100,'GBP'),'£100.00');
 const cached=setup({saved:'GBP',fail:true,cache:{date:date(),rates:{GBP:.8,EUR:.9}}});cached.run('currency.js');await cached.hub.TradrCurrency.refresh();assert.equal(cached.hub.TradrCurrency.format(100,'USD'),'£80.00');
 console.log('PASS: shared rates, USD/GBP/EUR conversions, cap/sector/record rows, market movers, detail chart, guide prices, Gem Scanner, watchlist, portfolio, settings, original data preservation, offline/cached rates');
})().catch(e=>{console.error(e);process.exit(1)});
