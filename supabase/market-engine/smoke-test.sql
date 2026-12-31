-- Smoke test: synthetic inputs are rolled back; never present these as real sales.
begin;
do $$
declare p uuid; result record;
begin
 insert into public.tradr_market_printings(printing_key,language,set_key,set_name,card_number,card_name,edition,finish)
 values ('__tradr_test__'||gen_random_uuid(),'en','__test__','Test only','TEST','Test only','first','holo') returning id into p;
 insert into public.tradr_market_sales(printing_id,marketplace,marketplace_sale_id,provider,provider_sale_id,sale_type,attribution,grader,grade,sold_at,original_price,currency)
 select p,'__test__',gen_random_uuid()::text,'__test__',gen_random_uuid()::text,'fixed_price','exact','PSA',10,now()-interval '1 day',amount,'GBP' from unnest(array[100,200,300]) amount;
 insert into public.tradr_market_sales(printing_id,marketplace,marketplace_sale_id,provider,provider_sale_id,sale_type,attribution,grader,grade,sold_at,original_price,currency)
 values (p,'__test__',gen_random_uuid()::text,'__test__',gen_random_uuid()::text,'fixed_price','shared','PSA',10,now(),999,'GBP'),
 (p,'__test__',gen_random_uuid()::text,'__test__',gen_random_uuid()::text,'fixed_price','exact','PSA',9,now(),999,'GBP'),
 (p,'__test__',gen_random_uuid()::text,'__test__',gen_random_uuid()::text,'fixed_price','exact','PSA',10,now()-interval '31 days',999,'GBP'),
 (p,'__test__',gen_random_uuid()::text,'__test__',gen_random_uuid()::text,'fixed_price','exact','PSA',10,now(),999,'USD');
 insert into public.tradr_market_quotes(printing_id,provider,quote_kind,grader,grade,observed_at,currency,amount)
 values (p,'__test__','guide','PSA',10,now(),'GBP',999);
 select * into result from public.tradr_market_psa10_30d where printing_id=p;
 if result.sample_count<>3 or result.median_gbp<>200 or result.average_gbp<>200 then raise exception 'PSA10 aggregate mismatch'; end if;
 if has_table_privilege('anon','public.tradr_market_sales','SELECT') or has_table_privilege('authenticated','public.tradr_market_sales','SELECT')
 or has_table_privilege('anon','public.tradr_market_psa10_30d','SELECT') or has_table_privilege('authenticated','public.tradr_market_psa10_30d','SELECT')
 or not has_table_privilege('service_role','public.tradr_market_sales','INSERT') then raise exception 'Access controls mismatch'; end if;
end $$;
select 'market engine smoke test passed; rolling back fixture' as result;
rollback;
