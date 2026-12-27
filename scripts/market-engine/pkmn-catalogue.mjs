// Server-only catalogue pilot. No network calls during import; call runCataloguePage explicitly.
const knownPlans=new Set(['pro','scale','business']);
const id=v=>{const s=typeof v==='number'&&Number.isSafeInteger(v)&&v>0?String(v):typeof v==='string'?v:'';if(!/^[1-9][0-9]{0,19}$/.test(s))throw Error('Invalid catalogue ID');return s};
const str=(v,max,optional=false)=>{if(v==null&&optional)return null;if(typeof v!=='string'||!v.trim()||v.length>max)throw Error('Invalid catalogue text');return v.trim()};
const cursor=v=>v===null?null:str(v,2048);
export function normalizeCatalogueCard(row){
 if(!row||typeof row!=='object'||!row.set)throw Error('Invalid catalogue record');
 if(row.language!==undefined&&!['English','en'].includes(row.language))throw Error('Unexpected catalogue language');
 return {provider_card_id:id(row.id),provider_set_id:id(row.set.id),set_name:str(row.set.name,200),card_number:str(row.number,64),card_name:str(row.name,200),total_set_number:str(row.total_set_number,64,true),rarity:str(row.rarity,100,true)};
}
export async function runCataloguePage({confirmedRights=false,apiKey,store,fetchImpl=fetch,pageSize=50,reserve=100}){
 if(confirmedRights!==true)return {status:'blocked_licensing'};
 if(typeof apiKey!=='string'||!apiKey.trim())throw Error('Missing private provider credential');
 if(!Number.isInteger(pageSize)||pageSize<1||pageSize>100||!Number.isInteger(reserve)||reserve<0)throw Error('Invalid catalogue budget');
 const state=await store.getProgress();
 if(!state||!Number.isSafeInteger(state.revision)||state.revision<0||typeof state.completed!=='boolean')throw Error('Invalid stored checkpoint');
 if(state.completed)return {status:'complete',rows:0};
 const current=cursor(state.next_cursor);
 const headers={'X-API-Key':apiKey,'Accept':'application/json','x-credits-source':'allowance'};
 const opts={headers,redirect:'error',signal:AbortSignal.timeout(10000)};
 const quotaResponse=await fetchImpl('https://api.pkmnprices.com/v1/quota',opts);
 if(!quotaResponse.ok)throw Error('Quota request failed HTTP '+quotaResponse.status);
 const quota=await quotaResponse.json();
 // Commercial platform: even a private production pilot does not use the free plan.
 if(!knownPlans.has(String(quota.plan).toLowerCase()))return {status:'blocked_plan'};
 if(!Number.isSafeInteger(quota.credits_remaining)||quota.credits_remaining<0)throw Error('Invalid provider quota');
 const size=Math.min(pageSize,quota.credits_remaining-reserve);
 if(size<1)return {status:'quota_reserved',rows:0};
 const url=new URL('https://api.pkmnprices.com/v1/cards');
 url.searchParams.set('language','English');url.searchParams.set('per_page',String(size));
 if(current!==null)url.searchParams.set('cursor',current);
 const response=await fetchImpl(url,{...opts,signal:AbortSignal.timeout(12000)});
 if(response.status===429)return {status:'rate_limited',rows:0};
 if(!response.ok)throw Error('Catalogue request failed HTTP '+response.status);
 const body=await response.json();
 if(!Array.isArray(body.data)||body.data.length>size||!body.pagination||!Object.hasOwn(body.pagination,'next_cursor'))throw Error('Invalid catalogue page');
 const next=cursor(body.pagination.next_cursor);
 if(next!==null&&(next===current||body.data.length===0))throw Error('Invalid catalogue cursor');
 const records=body.data.map(normalizeCatalogueCard);
 if(new Set(records.map(x=>x.provider_card_id)).size!==records.length)throw Error('Duplicate provider ID');
 // The store RPC commits the page and checkpoint in one transaction (CAS revision).
 const revision=await store.commitPage({expectedRevision:state.revision,rows:records,nextCursor:next});
 if(revision!==state.revision+1)throw Error('Unexpected commit revision');
 return {status:next===null?'complete':'partial',rows:records.length,revision};
}
export function createRestCatalogueStore({url,serverKey,fetchImpl=fetch}){
 const origin=new URL(url);
 if(origin.protocol!=='https:'||!/^([a-z0-9]{20})\.supabase\.co$/.test(origin.hostname)||origin.port||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)throw Error('Invalid Supabase URL');
 if(typeof serverKey!=='string'||!serverKey.startsWith('sb_secret_'))throw Error('Use a server secret key, never a publishable key');
 const headers={apikey:serverKey,Accept:'application/json','Content-Type':'application/json'};
 const request=async(path,options={})=>{
   const res=await fetchImpl(new URL(path,origin),{...options,headers,redirect:'error',signal:AbortSignal.timeout(12000)});
   if(!res.ok)throw Error('Catalogue storage request failed HTTP '+res.status);
   return res.json();
 };
 return {
  async getProgress(){const data=await request('/rest/v1/tradr_catalog_progress?select=revision,next_cursor,completed&provider=eq.pkmnprices&language=eq.en&limit=1');
   if(!Array.isArray(data)||data.length>1)throw Error('Invalid storage response');
   return data[0]??{revision:0,next_cursor:null,completed:false}},
  async commitPage({expectedRevision,rows,nextCursor}){return request('/rest/v1/rpc/tradr_commit_catalog_page',{method:'POST',body:JSON.stringify({p_expected_revision:expectedRevision,p_rows:rows,p_next_cursor:nextCursor})})}
 };
}
