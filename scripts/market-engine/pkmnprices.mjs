// Server-side only. No API credentials, fixture values or provider dumps belong in the repository.
// PkmnPrices docs: https://www.pkmnprices.com/docs/ebay-listings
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
export async function fetchPsa10Page({apiKey,providerCardId,stream='initial',watermark,cursor,fetchImpl=fetch}){
  if(typeof apiKey!=='string'||!apiKey.trim())throw new Error('Missing private PkmnPrices API key');
  if(!validId(providerCardId)||!['initial','new','corrections'].includes(stream))throw new Error('Invalid provider request');
  if(stream!=='initial'&&!instant(watermark))throw new Error('Invalid incremental watermark');
  const url=new URL('https://api.pkmnprices.com/v1/cards/'+providerCardId+'/listings/ebay');
  for(const [k,v] of Object.entries({graded:'true',grader:'PSA',grade:'10',limit:'20'}))url.searchParams.set(k,v);
  // Correction polling must NOT filter out corrected non-PSA10 rows: consumers must reconcile/removal separately.
  if(stream==='corrections') {
    for(const k of ['graded','grader','grade'])url.searchParams.delete(k);
    url.searchParams.set('updated_since',watermark);
  }else if(stream==='new')url.searchParams.set('since',watermark);
  else url.searchParams.set('period','90d');
  if(cursor)url.searchParams.set('cursor',cursor);
  const response=await fetchImpl(url,{headers:{'X-API-Key':apiKey,'Accept':'application/json'},signal:AbortSignal.timeout(20000),redirect:'error'});
  if(!response.ok)throw new Error('PkmnPrices request failed HTTP '+response.status);
  const body=await response.json();
  if(!Array.isArray(body.data)||!body.pagination||typeof body.pagination.has_more!=='boolean')throw new Error('Invalid provider payload');
  if(body.pagination.has_more&&(!body.pagination.next_cursor||body.pagination.next_cursor===cursor))throw new Error('Missing/ repeated provider cursor');
  return {rows:body.data,nextCursor:body.pagination.has_more?body.pagination.next_cursor:null};
}
