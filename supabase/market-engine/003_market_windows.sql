-- Market analytics expansion: private historical windows and reversible sale invalidation.
-- A corrected/removed provider transaction is retained for audit but excluded from prices.
alter table public.tradr_market_sales
  add column invalidated_at timestamptz,
  add column invalidation_reason text,
  add constraint tradr_invalidation_metadata check (
    (invalidated_at is null and invalidation_reason is null)
    or (invalidated_at is not null and nullif(btrim(invalidation_reason),'') is not null)
  );

create or replace view public.tradr_market_psa10_30d with (security_invoker=true) as
with eligible as (
  select printing_id, sold_at,
         case when currency='GBP' then original_price else original_price*gbp_rate end as amount_gbp
  from public.tradr_market_sales
  where attribution='exact' and grader='PSA' and grade=10 and grade_qualifier is null
    and invalidated_at is null
    and sold_at>=now()-interval '30 days' and sold_at<=now()
    and (currency='GBP' or gbp_rate is not null)
)
select printing_id, count(*) as sample_count, max(sold_at) as last_sold_at,
       case when count(*)>=3 then round(avg(amount_gbp),2) end as average_gbp,
       case when count(*)>=3 then round((percentile_cont(0.5) within group (order by amount_gbp))::numeric,2) end as median_gbp
from eligible group by printing_id;

create view public.tradr_market_psa10_windows with (security_invoker=true) as
with eligible as (
  select printing_id,sold_at,
    case when currency='GBP' then original_price else original_price*gbp_rate end as amount_gbp
  from public.tradr_market_sales
  where attribution='exact' and grader='PSA' and grade=10 and grade_qualifier is null
    and invalidated_at is null and sold_at>=now()-interval '730 days' and sold_at<=now()
    and (currency='GBP' or gbp_rate is not null)
), windowed as (
  select printing_id, days, sold_at,amount_gbp,
    sold_at>=now()-make_interval(days=>days) as is_current
  from eligible cross join (values (7),(30),(90),(365)) as w(days)
  where sold_at>=now()-make_interval(days=>days*2)
), metrics as (
 select printing_id, days as window_days,
   count(*) filter (where is_current) as sample_count,
   count(*) filter (where not is_current) as prior_sample_count,
   max(sold_at) filter (where is_current) as last_sold_at,
   avg(amount_gbp) filter (where is_current) as avg_gbp,
   (percentile_cont(0.5) within group(order by amount_gbp) filter (where is_current))::numeric as med_gbp,
   (percentile_cont(0.5) within group(order by amount_gbp) filter (where not is_current))::numeric as prior_med_gbp
 from windowed group by printing_id, days
)
select printing_id,window_days,sample_count,prior_sample_count,last_sold_at,
  case when sample_count>=3 then round(avg_gbp,2) end as average_gbp,
  case when sample_count>=3 then round(med_gbp,2) end as median_gbp,
  case when prior_sample_count>=3 then round(prior_med_gbp,2) end as prior_median_gbp,
  case when sample_count>=3 and prior_sample_count>=3 and prior_med_gbp>0
       then round(100*(med_gbp/prior_med_gbp-1),2) end as median_change_pct
from metrics;
revoke all on table public.tradr_market_psa10_30d,public.tradr_market_psa10_windows from public,anon,authenticated;
grant select on table public.tradr_market_psa10_30d,public.tradr_market_psa10_windows to service_role;
comment on view public.tradr_market_psa10_windows is 'Server-only observed exact PSA10 completed sale windows: current and immediately preceding periods; median change only with >=3 samples in each. Excludes invalidated, qualified grades and missing FX. Missing rows are no data.';
