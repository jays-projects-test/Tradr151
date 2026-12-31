// Internal provider diagnostic. No raw credentials, response bodies, or provider card data are returned or logged.
const reply=(status:number,body:Record<string,unknown>)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async (req:Request)=>{
  if(req.method!=="POST")return reply(405,{ok:false,error:"method_not_allowed"});
  // Gateway JWT verification MUST remain enabled. Decode only to reject other roles;
  // the Data API independently validates the original caller's JWT and permissions.
  const authorization=req.headers.get("Authorization")??"";
  const token=authorization.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i)?.[1];
  if(!token || token.length>8192)return reply(403,{ok:false,error:"forbidden"});
  try {
    const payload=token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/");
    const claims=JSON.parse(atob(payload.padEnd(Math.ceil(payload.length/4)*4,"=")));
    if(claims.role!=="service_role")return reply(403,{ok:false,error:"forbidden"});
    const url=Deno.env.get("SUPABASE_URL");
    const anon=Deno.env.get("SUPABASE_ANON_KEY");
    if(!url||!anon)return reply(503,{ok:false,error:"authorization_check_not_configured"});
    const proof=new URL("/rest/v1/tradr_market_ingestion_cursors",url);
    proof.searchParams.set("select","provider");
    proof.searchParams.set("limit","0");
    // Never use an embedded admin credential for this check. The caller must possess
    // the rights to read a private service-only table, and zero rows are requested.
    const checked=await fetch(proof,{headers:{apikey:anon,Authorization:"Bearer "+token,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(5000)});
    if(!checked.ok)return reply(403,{ok:false,error:"forbidden"});
    const rows=await checked.json();
    if(!Array.isArray(rows)||rows.length!==0)return reply(403,{ok:false,error:"forbidden"});
  }catch{return reply(403,{ok:false,error:"forbidden"});}
  const key=Deno.env.get("PKMNPRICES_API_KEY");
  if(!key)return reply(503,{ok:false,error:"provider_secret_missing"});
  try {
    const headers={"X-API-Key":key,"Accept":"application/json"};
    const quota=await fetch("https://api.pkmnprices.com/v1/quota",{headers,redirect:"error",signal:AbortSignal.timeout(6000)});
    if(!quota.ok)return reply(502,{ok:false,error:"provider_quota_failed",upstream_status:quota.status});
    const q=await quota.json();
    if(typeof q.plan!=="string"||!Number.isFinite(q.credits_limit)||!Number.isFinite(q.credits_remaining))return reply(502,{ok:false,error:"unexpected_quota_shape"});
    const plan=["free","pro","scale","business"].includes(q.plan.toLowerCase())?q.plan.toLowerCase():"unknown";
    if(q.credits_remaining<1)return reply(200,{ok:true,plan,credits_limit:q.credits_limit,credits_remaining:q.credits_remaining,catalogue_test:"skipped_no_daily_credits"});
    const cards=await fetch("https://api.pkmnprices.com/v1/cards?language=English&per_page=1",{headers,redirect:"error",signal:AbortSignal.timeout(6000)});
    if(!cards.ok)return reply(502,{ok:false,error:"provider_catalogue_failed",upstream_status:cards.status,plan});
    const data=await cards.json();
    if(!Array.isArray(data.data)||data.data.length!==1||!data.data[0]?.id)return reply(502,{ok:false,error:"unexpected_catalogue_shape",plan});
    return reply(200,{ok:true,plan,credits_limit:q.credits_limit,credits_remaining_before_test:q.credits_remaining,catalogue_test:"passed",catalogue_rows_tested:1});
  }catch{return reply(502,{ok:false,error:"provider_unreachable_or_invalid_response"});}
});