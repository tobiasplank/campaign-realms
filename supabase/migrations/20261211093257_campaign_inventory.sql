-- Phase P2c: inventory ledger and distributions (plan
-- 20261211_plan_campaign_dashboard_modules.md, section 3, "Verteilsystem").
--
-- Character sheets are signed by their owner, so nobody else can change
-- them. Gold and items a character receives or loses in a campaign live in
-- this ledger instead; the sheet adds them to the starting equipment.
--
-- - One entry per change, encrypted with a fresh key that is wrapped for the
--   campaign's DM keypair and for each party's recipient (the owner of the
--   character). The author signs it. The server sees who is involved,
--   status, sizes and timestamps, never coins or items.
-- - Entries by DM roles count at once (status 'applied'). Entries between
--   characters and NPCs (phases P2d/P2e) start as 'pending' and count once
--   every party with must_confirm has confirmed.
-- - A DM distribution writes one entry per character with a shared
--   distribution_id, so no character learns what the others received.
-- - campaigns.character_rules gains `freeTextItems` ('dm' | 'everyone'):
--   who may create items without rules values. Checked by the clients.

-- ------------------------------------------------------------------------------
-- 1. Tables
-- ------------------------------------------------------------------------------

create table public.campaign_inventory_entries (
  id               uuid primary key default private.uuid_v7(),
  campaign_id      uuid not null references public.campaigns(id) on delete cascade,
  distribution_id  uuid,
  author_id        uuid not null references auth.users(id) on delete cascade,
  status           text not null default 'applied' check (status in ('pending', 'applied', 'declined', 'withdrawn')),
  dm_key_version   integer not null check (dm_key_version > 0),
  dm_wrapped_key   bytea not null check (octet_length(dm_wrapped_key) between 32 and 2048),
  iv               bytea not null check (octet_length(iv) = 12),
  ciphertext       bytea not null check (octet_length(ciphertext) between 16 and 65536),
  signature        bytea not null check (octet_length(signature) between 64 and 8192),
  created_at       timestamptz not null default now(),
  decided_at       timestamptz
);

create index idx_campaign_inventory_entries_campaign on public.campaign_inventory_entries (campaign_id, created_at);
create index idx_campaign_inventory_entries_author on public.campaign_inventory_entries (author_id);
create index idx_campaign_inventory_entries_distribution on public.campaign_inventory_entries (distribution_id) where distribution_id is not null;

create table public.campaign_inventory_parties (
  id            uuid primary key default private.uuid_v7(),
  entry_id      uuid not null references public.campaign_inventory_entries(id) on delete cascade,
  campaign_id   uuid not null references public.campaigns(id) on delete cascade,
  character_id  uuid not null references public.characters(id) on delete cascade,
  recipient_id  uuid not null references auth.users(id) on delete cascade,
  wrapped_key   bytea not null check (octet_length(wrapped_key) between 32 and 2048),
  must_confirm  boolean not null default false,
  confirmed_at  timestamptz,
  unique (entry_id, character_id)
);

create index idx_campaign_inventory_parties_character on public.campaign_inventory_parties (character_id);
create index idx_campaign_inventory_parties_recipient on public.campaign_inventory_parties (recipient_id);
create index idx_campaign_inventory_parties_campaign on public.campaign_inventory_parties (campaign_id);

alter table public.campaign_inventory_entries enable row level security;
alter table public.campaign_inventory_parties enable row level security;

-- DM roles read everything of their campaign; members read the entries they
-- are a recipient of. Writes only through the functions below.
create policy campaign_inventory_entries_select on public.campaign_inventory_entries
  for select to authenticated
  using (
    private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm'])
    or (
      private.is_campaign_member(campaign_id)
      and exists (
        select 1 from public.campaign_inventory_parties p
         where p.entry_id = campaign_inventory_entries.id and p.recipient_id = (select auth.uid())
      )
    )
  );

create policy campaign_inventory_parties_select on public.campaign_inventory_parties
  for select to authenticated
  using (
    private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm'])
    or (recipient_id = (select auth.uid()) and private.is_campaign_member(campaign_id))
  );

grant select on public.campaign_inventory_entries to authenticated;
grant select on public.campaign_inventory_parties to authenticated;

create trigger enforce_storage_quota
  after insert or update or delete on public.campaign_inventory_entries
  for each row execute function private.enforce_storage_quota(
    'campaign', 'campaign_id', 'dm_wrapped_key', 'iv', 'ciphertext', 'signature'
  );

create trigger enforce_storage_quota
  after insert or update or delete on public.campaign_inventory_parties
  for each row execute function private.enforce_storage_quota('campaign', 'campaign_id', 'wrapped_key');

create trigger broadcast_change
  after insert or update or delete on public.campaign_inventory_entries
  for each row execute function private.broadcast_change();

-- ------------------------------------------------------------------------------
-- 2. Campaign log
-- ------------------------------------------------------------------------------

alter table public.campaign_logs drop constraint campaign_logs_category_check;
alter table public.campaign_logs add constraint campaign_logs_category_check
  check (category in ('character', 'approval', 'proposal', 'advancement', 'membership', 'party', 'inventory'));

alter table public.campaign_logs drop constraint campaign_logs_event_check;
alter table public.campaign_logs add constraint campaign_logs_event_check check (event in (
  'character.submitted', 'character.left', 'character.sheet_changed', 'character.story_changed', 'character.card_changed',
  'character.deactivated', 'character.reactivated',
  'approval.granted',
  'proposal.sent', 'proposal.answered',
  'advancement.requested',
  'member.joined', 'member.role_changed', 'member.left',
  'party.requested', 'party.accepted', 'party.left',
  'party.deactivated', 'party.reactivated',
  'party.leader_appointed', 'party.leader_elected', 'party.leader_removed',
  'inventory.dm_changed'
));

-- ------------------------------------------------------------------------------
-- 3. Writing
-- ------------------------------------------------------------------------------

/*
 * DM roles record changes to characters' inventories; they count at once.
 * p_entries: array of objects with characterId, dmKeyVersion and the
 * base64 fields dmWrappedKey, ownerWrappedKey, iv, ciphertext, signature.
 * p_distribution_id groups the entries of one distribution (optional).
 * Returns the ids of the new entries in the order given.
 */
create or replace function public.record_inventory_changes(p_campaign_id uuid, p_entries jsonb, p_distribution_id uuid default null)
returns setof uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_entry jsonb;
  v_character uuid;
  v_owner uuid;
  v_id uuid;
begin
  if not private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm']) then
    raise exception 'Only DM roles change inventories directly' using errcode = '42501';
  end if;
  if jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) not between 1 and 200 then
    raise exception 'Between 1 and 200 entries' using errcode = '22023', detail = 'entries';
  end if;

  for v_entry in select e from jsonb_array_elements(p_entries) e loop
    v_character := (v_entry ->> 'characterId')::uuid;
    select ch.owner_id into v_owner
      from public.characters ch
     where ch.id = v_character and ch.campaign_id = p_campaign_id;
    if v_owner is null then
      raise exception 'The character is not in this campaign' using errcode = '23514', detail = 'character_not_in_campaign';
    end if;

    insert into public.campaign_inventory_entries
      (campaign_id, distribution_id, author_id, status, dm_key_version, dm_wrapped_key, iv, ciphertext, signature, decided_at)
    values (
      p_campaign_id, p_distribution_id, v_uid, 'applied',
      (v_entry ->> 'dmKeyVersion')::integer,
      decode(v_entry ->> 'dmWrappedKey', 'base64'),
      decode(v_entry ->> 'iv', 'base64'),
      decode(v_entry ->> 'ciphertext', 'base64'),
      decode(v_entry ->> 'signature', 'base64'),
      now()
    )
    returning id into v_id;

    insert into public.campaign_inventory_parties (entry_id, campaign_id, character_id, recipient_id, wrapped_key)
    values (v_id, p_campaign_id, v_character, v_owner, decode(v_entry ->> 'ownerWrappedKey', 'base64'));

    perform private.write_campaign_log(p_campaign_id, 'inventory', 'inventory.dm_changed', v_character);
    return next v_id;
  end loop;
end;
$$;

revoke all on function public.record_inventory_changes(uuid, jsonb, uuid) from public, anon;
grant execute on function public.record_inventory_changes(uuid, jsonb, uuid) to authenticated;

-- ------------------------------------------------------------------------------
-- 4. Campaign rule: who creates free-text items
-- ------------------------------------------------------------------------------

create or replace function private.valid_character_rules(p_rules jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p_rules) = 'object'
     and (select array_agg(k order by k) from jsonb_object_keys(p_rules) k
           where k not in ('multiclass', 'advancement', 'playerAdvancement', 'freeTextItems'))
         = array['abilityMethods', 'homebrew', 'maxStartingLevel']
     and (not p_rules ? 'multiclass' or jsonb_typeof(p_rules -> 'multiclass') = 'boolean')
     and (not p_rules ? 'advancement'
          or (jsonb_typeof(p_rules -> 'advancement') = 'string'
              and p_rules ->> 'advancement' in ('xp', 'milestone', 'free')))
     and (not p_rules ? 'playerAdvancement'
          or (jsonb_typeof(p_rules -> 'playerAdvancement') = 'string'
              and p_rules ->> 'playerAdvancement' in ('none', 'propose', 'trusted')))
     and (not p_rules ? 'freeTextItems'
          or (jsonb_typeof(p_rules -> 'freeTextItems') = 'string'
              and p_rules ->> 'freeTextItems' in ('dm', 'everyone')))
     -- Missing keys compare as null; coalesce keeps the result true or false
     and (coalesce(p_rules ->> 'playerAdvancement', 'none') <> 'trusted'
          or coalesce(p_rules ->> 'advancement', 'milestone') = 'xp')
     and jsonb_typeof(p_rules -> 'abilityMethods') = 'array'
     and jsonb_array_length(p_rules -> 'abilityMethods') between 1 and 3
     and (select bool_and(jsonb_typeof(m) = 'string' and m #>> '{}' in ('standard-array', 'point-buy', 'rolled'))
                 and count(distinct m) = count(*)
            from jsonb_array_elements(p_rules -> 'abilityMethods') m)
     and jsonb_typeof(p_rules -> 'maxStartingLevel') = 'number'
     and (p_rules ->> 'maxStartingLevel') ~ '^[0-9]+$'
     and (p_rules ->> 'maxStartingLevel')::integer between 1 and 20
     and jsonb_typeof(p_rules -> 'homebrew') = 'boolean';
$$;
