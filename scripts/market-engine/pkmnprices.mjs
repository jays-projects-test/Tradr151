// Server-side only. No API credentials, fixture values or provider dumps belong in the repository.
// PkmnPrices docs: https://www.pkmnprices.com/docs/ebay-listings
const paidPlans=new Set(['pro','scale','business']);
const knownSaleTypes=new Set(['auction','fixed_price','best_offer_accepted']);
const eligibleSale = new Set(['USD','EUR','GBP']);
const validId = x => typeof x==='number' && Number.isSafeInteger(x) && x>0 || typeof x==='string' && /^[1-9][0-9]*$/.test(x);
function validDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const t=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===value;
}
function instant(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T.*Z$/.test(value)||!Number.isFinite(Date.parse(value)))return null;
  return new Date(value).toISOString();
}
function ebayItemId(value){
  try{
    const u=new URL(value);
    if(u.protocol!=='https:'||!['www.ebay.com','www.ebay.co.uk','www.ebay.de','www.ebay.fr','www.ebay.it','www.ebay.es','www.ebay.ca','www.ebay.com.au'].includes(u.hostname))return null;
    return u.pathname.match(/^\/itm\/(?:[^/]+\/)?([0-9]{9,15})\/?$/)?.[1]??null;
  }catch{return null;}
}
// mapping must be verified by a human or trusted exact-ID mapping process; never inferred from title alone.
export function normalizePsa10Sale(comp,mapping){
  if(!comp||mapping?.attribution!=='exact'||!mapping.verified_at||!mapping.printing_id||!mapping.provider_variant)return null;
  if(comp.attribution!=='exact'||comp.variant!==mapping.provider_variant||comp.grader!=='PSA'||String(comp.grade)!=='10'||comp.grade_qualifier!=null)return null;
  if(!knownSaleTypes.has(comp.sale_type)||!validId(comp.id)||!validDate(comp.sold_at)||!instant(comp.ingested_at))return null;
  const listingId=ebayItemId(comp.listing_url);
  if(!listingId||!eligibleSale.has(comp.currency)||typeof comp.price!=='number'||!Number.isFinite(comp.price)||comp.price<=0||comp.price>=1e9)return null;
  if(comp.updated_at!=null&&!instant(comp.updated_at))return null;
  const sale={
    printing_id:mapping.printing_id,marketplace:'ebay',marketplace_sale_id:listingId,
    provider:'pkmnprices',provider_sale_id:String(comp.id),source_url:'https://www.ebay.com/itm/'+listingId,
    attribution:'exact',grader:'PSA',grade:10,grade_qualifier:null,sale_type:comp.sale_type,
    sold_at:comp.sold_at+'T00:00:00Z',provider_ingested_at:instant(comp.ingested_at),
    provider_updated_at:instant(comp.updated_at),original_price:comp.price,currency:comp.currency
  };
  if(comp.currency==='GBP')Object.assign(sale,{gbp_rate:1,fx_date:comp.sold_at,fx_source:'GBP identity'});
  // USD/EUR conversions require a separately sourced historical daily rate.
  return sale;
}
// No network request (even quota) without separate authorization and confirmed data rights.
export async function fetchPsa10Page({authorizedIngestion=false,confirmedRights=false,apiKey,providerCardId,stream='initial',watermark,cursor,pageSize=20,reserve=100,fetchImpl=fetch}){
  if(authorizedIngestion!==true||confirmedRights!==true)throw new Error('Sold data ingestion blocked: approval and rights required');
  if(typeof apiKey!=='string'||!apiKey.trim())throw new Error('Missing private PkmnPrices API key');
  if(!validId(providerCardId)||!['initial','new','corrections'].includes(stream))throw new Error('Invalid provider request');
  if(stream!=='initial'&&!instant(watermark))throw new Error('Invalid incremental watermark');
  if(!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>20||!Number.isSafeInteger(reserve)||reserve<100)throw new Error('Invalid sold data credit budget');
  if(cursor!=null&&(typeof cursor!=='string'||!cursor.trim()||cursor.length>2048))throw new Error('Invalid provider cursor');
  // Quota is a zero-credit endpoint. All keys share the same daily allowance.
  const headers={'X-API-Key':apiKey,'Accept':'application/json','x-credits-source':'allowance'};
  const quotaResponse=await fetchImpl(new URL('https://api.pkmnprices.com/v1/quota'),{headers,signal:AbortSignal.timeout(10000),redirect:'error'});
  if(!quotaResponse.ok)throw new Error('Quota request failed HTTP '+quotaResponse.status);
  const quota=await quotaResponse.json();
  if(!paidPlans.has(String(quota?.plan).toLowerCase()))throw new Error('Sold data ingestion blocked: eligible paid plan required');
  if(!Number.isSafeInteger(quota.credits_remaining)||quota.credits_remaining<0)throw new Error('Invalid provider allowance');
  const limit=Math.min(pageSize,quota.credits_remaining-reserve);
  if(limit<1)throw new Error('Sold data ingestion blocked: allowance reserve reached');
  const url=new URL('https://api.pkmnprices.com/v1/cards/'+providerCardId+'/listings/ebay');
  for(const [k,v] of Object.entries({graded:'true',grader:'PSA',grade:'10',limit:String(limit)}))url.searchParams.set(k,v);
  // Correction polling must NOT filter out corrected non-PSA10 rows: consumers must reconcile/removal separately.
  if(stream==='corrections') {
    for(const k of ['graded','grader','grade'])url.searchParams.delete(k);
    url.searchParams.set('updated_since',watermark);
  }else if(stream==='new')url.searchParams.set('since',watermark);
  else url.searchParams.set('period','90d');
  if(cursor)url.searchParams.set('cursor',cursor);
  const response=await fetchImpl(url,{headers,signal:AbortSignal.timeout(20000),redirect:'error'});
  if(!response.ok)throw new Error('PkmnPrices request failed HTTP '+response.status);
  const body=await response.json();
  if(!Array.isArray(body?.data)||body.data.length>limit||!body.pagination||typeof body.pagination.has_more!=='boolean')throw new Error('Invalid provider payload');
  if(body.pagination.has_more&&(typeof body.pagination.next_cursor!=='string'||!body.pagination.next_cursor.trim()||body.pagination.next_cursor.length>2048||body.pagination.next_cursor===cursor))throw new Error('Missing/ repeated provider cursor');
  return {rows:body.data,nextCursor:body.pagination.has_more?body.pagination.next_cursor:null};
}
