-- =============================================================================
-- DM roles at a player's sheet: play state for DM roles and play requests
--
-- 1. The owner's client grants the play state section (`state`) to the DM
--    key, so DM roles see hit points, spell slots, uses, conditions and food
--    and water on the character's sheet.
-- 2. DM roles never write a player's sections (only the owner signs them).
--    What they change on the sheet, and the rolls they ask for, go to the
--    owner's browser as play requests: sealed with the play state key (only
--    the owner and DM roles hold it), applied and deleted there. The server
--    sees only character, sender, kind and sizes.
-- =============================================================================

create or replace function private.prepare_character_key_grant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_character public.characters;
  v_campaign public.campaigns;
  v_npc public.campaign_npcs;
  v_count integer;
begin
  select c.* into v_character
  from public.characters c
  where c.id = new.character_id
  for update;

  if not found then
    raise exception 'Character not found' using errcode = '23503';
  end if;

  new.owner_id := v_character.owner_id;

  if new.recipient_kind = 'owner' and new.recipient_id <> v_character.owner_id then
    raise exception 'Owner grants belong to the character owner' using errcode = '42501';
  end if;

  if v_character.kind = 'pc' then
    if new.recipient_kind = 'controller' then
      raise exception 'Only NPCs have a controller' using errcode = '23514';
    end if;
    if new.recipient_kind = 'campaign_gm' and new.section not in ('sheet', 'story', 'state') then
      raise exception 'Player characters grant only sheet, story and play state to the DM key' using errcode = '23514';
    end if;
  else
    select n.* into v_npc from public.campaign_npcs n where n.character_id = new.character_id;
    if new.recipient_kind = 'campaign' and new.section <> 'card' then
      raise exception 'NPCs grant only the card to the campaign key' using errcode = '23514';
    end if;
    if new.recipient_kind = 'controller' then
      if v_npc.controller_id is null or new.recipient_id <> v_npc.controller_id then
        raise exception 'Controller grants belong to the assigned member' using errcode = '42501';
      end if;
      if new.section in ('sheet', 'state') and not v_npc.controller_can_play then
        raise exception 'The sheet needs play permission' using errcode = '42501';
      end if;
      if new.key_version <> v_character.key_version then
        raise exception 'Controller grants need the current section key version' using errcode = '23514';
      end if;
    end if;
  end if;

  if new.recipient_kind in ('campaign', 'campaign_gm') then
    if new.recipient_id is distinct from v_character.campaign_id then
      raise exception 'Campaign grants need the character''s campaign' using errcode = '42501';
    end if;
    if new.key_version <> v_character.key_version then
      raise exception 'Campaign grants need the current section key version' using errcode = '23514';
    end if;
    select c.* into v_campaign from public.campaigns c where c.id = new.recipient_id;
    if new.campaign_key_version is distinct from
       (case new.recipient_kind when 'campaign' then v_campaign.campaign_key_version else v_campaign.dm_key_version end) then
      raise exception 'Campaign grants need the current campaign key version'
        using errcode = '40001', detail = 'key_version_conflict';
    end if;
  end if;

  select count(*) into v_count
  from public.character_key_grants g
  where g.character_id = new.character_id;

  if v_count >= 200 then
    raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'character_grants';
  end if;

  return new;
end;
$$;


create table public.character_play_requests (
  id uuid primary key default private.uuid_v7(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  character_id uuid not null references public.characters(id) on delete cascade,
  sender_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('change', 'roll')),
  key_version integer not null check (key_version >= 1),
  iv bytea not null check (octet_length(iv) = 12),
  ciphertext bytea not null check (octet_length(ciphertext) between 17 and 16384),
  created_at timestamptz not null default now()
);

comment on table public.character_play_requests is
  'Changes and roll requests DM roles send to the owner of a player character; sealed with the play state key, applied and deleted by the owner''s browser.';

create index idx_character_play_requests_character on public.character_play_requests (character_id, created_at);
create index idx_character_play_requests_campaign on public.character_play_requests (campaign_id);
create index idx_character_play_requests_sender on public.character_play_requests (sender_id);

alter table public.character_play_requests enable row level security;

/* DM roles send requests for complete player characters of their campaign */
create policy character_play_requests_insert on public.character_play_requests
  for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm'])
    and exists (
      select 1 from public.characters ch
       where ch.id = character_id and ch.campaign_id = character_play_requests.campaign_id
         and ch.kind = 'pc' and ch.status = 'complete' and ch.key_version = character_play_requests.key_version
    )
  );

/* The owner reads and removes what waits for the character; the sender sees and withdraws their own */
create policy character_play_requests_select on public.character_play_requests
  for select to authenticated
  using (private.character_reader(character_id) = (select auth.uid()) or sender_id = (select auth.uid()));

create policy character_play_requests_delete on public.character_play_requests
  for delete to authenticated
  using (private.character_reader(character_id) = (select auth.uid()) or sender_id = (select auth.uid()));

grant select, insert, delete on public.character_play_requests to authenticated;

/* At most 100 waiting requests per character: a DM can't flood the owner's browser */
create or replace function private.limit_play_requests()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.character_play_requests r where r.character_id = new.character_id) >= 100 then
    raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'play_requests';
  end if;
  return new;
end;
$$;

revoke all on function private.limit_play_requests() from public, anon;

create trigger limit_play_requests
  before insert on public.character_play_requests
  for each row execute function private.limit_play_requests();

create trigger enforce_storage_quota
  after insert or update or delete on public.character_play_requests
  for each row
  execute function private.enforce_storage_quota('campaign', 'campaign_id', 'iv', 'ciphertext');

create trigger broadcast_change
  after insert or update or delete on public.character_play_requests
  for each row execute function private.broadcast_change();
