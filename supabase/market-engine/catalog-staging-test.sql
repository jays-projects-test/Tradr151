begin;
do $$
declare row1 jsonb:='[{"provider_card_id":"999001","provider_set_id":"999","set_name":"Synthetic set","card_number":"001","card_name":"Synthetic card","total_set_number":"10"}]'; rev bigint;
begin
 if exists(select 1 from public.tradr_catalog_progress where provider='pkmnprices' and language='en') then raise exception 'test requires empty pilot checkpoint'; end if;
 rev:=public.tradr_commit_catalog_page(0,row1,'synthetic-cursor-1');
 if rev<>1 then raise exception 'first commit revision mismatch'; end if;
 begin
  perform public.tradr_commit_catalog_page(0,row1,'synthetic-stale');
  raise exception 'stale revision not rejected';
 exception when serialization_failure then null;
 end;
 begin
  perform public.tradr_commit_catalog_page(1,row1||row1,'synthetic-duplicate');
  raise exception 'duplicate page not rejected';
 exception when invalid_parameter_value then null;
 end;
 begin
  perform public.tradr_commit_catalog_page(1,'[{"provider_card_id":"999002"}]','synthetic-invalid');
  raise exception 'invalid record not rejected';
 exception when not_null_violation then null;
 end;
 if (select revision from public.tradr_catalog_progress where provider='pkmnprices')<>1 then raise exception 'failed page advanced checkpoint'; end if;
 rev:=public.tradr_commit_catalog_page(1,row1,null);
 if rev<>2 or (select count(*) from public.tradr_catalog_candidates where provider_card_id='999001')<>1 then raise exception 'retry or upsert failed'; end if;
 if not (select completed from public.tradr_catalog_progress where provider='pkmnprices') then raise exception 'completion missing'; end if;
 if has_table_privilege('anon','public.tradr_catalog_candidates','SELECT') or has_table_privilege('authenticated','public.tradr_catalog_candidates','SELECT') or has_function_privilege('anon','public.tradr_commit_catalog_page(bigint,jsonb,text)','EXECUTE') or has_function_privilege('authenticated','public.tradr_commit_catalog_page(bigint,jsonb,text)','EXECUTE') or not has_function_privilege('service_role','public.tradr_commit_catalog_page(bigint,jsonb,text)','EXECUTE') then raise exception 'incorrect access grants'; end if;
end $$;
select 'catalogue atomic checkpoint, duplicate, stale revision, invalid record and permission tests passed' as result;
rollback;
