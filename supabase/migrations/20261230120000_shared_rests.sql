-- The group rests together (plan 20261229_plan_shared_rest.md, step 3).
--
-- - campaign_rests: a rest a DM role prepares (`open`) and then lets pass
--   (`started`). At most one of a campaign is open. How long it lasts and when
--   it begins in the game is encrypted with the campaign key.
-- - campaign_rest_characters: who takes part, whether they are ready, whether
--   their owner's browser has taken the rest over into the sheet, and what the
--   rest brings them, encrypted likewise.
--
-- Members read both and write only through the functions below. `terms` counts
-- how often a short rest became a long one or back: whoever was ready agreed
-- to the terms of that moment, so a change takes it back, and an answer to
-- terms that are gone is refused.
--
-- A started rest stays until every character has taken it over, at most 30
-- days. Whoever comes back later finds none and keeps the sheet as it was.

create table public.campaign_rests (
  id           uuid primary key,
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  created_by   uuid references auth.users(id) on delete set null,
  status       text not null default 'open' check (status in ('open', 'started')),
  revision     integer not null default 1 check (revision > 0),
  terms        integer not null default 1 check (terms > 0),
  key_version  integer not null check (key_version > 0),
  iv           bytea not null check (octet_length(iv) = 12),
  ciphertext   bytea not null check (octet_length(ciphertext) = 1024),
  created_at   timestamptz not null default now(),
  started_at   timestamptz,
  constraint campaign_rests_started check ((status = 'started') = (started_at is not null))
);
comment on table public.campaign_rests is
  'Rests of the whole group: prepared, then started by DM roles; length and time in the game are encrypted. Written only by functions.';

create unique index idx_campaign_rests_open on public.campaign_rests (campaign_id) where status = 'open';
create index idx_campaign_rests_campaign on public.campaign_rests (campaign_id, started_at);
create index idx_campaign_rests_created_by on public.campaign_rests (created_by);

create table public.campaign_rest_characters (
  rest_id       uuid not null references public.campaign_rests(id) on delete cascade,
  character_id  uuid not null references public.characters(id) on delete cascade,
  campaign_id   uuid not null references public.campaigns(id) on delete cascade,
  -- waiting and ready: the owner is there; added: a DM role takes them along; out: a DM role left them out
  state         text not null check (state in ('waiting', 'ready', 'added', 'out')),
  key_version   integer check (key_version > 0),
  iv            bytea check (octet_length(iv) = 12),
  ciphertext    bytea check (octet_length(ciphertext) in (1024, 4096)),
  taken_at      timestamptz,
  primary key (rest_id, character_id),
  constraint campaign_rest_characters_gains check ((key_version is null) = (iv is null) and (iv is null) = (ciphertext is null))
);
comment on table public.campaign_rest_characters is
  'Who takes part in a rest of the group, who is ready and whose sheet holds it; what it brings them is encrypted. Written only by functions.';

create index idx_campaign_rest_characters_character on public.campaign_rest_characters (character_id);
create index idx_campaign_rest_characters_campaign on public.campaign_rest_characters (campaign_id);

alter table public.campaign_rests enable row level security;
alter table public.campaign_rest_characters enable row level security;
revoke all on public.campaign_rests, public.campaign_rest_characters from public, anon, authenticated;
grant select on public.campaign_rests, public.campaign_rest_characters to authenticated;

create policy campaign_rests_select on public.campaign_rests
  for select to authenticated using (private.is_campaign_member(campaign_id));
create policy campaign_rest_characters_select on public.campaign_rest_characters
  for select to authenticated using (private.is_campaign_member(campaign_id));

create trigger enforce_storage_quota
  after insert or update or delete on public.campaign_rests
  for each row execute function private.enforce_storage_quota('campaign', 'campaign_id', 'iv', 'ciphertext');
create trigger enforce_storage_quota
  after insert or update or delete on public.campaign_rest_characters
  for each row execute function private.enforce_storage_quota('campaign', 'campaign_id', 'iv', 'ciphertext');
create trigger broadcast_change
  after insert or update or delete on public.campaign_rests
  for each row execute function private.broadcast_change();
create trigger broadcast_change
  after insert or update or delete on public.campaign_rest_characters
  for each row execute function private.broadcast_change();

/* A character that left the campaign or became an NPC rests no more with the group */
create function private.drop_rest_characters()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.campaign_rest_characters r where r.character_id = new.id;
  return null;
end;
$$;
revoke all on function private.drop_rest_characters() from public, anon, authenticated;

create trigger drop_rest_characters
  after update of campaign_id, kind on public.characters
  for each row
  when (old.campaign_id is distinct from new.campaign_id or old.kind is distinct from new.kind)
  execute function private.drop_rest_characters();

/* The open rest a DM role is about to change, held until the end of the transaction */
create function private.held_open_rest(p_rest_id uuid, p_revision integer)
returns public.campaign_rests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rest public.campaign_rests;
begin
  select r.* into v_rest from public.campaign_rests r where r.id = p_rest_id for update;
  if not found or not private.is_campaign_dm(v_rest.campaign_id) then
    raise exception 'Only DM roles lead a rest' using errcode = '42501';
  end if;
  if v_rest.status <> 'open' or v_rest.revision is distinct from p_revision then
    raise exception 'The rest changed in the meantime' using errcode = '40001', detail = 'rest_changed';
  end if;
  return v_rest;
end;
$$;
revoke all on function private.held_open_rest(uuid, integer) from public, anon, authenticated;

create function public.open_campaign_rest(p_campaign_id uuid, p_rest_id uuid, p_key_version integer, p_iv bytea, p_ciphertext bytea)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not coalesce(private.is_campaign_dm(p_campaign_id), false) then
    raise exception 'Only DM roles lead a rest' using errcode = '42501';
  end if;
  insert into public.campaign_rests (id, campaign_id, created_by, key_version, iv, ciphertext)
  values (p_rest_id, p_campaign_id, (select auth.uid()), p_key_version, p_iv, p_ciphertext)
  on conflict do nothing;
  if not found then
    raise exception 'A rest is open already' using errcode = '40001', detail = 'rest_changed';
  end if;
end;
$$;

/* `p_new_terms`: a short rest became a long one or back, so nobody has agreed to it yet */
create function public.revise_campaign_rest(p_rest_id uuid, p_revision integer, p_new_terms boolean, p_key_version integer, p_iv bytea, p_ciphertext bytea)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.held_open_rest(p_rest_id, p_revision);
  update public.campaign_rests r
     set revision = r.revision + 1,
         terms = r.terms + case when p_new_terms then 1 else 0 end,
         key_version = p_key_version, iv = p_iv, ciphertext = p_ciphertext
   where r.id = p_rest_id;
  if p_new_terms then
    update public.campaign_rest_characters c set state = 'waiting' where c.rest_id = p_rest_id and c.state = 'ready';
  end if;
end;
$$;

/* Lets the time pass; from now on every participant's browser takes the rest over */
create function public.start_campaign_rest(p_rest_id uuid, p_revision integer)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rest public.campaign_rests;
  -- Later than every rest before it, to the millisecond browsers count in: sheets tell by it which ones they hold
  v_at timestamptz;
begin
  v_rest := private.held_open_rest(p_rest_id, p_revision);
  select greatest(date_trunc('milliseconds', clock_timestamp()), max(r.started_at) + interval '1 millisecond') into v_at
    from public.campaign_rests r where r.campaign_id = v_rest.campaign_id and r.status = 'started';
  update public.campaign_rests r set status = 'started', started_at = v_at where r.id = p_rest_id;
  delete from public.campaign_rest_characters c where c.rest_id = p_rest_id and c.state = 'out';
  -- Whoever stays away for that long needs no more than the newest ones
  delete from public.campaign_rests r
   where r.campaign_id = v_rest.campaign_id and r.status = 'started'
     and r.id not in (
       select k.id from public.campaign_rests k
        where k.campaign_id = v_rest.campaign_id and k.status = 'started'
        order by k.started_at desc limit 30
     );
  return v_at;
end;
$$;

create function public.cancel_campaign_rest(p_rest_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.campaign_rests r where r.id = p_rest_id and r.status = 'open' and private.is_campaign_dm(r.campaign_id);
  if not found then
    raise exception 'No open rest' using errcode = '40001', detail = 'rest_changed';
  end if;
end;
$$;

/*
 * Where a character stands before the rest starts. Its owner says whether they
 * are ready, a DM role takes it along or leaves it out. `p_ciphertext` null
 * keeps what the rest brings as it is known.
 */
create function public.place_rest_character(
  p_rest_id uuid,
  p_character_id uuid,
  p_state text,
  p_terms integer,
  p_key_version integer default null,
  p_iv bytea default null,
  p_ciphertext bytea default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rest public.campaign_rests;
  v_owner uuid;
  v_before text;
begin
  select r.* into v_rest from public.campaign_rests r where r.id = p_rest_id for update;
  if not found or not private.is_campaign_member(v_rest.campaign_id) then
    raise exception 'Rest not found' using errcode = '42501';
  end if;
  select c.owner_id into v_owner from public.characters c
   where c.id = p_character_id and c.campaign_id = v_rest.campaign_id and c.kind = 'pc' and c.status = 'complete';
  if not found then
    raise exception 'Only characters of the campaign rest with the group' using errcode = '42501';
  end if;
  if p_state in ('waiting', 'ready') then
    if v_owner is distinct from (select auth.uid()) then
      raise exception 'Only the player says that they are ready' using errcode = '42501';
    end if;
  elsif p_state is null or p_state not in ('added', 'out') or not private.is_campaign_dm(v_rest.campaign_id) then
    raise exception 'Only DM roles take characters along' using errcode = '42501';
  end if;
  if v_rest.status <> 'open' or (p_state = 'ready' and v_rest.terms is distinct from p_terms) then
    raise exception 'The rest changed in the meantime' using errcode = '40001', detail = 'rest_changed';
  end if;
  select c.state into v_before from public.campaign_rest_characters c where c.rest_id = p_rest_id and c.character_id = p_character_id;
  if v_before = 'out' and p_state in ('waiting', 'ready') then
    raise exception 'A DM role left this character out' using errcode = '40001', detail = 'rest_left_out';
  end if;
  insert into public.campaign_rest_characters as c (rest_id, character_id, campaign_id, state, key_version, iv, ciphertext)
  values (p_rest_id, p_character_id, v_rest.campaign_id, p_state, p_key_version, p_iv, p_ciphertext)
  on conflict (rest_id, character_id) do update
    set state = excluded.state,
        key_version = coalesce(excluded.key_version, c.key_version),
        iv = coalesce(excluded.iv, c.iv),
        ciphertext = coalesce(excluded.ciphertext, c.ciphertext);
end;
$$;

/* The owner's browser stored a sheet that holds these rests, or one that they change nothing on */
create function public.take_campaign_rests(p_character_id uuid, p_rest_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.characters c where c.id = p_character_id and c.owner_id = (select auth.uid())) then
    raise exception 'Character not found' using errcode = '42501';
  end if;
  update public.campaign_rest_characters c
     set taken_at = now()
    from public.campaign_rests r
   where r.id = c.rest_id and r.status = 'started'
     and c.character_id = p_character_id and c.rest_id = any(p_rest_ids) and c.taken_at is null;
end;
$$;

revoke all on function public.open_campaign_rest(uuid, uuid, integer, bytea, bytea) from public, anon;
revoke all on function public.revise_campaign_rest(uuid, integer, boolean, integer, bytea, bytea) from public, anon;
revoke all on function public.start_campaign_rest(uuid, integer) from public, anon;
revoke all on function public.cancel_campaign_rest(uuid) from public, anon;
revoke all on function public.place_rest_character(uuid, uuid, text, integer, integer, bytea, bytea) from public, anon;
revoke all on function public.take_campaign_rests(uuid, uuid[]) from public, anon;
grant execute on function public.open_campaign_rest(uuid, uuid, integer, bytea, bytea) to authenticated;
grant execute on function public.revise_campaign_rest(uuid, integer, boolean, integer, bytea, bytea) to authenticated;
grant execute on function public.start_campaign_rest(uuid, integer) to authenticated;
grant execute on function public.cancel_campaign_rest(uuid) to authenticated;
grant execute on function public.place_rest_character(uuid, uuid, text, integer, integer, bytea, bytea) to authenticated;
grant execute on function public.take_campaign_rests(uuid, uuid[]) to authenticated;

/*
 * Rests everyone has taken over go within the hour (pages still show what they
 * brought), all others after 30 days at the latest: the job runs once an hour,
 * so the last hour is taken off. One nobody started goes after two days.
 */
create function private.purge_campaign_rests()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.campaign_rests r
   where (r.status = 'open' and r.created_at < now() - interval '2 days')
      or r.started_at < now() - interval '30 days' + interval '1 hour'
      or (r.started_at < now() - interval '10 minutes'
          and not exists (select 1 from public.campaign_rest_characters c where c.rest_id = r.id and c.taken_at is null));
$$;
revoke all on function private.purge_campaign_rests() from public, anon, authenticated;

select cron.schedule('purge-campaign-rests', '23 * * * *', 'select private.purge_campaign_rests()');
