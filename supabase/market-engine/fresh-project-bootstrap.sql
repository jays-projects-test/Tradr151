-- Tradr151 fresh-project bootstrap (run once on a verified empty project).
-- This is an alternative to running supabase.sql and 001_foundation.sql separately.
-- No secrets or production data. Stop if the target project already contains these objects.
begin;
-- Run in Supabase > SQL Editor. One private workspace per authenticated user.
create table if not exists public.workspaces (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.workspaces enable row level security;
create policy "select own workspace" on public.workspaces for select to authenticated using (auth.uid() = user_id);
create policy "insert own workspace" on public.workspaces for insert to authenticated with check (auth.uid() = user_id);
create policy "update own workspace" on public.workspaces for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

revoke all on table public.workspaces from public,anon,authenticated;
grant select,insert,update on table public.workspaces to authenticated;
grant select,insert,update,delete on table public.workspaces to service_role;
-- Tradr151 market engine foundation. All raw/provider records are server-only.
-- Existing public.workspaces and other application objects are intentionally untouched.
create table public.tradr_market_printings (
  id uuid primary key default gen_random_uuid(),
  printing_key text not null unique check (length(btrim(printing_key)) > 0),
  language text not null check (language in ('en','ja','de','es','fr','it','pt','ko','zh','id','th','other')),
  set_key text not null,
  set_name text not null,
  card_number text not null,
  card_name text not null,
  edition text not null check (edition in ('first','unlimited','not_applicable','other')),
  finish text not null check (finish in ('normal','holo','reverse_holo','other')),
  printing_details text not null default '',
  created_at timestamptz not null default now(),
  unique (language,set_key,card_number,edition,finish,printing_details)
);
create table public.tradr_market_provider_ids (
  provider text not null,
  provider_card_id text not null,
  provider_variant text not null,
  printing_id uuid not null references public.tradr_market_printings(id),
  attribution text not null check (attribution in ('exact','shared','unknown')),
  verified_at timestamptz,
  primary key(provider,provider_card_id,provider_variant,printing_id),
  check (attribution <> 'exact' or verified_at is not null)
);
create unique index tradr_provider_exact_mapping on public.tradr_market_provider_ids(provider,provider_card_id,provider_variant) where attribution='exact';
create index tradr_provider_printing_idx on public.tradr_market_provider_ids(printing_id);
create table public.tradr_market_sales (
  id uuid primary key default gen_random_uuid(),
  printing_id uuid not null references public.tradr_market_printings(id),
  marketplace text not null,
  marketplace_sale_id text not null check (length(btrim(marketplace_sale_id)) > 0),
  provider text not null,
  provider_sale_id text not null,
  provider_ingested_at timestamptz,
  provider_updated_at timestamptz,
  source_url text,
  sale_type text not null check (sale_type in ('auction','fixed_price','best_offer_accepted','other_verified')),
  grade_qualifier text,
  attribution text not null check (attribution in ('exact','shared','unknown')),
  grader text not null check (grader=upper(grader)),
  grade numeric(3,1),
  sold_at timestamptz not null,
  observed_at timestamptz not null default now(),
  original_price numeric(16,2) not null check (original_price>0 and original_price<1000000000),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  gbp_rate numeric(18,9) check (gbp_rate>0 and gbp_rate<1000000),
  fx_date date,
  fx_source text,
  check ((grader='RAW' and grade is null) or (grader<>'RAW' and grade between 1 and 10 and grade is not null)),
  check ((gbp_rate is null and fx_date is null and fx_source is null) or (gbp_rate is not null and fx_date is not null and fx_source is not null)),
  check (currency<>'GBP' or gbp_rate is null or gbp_rate=1),
  check (fx_date is null or fx_date=(sold_at at time zone 'UTC')::date),
  unique (marketplace,marketplace_sale_id),
  unique (provider,provider_sale_id)
);
create index tradr_sales_printing_grade_date_idx on public.tradr_market_sales(printing_id,grader,grade,sold_at desc);
create index tradr_sales_psa10_exact_idx on public.tradr_market_sales(sold_at desc,printing_id) where grader='PSA' and grade=10 and attribution='exact';
create table public.tradr_market_quotes (
  id uuid primary key default gen_random_uuid(),
  printing_id uuid not null references public.tradr_market_printings(id),
  provider text not null,
  quote_kind text not null check (quote_kind in ('guide','asking')),
  grader text not null check (grader=upper(grader)),
  grade numeric(3,1),
  observed_at timestamptz not null,
  provider_updated_at timestamptz,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  amount numeric(16,2) not null check (amount>0 and amount<1000000000),
  check ((grader='RAW' and grade is null) or (grader<>'RAW' and grade between 1 and 10 and grade is not null)),
  unique nulls not distinct (printing_id,provider,quote_kind,grader,grade,observed_at,currency)
);
create index tradr_quotes_printing_date_idx on public.tradr_market_quotes(printing_id,observed_at desc);
create table public.tradr_market_population (
  printing_id uuid not null references public.tradr_market_printings(id),
  grader text not null check (grader=upper(grader) and grader<>'RAW'),
  provider text not null,
  as_of_date date not null,
  total_graded integer not null check (total_graded>=0),
  gem_count integer not null check (gem_count>=0 and gem_count<=total_graded),
  gem_grade_label text not null,
  primary key(printing_id,grader,provider,as_of_date)
);
create table public.tradr_market_ingestion_runs (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  job_kind text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running','success','partial','failed')),
  received_count integer not null default 0 check (received_count>=0),
  accepted_count integer not null default 0 check (accepted_count>=0 and accepted_count<=received_count),
  error_summary text,
  check (finished_at is null or finished_at>=started_at)
);
create index tradr_ingestion_provider_date_idx on public.tradr_market_ingestion_runs(provider,started_at desc);
create table public.tradr_market_ingestion_cursors (
  provider text not null,
  stream_key text not null,
  cursor_value text not null,
  updated_at timestamptz not null default now(),
  primary key(provider,stream_key)
);
-- Private analytics: only exact, dated completed PSA 10 sales with a known GBP amount.
-- Show sample counts, suppress valuations below 3 observations; guide/ask prices are excluded.
create view public.tradr_market_psa10_30d with (security_invoker=true) as
with eligible as (
  select printing_id, sold_at,
         case when currency='GBP' then original_price else original_price*gbp_rate end as amount_gbp
  from public.tradr_market_sales
  where attribution='exact' and grader='PSA' and grade=10
    and sold_at>=now()-interval '30 days' and sold_at<=now()
    and (currency='GBP' or gbp_rate is not null)
)
select printing_id, count(*) as sample_count, max(sold_at) as last_sold_at,
       case when count(*)>=3 then round(avg(amount_gbp),2) end as average_gbp,
       case when count(*)>=3 then round((percentile_cont(0.5) within group (order by amount_gbp))::numeric,2) end as median_gbp
from eligible group by printing_id;
-- Revoke Supabase's automatic grants to browser roles and require server credentials.
do $$
declare t text;
begin
 foreach t in array array['tradr_market_printings','tradr_market_provider_ids','tradr_market_sales','tradr_market_quotes','tradr_market_population','tradr_market_ingestion_runs','tradr_market_ingestion_cursors'] loop
   execute format('alter table public.%I enable row level security',t);
   execute format('revoke all on table public.%I from public, anon, authenticated',t);
   execute format('grant select,insert,update,delete on table public.%I to service_role',t);
 end loop;
end $$;
revoke all on table public.tradr_market_psa10_30d from public,anon,authenticated;
grant select on table public.tradr_market_psa10_30d to service_role;
comment on view public.tradr_market_psa10_30d is 'Server-only, PSA 10 exact completed-sale rolling 30-day estimates in GBP; sample minimum 3. No guide or asking quotes.';

commit;
