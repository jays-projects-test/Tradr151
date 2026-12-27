-- Rollback-only test; synthetic prices never persist.
begin;
do $$
declare p uuid; sparse uuid; w record;
begin
 insert into public.tradr_market_printings(printing_key,language,set_key,set_name,card_number,card_name,edition,finish)
 values ('__window_test__'||gen_random_uuid(),'en','__window_test__','Fixture','A','Test only','first','holo') returning id into p;
 insert into public.tradr_market_printings(printing_key,language,set_key,set_name,card_number,card_name,edition,finish)
 values ('__window_test__'||gen_random_uuid(),'en','__window_test__','Fixture','B','Test only','first','holo') returning id into sparse;
 insert into public.tradr_market_sales(printing_id,marketplace,marketplace_sale_id,provider,provider_sale_id,sale_type,attribution,grader,grade,sold_at,original_price,currency)
 select p,'__test__',gen_random_uuid()::text,'__test__',gen_random_uuid()::text,'fixed_price','exact','PSA',10,now()-make_interval(days=>age),price,'GBP'
 from (values(1,100),(2,200),(3,300),(8,50),(9,100),(10,150)) as x(age,price);
 insert into public.tradr_market_sales(printing_id,marketplace,marketplace_sale_id,provider,provider_sale_id,sale_type,attribution,grader,grade,sold_at,original_price,currency,invalidated_at,invalidation_reason,grade_qualifier)
 select p,'__test__',gen_random_uuid()::text,'__test__',gen_random_uuid()::text,'fixed_price',attribution,'PSA',10,now()-make_interval(days=>age),999,currency,inv,reason,qualifier
 from (values('exact',1,'GBP',now(),'source correction',null),('exact',1,'GBP',null,null,'OC'),('exact',1,'USD',null,null,null),('exact',-1,'GBP',null,null,null),('shared',1,'GBP',null,null,null)) as x(attribution,age,currency,inv,reason,qualifier);
 insert into public.tradr_market_sales(printing_id,marketplace,marketplace_sale_id,provider,provider_sale_id,sale_type,attribution,grader,grade,sold_at,original_price,currency)
 select sparse,'__test__',gen_random_uuid()::text,'__test__',gen_random_uuid()::text,'fixed_price','exact','PSA',10,now()-interval '1 day',price,'GBP'
 from (values(100),(200)) x(price);
 select * into strict w from public.tradr_market_psa10_windows where printing_id=p and window_days=7;
 if w.sample_count<>3 or w.prior_sample_count<>3 or w.median_gbp<>200 or w.average_gbp<>200 or w.prior_median_gbp<>100 or w.median_change_pct<>100 then raise exception '7-day price window mismatch: %',w; end if;
 select * into strict w from public.tradr_market_psa10_windows where printing_id=p and window_days=30;
 if w.sample_count<>6 or w.prior_sample_count<>0 or w.median_gbp<>125 or w.median_change_pct is not null then raise exception '30-day price window mismatch: %',w; end if;
 select * into strict w from public.tradr_market_psa10_30d where printing_id=p;
 if w.sample_count<>6 or w.median_gbp<>125 then raise exception 'legacy 30-day view mismatch'; end if;
 if (select count(*) from public.tradr_market_psa10_windows where printing_id=p)<>4 then raise exception 'missing historical windows'; end if;
 if exists(select 1 from public.tradr_market_psa10_windows where printing_id=sparse and (median_gbp is not null or average_gbp is not null or median_change_pct is not null)) then raise exception 'low sample suppression failed'; end if;
 if has_table_privilege('anon','public.tradr_market_psa10_windows','SELECT') or has_table_privilege('authenticated','public.tradr_market_psa10_windows','SELECT') or not has_table_privilege('service_role','public.tradr_market_psa10_windows','SELECT') then raise exception 'window access controls mismatch'; end if;
end $$;
select 'market windows, invalidation, sample suppression and permissions passed' as result;
rollback;
