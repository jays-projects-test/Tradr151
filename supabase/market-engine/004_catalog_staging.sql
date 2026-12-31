-- Private catalogue staging. Provider card IDs are candidates, not verified printings.
create table public.tradr_catalog_candidates (
  provider text not null check (provider='pkmnprices'),
  provider_card_id text not null check (provider_card_id ~ '^[1-9][0-9]{0,19}$'),
  language text not null check (language='en'),
  provider_set_id text not null check (provider_set_id ~ '^[1-9][0-9]{0,19}$'),
  set_name text not null check (length(btrim(set_name)) between 1 and 200),
  card_number text not null check (length(btrim(card_number)) between 1 and 64),
  card_name text not null check (length(btrim(card_name)) between 1 and 200),
  total_set_number text check (total_set_number is null or length(total_set_number) between 1 and 64),
  rarity text check (rarity is null or length(rarity) between 1 and 100),
  observed_at timestamptz not null default now(),
  primary key(provider,provider_card_id)
);
create table public.tradr_catalog_progress (
  provider text not null check (provider='pkmnprices'),
  language text not null check (language='en'),
  revision bigint not null default 0 check (revision>=0),
  next_cursor text check (next_cursor is null or length(next_cursor) between 1 and 2048),
  completed boolean not null default false,
  rows_seen bigint not null default 0 check (rows_seen>=0),
  updated_at timestamptz not null default now(),
  primary key(provider,language),
  check(not completed or next_cursor is null)
);
alter table public.tradr_catalog_candidates enable row level security;
alter table public.tradr_catalog_progress enable row level security;
revoke all on table public.tradr_catalog_candidates,public.tradr_catalog_progress from public,anon,authenticated;
grant select,insert,update on table public.tradr_catalog_candidates,public.tradr_catalog_progress to service_role;

-- Compare and swap revision under row lock. Writes and cursor advancement commit together.
-- No public caller access. The server caller must already possess the table grants.
create function public.tradr_commit_catalog_page(p_expected_revision bigint,p_rows jsonb,p_next_cursor text)
returns bigint
language plpgsql security invoker set search_path='' as $$
declare s public.tradr_catalog_progress%rowtype; n integer; new_revision bigint;
begin
  if p_expected_revision is null or p_expected_revision<0 or p_rows is null or jsonb_typeof(p_rows)<>'array' then
    raise exception 'invalid catalog input' using errcode='22023';
  end if;
  n:=jsonb_array_length(p_rows);
  if n>100 or (n=0 and p_next_cursor is not null) or (p_next_cursor is not null and length(p_next_cursor) not between 1 and 2048) then
    raise exception 'invalid catalog page' using errcode='22023';
  end if;
  insert into public.tradr_catalog_progress(provider,language) values ('pkmnprices','en') on conflict do nothing;
  select * into strict s from public.tradr_catalog_progress where provider='pkmnprices' and language='en' for update;
  if s.completed or s.revision<>p_expected_revision or (p_next_cursor is not null and p_next_cursor=s.next_cursor) then
    raise exception 'catalog checkpoint conflict' using errcode='40001';
  end if;
  if (select count(distinct x->>'provider_card_id') from jsonb_array_elements(p_rows) x)<>n then
    raise exception 'duplicate or missing card ID' using errcode='22023';
  end if;
  insert into public.tradr_catalog_candidates(provider,provider_card_id,language,provider_set_id,set_name,card_number,card_name,total_set_number,rarity)
  select 'pkmnprices',x->>'provider_card_id','en',x->>'provider_set_id',x->>'set_name',x->>'card_number',x->>'card_name',x->>'total_set_number',x->>'rarity'
  from jsonb_array_elements(p_rows) x
  on conflict (provider,provider_card_id) do update set
    provider_set_id=excluded.provider_set_id,set_name=excluded.set_name,card_number=excluded.card_number,
    card_name=excluded.card_name,total_set_number=excluded.total_set_number,rarity=excluded.rarity,observed_at=now();
  update public.tradr_catalog_progress set revision=revision+1,next_cursor=p_next_cursor,completed=(p_next_cursor is null),rows_seen=rows_seen+n,updated_at=now()
    where provider='pkmnprices' and language='en' returning revision into new_revision;
  return new_revision;
end $$;
revoke all on function public.tradr_commit_catalog_page(bigint,jsonb,text) from public,anon,authenticated;
grant execute on function public.tradr_commit_catalog_page(bigint,jsonb,text) to service_role;
comment on table public.tradr_catalog_candidates is 'Private provider catalogue candidates; no price, sale, variant, image or confirmed printing claims.';
