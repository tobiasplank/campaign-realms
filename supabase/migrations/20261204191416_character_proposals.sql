-- Phase 10c: character takeover and proposals (plan section 7.11).
--
-- A DM role works through the problems of a character that came into the
-- campaign; the result goes to the player as a proposal. The DM can't change
-- the character (only its owner encrypts and signs it), so the player
-- confirms or declines every point and writes the new revision themselves.
--
-- One row per character in its campaign. Both parts are encrypted with one
-- fresh key per row, wrapped for the campaign DM key and for the owner:
-- - DM part: takeover progress (status 'draft', hidden from the player) and
--   the proposal ('sent'), signed by the DM who wrote it,
-- - player part: answers per point with comments ('answered'), signed by
--   the owner and bound to the DM revision it answers.
-- The server sees status, sizes and timestamps only.

create table public.character_proposals (
  id                 uuid primary key default private.uuid_v7(),
  campaign_id        uuid not null references public.campaigns(id) on delete cascade,
  character_id       uuid not null unique references public.characters(id) on delete cascade,
  author_id          uuid not null references auth.users(id) on delete cascade,
  status             text not null default 'draft' check (status in ('draft', 'sent', 'answered')),
  revision           integer not null default 1 check (revision > 0),
  dm_key_version     integer not null check (dm_key_version > 0),
  dm_wrapped_key     bytea not null check (octet_length(dm_wrapped_key) between 32 and 2048),
  owner_wrapped_key  bytea not null check (octet_length(owner_wrapped_key) between 32 and 2048),
  dm_iv              bytea not null check (octet_length(dm_iv) = 12),
  dm_ciphertext      bytea not null check (octet_length(dm_ciphertext) between 16 and 262144),
  dm_signature       bytea not null check (octet_length(dm_signature) between 64 and 8192),
  player_revision    integer not null default 0 check (player_revision >= 0),
  player_iv          bytea check (octet_length(player_iv) = 12),
  player_ciphertext  bytea check (octet_length(player_ciphertext) between 16 and 262144),
  player_signature   bytea check (octet_length(player_signature) between 64 and 8192),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint character_proposals_player_part check (
    (player_iv is null) = (player_ciphertext is null) and (player_iv is null) = (player_signature is null)
  )
);

create index idx_character_proposals_campaign on public.character_proposals (campaign_id);
create index idx_character_proposals_author on public.character_proposals (author_id);

alter table public.character_proposals enable row level security;

-- Who may change what: DM roles write the DM part and the status 'draft' or
-- 'sent'; the owner answers a sent proposal (player part, status 'answered').
create or replace function private.prepare_character_proposal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_is_dm boolean;
  v_is_owner boolean;
  v_dm_changed boolean;
  v_player_changed boolean;
begin
  if tg_op = 'INSERT' then
    if not exists (
      select 1 from public.characters ch where ch.id = new.character_id and ch.campaign_id = new.campaign_id
    ) then
      raise exception 'The character is not in this campaign' using errcode = '23514', detail = 'character_not_in_campaign';
    end if;
    if new.player_iv is not null or new.player_revision <> 0 or new.status = 'answered' then
      raise exception 'A new proposal has no answers' using errcode = '23514';
    end if;
    new.revision := 1;
    new.created_at := now();
    new.updated_at := now();
    if current_user in ('authenticated', 'anon') then
      new.author_id := v_uid;
    end if;
    return new;
  end if;

  if new.id is distinct from old.id or new.campaign_id is distinct from old.campaign_id
     or new.character_id is distinct from old.character_id or new.created_at is distinct from old.created_at then
    raise exception 'A proposal keeps its character and campaign' using errcode = '42501';
  end if;
  new.updated_at := now();
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  v_is_dm := private.has_campaign_role(old.campaign_id, array['owner', 'co_owner', 'dm']);
  v_is_owner := exists (select 1 from public.characters ch where ch.id = old.character_id and ch.owner_id = v_uid);
  v_dm_changed := (new.dm_iv, new.dm_ciphertext, new.dm_signature, new.dm_wrapped_key, new.owner_wrapped_key, new.dm_key_version)
    is distinct from (old.dm_iv, old.dm_ciphertext, old.dm_signature, old.dm_wrapped_key, old.owner_wrapped_key, old.dm_key_version);
  v_player_changed := (new.player_iv, new.player_ciphertext, new.player_signature, new.player_revision)
    is distinct from (old.player_iv, old.player_ciphertext, old.player_signature, old.player_revision);

  if v_dm_changed and v_player_changed then
    raise exception 'DM and player parts change separately' using errcode = '42501';
  end if;

  if v_player_changed then
    if not v_is_owner or old.status = 'draft' then
      raise exception 'Only the owner answers a sent proposal' using errcode = '42501';
    end if;
    if new.player_revision <> old.revision or new.player_iv is null then
      raise exception 'Answers refer to the current proposal' using errcode = '23514';
    end if;
    new.status := 'answered';
    new.revision := old.revision;
    new.author_id := old.author_id;
    return new;
  end if;

  if not v_is_dm then
    raise exception 'Only DM roles change a proposal' using errcode = '42501';
  end if;
  if new.status = 'answered' and old.status <> 'answered' then
    raise exception 'Only the owner answers' using errcode = '42501';
  end if;
  if v_dm_changed then
    new.revision := old.revision + 1;
    new.author_id := v_uid;
  else
    new.revision := old.revision;
    new.author_id := old.author_id;
  end if;
  return new;
end;
$$;

revoke all on function private.prepare_character_proposal() from public, anon, authenticated;

create trigger prepare_character_proposal
  before insert or update on public.character_proposals
  for each row execute function private.prepare_character_proposal();

-- Leaving the campaign ends the takeover.
create or replace function private.drop_character_proposals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.character_proposals p
   where p.character_id = new.id
     and p.campaign_id is distinct from new.campaign_id;
  return null;
end;
$$;

revoke all on function private.drop_character_proposals() from public, anon, authenticated;

create trigger drop_character_proposals
  after update of campaign_id on public.characters
  for each row
  when (old.campaign_id is distinct from new.campaign_id)
  execute function private.drop_character_proposals();

create policy character_proposals_select on public.character_proposals
  for select to authenticated
  using (
    private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm'])
    or (
      status <> 'draft'
      and exists (select 1 from public.characters ch where ch.id = character_id and ch.owner_id = (select auth.uid()))
    )
  );

create policy character_proposals_insert_dm on public.character_proposals
  for insert to authenticated
  with check (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));

create policy character_proposals_update on public.character_proposals
  for update to authenticated
  using (
    private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm'])
    or (
      status <> 'draft'
      and exists (select 1 from public.characters ch where ch.id = character_id and ch.owner_id = (select auth.uid()))
    )
  )
  with check (
    private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm'])
    or exists (select 1 from public.characters ch where ch.id = character_id and ch.owner_id = (select auth.uid()))
  );

create policy character_proposals_delete_dm on public.character_proposals
  for delete to authenticated
  using (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));

grant select, insert, update, delete on public.character_proposals to authenticated;

create trigger enforce_storage_quota
  after insert or update or delete on public.character_proposals
  for each row execute function private.enforce_storage_quota(
    'campaign', 'campaign_id',
    'dm_wrapped_key', 'owner_wrapped_key', 'dm_iv', 'dm_ciphertext', 'dm_signature',
    'player_iv', 'player_ciphertext', 'player_signature'
  );

create trigger broadcast_change
  after insert or update or delete on public.character_proposals
  for each row execute function private.broadcast_change();
