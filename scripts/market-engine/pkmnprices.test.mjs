import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePsa10Sale,fetchPsa10Page} from './pkmnprices.mjs';
// Synthetic inputs, never loaded as production market data.
const mapping={printing_id:'synthetic-id',attribution:'exact',verified_at:'2026-01-01',provider_variant:'Holofoil'};
const comp={id:123,title:'Fixture',attribution:'exact',variant:'Holofoil',grader:'PSA',grade:'10',grade_qualifier:null,currency:'USD',price:120,sale_type:'auction',sold_at:'2026-01-01',ingested_at:'2026-01-03T00:00:00Z',updated_at:null,listing_url:'https://www.ebay.com/itm/123456789012'};
test('exact verified PSA10 maps without inventing historical FX',()=>{const r=normalizePsa10Sale(comp,mapping);assert.equal(r.marketplace_sale_id,'123456789012');assert.equal(r.original_price,120);assert.equal(r.gbp_rate,undefined);});
test('rejects ambiguous prices, grades, variants, dates, and URLs',()=>{for(const bad of [{attribution:'shared'},{grade:'9'},{grader:'CGC'},{sale_type:null},{variant:'Reverse Holofoil'},{price:0},{price:Infinity},{sold_at:'2026-02-31'},{listing_url:'https://evil.example/itm/123456789012'},{grade_qualifier:'Pristine'}])assert.equal(normalizePsa10Sale({...comp,...bad},mapping),null);assert.equal(normalizePsa10Sale(comp,{...mapping,attribution:'unknown'}),null);});
test('GBP identity uses transaction date',()=>{const r=normalizePsa10Sale({...comp,currency:'GBP'},mapping);assert.equal(r.gbp_rate,1);assert.equal(r.fx_date,'2026-01-01');});
const approval={authorizedIngestion:true,confirmedRights:true,apiKey:'fixture',providerCardId:42};
const quotaResponse=(plan='pro',credits_remaining=500)=>({ok:true,json:async()=>({plan,credits_remaining,credits_balance:100000})});
const pageResponse=(data=[],pagination={has_more:false,next_cursor:null})=>({ok:true,json:async()=>({data,pagination})});
function mockProvider({plan='pro',remaining=500,page=pageResponse()}={}){
 const calls=[];
 const fetchImpl=async(url,options)=>{
  calls.push({url,options});
  assert.equal(options.headers['X-API-Key'],'fixture');assert.equal(options.headers['x-credits-source'],'allowance');assert.equal(options.redirect,'error');
  return url.pathname==='/v1/quota'?quotaResponse(plan,remaining):page;
 };
 return {calls,fetchImpl};
}
test('missing approval or rights makes zero requests, even to quota',async()=>{
 for(const flags of [{},{authorizedIngestion:true},{confirmedRights:true},{authorizedIngestion:'true',confirmedRights:true}]){
  const m=mockProvider();await assert.rejects(fetchPsa10Page({apiKey:'fixture',providerCardId:42,...flags,fetchImpl:m.fetchImpl}),/approval and rights/);assert.equal(m.calls.length,0);
 }
});
test('free and unknown plans cannot request sales even with prepaid balance',async()=>{
 for(const plan of ['free','unknown',null]){const m=mockProvider({plan});await assert.rejects(fetchPsa10Page({...approval,fetchImpl:m.fetchImpl}),/paid plan/);assert.equal(m.calls.length,1);}
});
test('allowance reserve is enforced despite prepaid balance',async()=>{
 for(const remaining of [0,99,100]){const m=mockProvider({remaining});await assert.rejects(fetchPsa10Page({...approval,fetchImpl:m.fetchImpl}),/reserve reached/);assert.equal(m.calls.length,1);}
});
test('bound page by remaining daily allowance; preserve correction stream',async()=>{
 const m=mockProvider({remaining:107});const out=await fetchPsa10Page({...approval,stream:'corrections',watermark:'2026-01-01T00:00:00Z',fetchImpl:m.fetchImpl});
 assert.equal(m.calls.length,2);const u=m.calls[1].url;assert.equal(u.searchParams.get('grade'),null);assert.equal(u.searchParams.get('graded'),null);assert.equal(u.searchParams.get('updated_since'),'2026-01-01T00:00:00Z');assert.equal(u.searchParams.get('limit'),'7');assert.equal(u.searchParams.has('apiKey'),false);assert.equal(out.nextCursor,null);
});
test('invalid request parameters fail before network',async()=>{
 for(const bad of [{apiKey:''},{pageSize:21},{reserve:99},{cursor:123},{providerCardId:0},{stream:'new'}]){
 const m=mockProvider();await assert.rejects(fetchPsa10Page({...approval,...bad,fetchImpl:m.fetchImpl}));assert.equal(m.calls.length,0);
 }
});
test('malformed quotas fail closed',async()=>{
 for(const remaining of [NaN,-1,'200',1.25]){const m=mockProvider({remaining});await assert.rejects(fetchPsa10Page({...approval,fetchImpl:m.fetchImpl}),/Invalid provider allowance/);assert.equal(m.calls.length,1);}
});
test('oversized page and repeated cursor rejected without retry',async()=>{
 for(const [page,cursor,match] of [[pageResponse(Array(21).fill(comp)),undefined,/Invalid provider payload/],[pageResponse([],{has_more:true,next_cursor:'x'}),'x',/cursor/]]){
 const m=mockProvider({page});await assert.rejects(fetchPsa10Page({...approval,cursor,fetchImpl:m.fetchImpl}),match);assert.equal(m.calls.length,2);
 }
});
test('429 terminates without retry or prepaid fallback',async()=>{
 const m=mockProvider({page:{ok:false,status:429}});await assert.rejects(fetchPsa10Page({...approval,fetchImpl:m.fetchImpl}),/429/);assert.equal(m.calls.length,2);
});
test('normal initial and incremental requests remain bounded',async()=>{
 for(const stream of ['initial','new']){const m=mockProvider({page:pageResponse([comp],{has_more:true,next_cursor:'next'})});const out=await fetchPsa10Page({...approval,stream,watermark:'2026-01-01T00:00:00Z',pageSize:3,fetchImpl:m.fetchImpl});const q=m.calls[1].url.searchParams;assert.equal(q.get('grade'),'10');assert.equal(q.get('limit'),'3');assert.equal(q.get(stream==='initial'?'period':'since'),stream==='initial'?'90d':'2026-01-01T00:00:00Z');assert.equal(out.nextCursor,'next');}
});
