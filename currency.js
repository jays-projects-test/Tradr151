/* One display currency for Tradr151. Source amounts remain in their original currency.
   Frankfurter daily reference rates (USD base), cached for offline display up to 7 days. */
(()=>{
'use strict';
const KEY='tradr151_currency', FX_KEY='tradr151_fx_v1', MAX_AGE=7*86400000;
const read=k=>{try{return localStorage.getItem(k)}catch{return null}};
const write=(k,v)=>{try{localStorage.setItem(k,v)}catch{}};
let selected=read(KEY)==='GBP'?'GBP':'USD', snapshot=null, pending=null;
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
function valid(s){return s&&positive(s.rates?.GBP)&&positive(s.rates?.EUR)&&typeof s.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s.date)&&Number.isFinite(Date.parse(s.date))&&Date.now()-Date.parse(s.date)<MAX_AGE&&Date.parse(s.date)<=Date.now()+86400000}
try{const cached=JSON.parse(read(FX_KEY)||'null');if(valid(cached))snapshot=cached}catch{}
function convert(value,from='USD',to=selected){
 if(value===null||value===undefined||typeof value==='boolean'||String(value).trim()===''||!Number.isFinite(Number(value)))return null;
 const n=Number(value);from=String(from).toUpperCase();to=String(to).toUpperCase();
 if(from===to)return n;
 const rates=valid(snapshot)?{USD:1,GBP:snapshot.rates.GBP,EUR:snapshot.rates.EUR}:{USD:1};
 if(!positive(rates[from])||!positive(rates[to]))return null;
 return n/rates[from]*rates[to];
}
function format(value,from='USD',{compact=false,maximumFractionDigits=2,empty='—'}={}){
 if(value===null||value===undefined||typeof value==='boolean'||String(value).trim()===''||!Number.isFinite(Number(value)))return empty;
 const n=convert(value,from);if(n===null)return 'FX unavailable';
 if(compact){const abs=Math.abs(n),unit=abs>=1e12?[1e12,'T']:abs>=1e9?[1e9,'B']:abs>=1e6?[1e6,'M']:null;return (selected==='GBP'?'£':'$')+(unit?(n/unit[0]).toFixed(2)+unit[1]:Math.round(n).toLocaleString('en-GB'))}
 return new Intl.NumberFormat('en-GB',{style:'currency',currency:selected,currencyDisplay:'narrowSymbol',maximumFractionDigits}).format(n);
}
function sync(){
 document.querySelectorAll('[data-currency]').forEach(b=>{const active=b.dataset.currency===selected;b.classList.toggle('selected',active);b.setAttribute('aria-pressed',String(active))});
 const settings=document.getElementById('settingsCurrency');if(settings)settings.value=selected;
 document.querySelectorAll('[data-currency-label]').forEach(n=>{n.textContent=n.dataset.currencyLabel.replace('{currency}',selected)});
 const status=document.getElementById('currencyRateStatus');if(status)status.textContent=valid(snapshot)?'Converted at reference rates · '+snapshot.date:'Exchange rates unavailable · conversions shown when available';
}
function broadcast(reason){sync();window.dispatchEvent(new CustomEvent('tradr:currency',{detail:{currency:selected,reason}}))}
function set(next){if(!['GBP','USD'].includes(next)||next===selected)return;selected=next;write(KEY,next);broadcast('selection');if(!valid(snapshot))refresh()}
async function refresh(){
 if(pending)return pending;
 pending=(async()=>{try{
 const res=await fetch('https://api.frankfurter.dev/v1/latest?base=USD&symbols=GBP,EUR',{cache:'no-cache',signal:AbortSignal.timeout(10000)});
 if(!res.ok)throw Error('FX HTTP '+res.status);
 const raw=await res.json(),next={date:raw.date,rates:{GBP:raw.rates?.GBP,EUR:raw.rates?.EUR}};
 if(raw.base!=='USD'||!valid(next))throw Error('Invalid FX rates');
 snapshot=next;write(FX_KEY,JSON.stringify(next));
 }catch(e){if(!valid(snapshot))snapshot=null;console.warn('Tradr151 FX:',e.message)}
 finally{pending=null;broadcast('rates')}})();
 return pending;
}
window.TradrCurrency={get:()=>selected,convert,format,set,refresh};
function init(){
 document.querySelectorAll('[data-currency]').forEach(b=>b.addEventListener('click',()=>set(b.dataset.currency)));
 document.getElementById('settingsCurrency')?.addEventListener('change',e=>set(e.target.value));
 sync();refresh();setInterval(refresh,3600000);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
