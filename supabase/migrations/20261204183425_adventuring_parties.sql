-- Phase 10d: adventuring parties (plan section 7.10).
--
-- A party's name and description are campaign content of kind 'party'
-- (visibility 'party'): end-to-end encrypted like every other campaign
-- content, charged to the campaign quota, re-wrapped on key rotation and
-- broadcast like the rest. The server sees how many parties exist, never
-- their names.
--
-- Memberships stay in plaintext (campaign_party_members), so queries and
-- policies stay simple. A character can be in several parties or in none.
-- Parties are no security boundary and have no keys of their own.
--
-- - DM roles add characters directly ('active').
-- - A player asks for their own character to join ('requested'); a DM role
--   accepts (update to 'active') or declines (delete).
-- - A player may take their own character out of a party at any time.
-- - Leaving the campaign removes the character from all its parties.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check
  check (kind in ('npc', 'creature', 'spell', 'item', 'class', 'subclass',
                  'species', 'background', 'feat', 'note', 'ruleset', 'party'));
alter table public.campaign_content add constraint campaign_content_party_visible
  check (kind <> 'party' or visibility = 'party');

create table public.campaign_party_members (
  party_id      uuid not null,
  character_id  uuid not null references public.characters(id) on delete cascade,
  campaign_id   uuid not null references public.campaigns(id) on delete cascade,
  status        text not null default 'requested' check (status in ('requested', 'active')),
  created_at    timestamptz not null default now(),
  primary key (party_id, character_id),
  -- The party row belongs to the same campaign; deleting it ends all memberships
  foreign key (party_id, campaign_id) references public.campaign_content(id, campaign_id) on delete cascade
);

create index idx_campaign_party_members_character on public.campaign_party_members (character_id);
create index idx_campaign_party_members_campaign on public.campaign_party_members (campaign_id);

alter table public.campaign_party_members enable row level security;

-- Checks a new or changed membership: the party is a party and the character
-- is in the same campaign. Only DM roles may set 'active'.
create or replace function private.prepare_party_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_dm boolean;
begin
  if tg_op = 'UPDATE' and (new.party_id is distinct from old.party_id
     or new.character_id is distinct from old.character_id
     or new.campaign_id is distinct from old.campaign_id
     or new.created_at is distinct from old.created_at) then
    raise exception 'A membership can only change its status' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    select c.campaign_id into new.campaign_id
      from public.campaign_content c
     where c.id = new.party_id and c.kind = 'party';
    if new.campaign_id is null then
      raise exception 'Party not found' using errcode = '23503';
    end if;
    if not exists (
      select 1 from public.characters ch
       where ch.id = new.character_id and ch.campaign_id = new.campaign_id
    ) then
      raise exception 'The character is not in this campaign' using errcode = '23514', detail = 'character_not_in_campaign';
    end if;
    new.created_at := now();
  end if;

  if current_user in ('authenticated', 'anon') then
    v_is_dm := private.has_campaign_role(new.campaign_id, array['owner', 'co_owner', 'dm']);
    -- A player's own request always starts as a request
    if not v_is_dm then
      new.status := 'requested';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.prepare_party_member() from public, anon, authenticated;

create trigger prepare_party_member
  before insert or update on public.campaign_party_members
  for each row execute function private.prepare_party_member();

-- Leaving (or changing) the campaign ends the character's party memberships.
create or replace function private.drop_character_parties()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.campaign_party_members m
   where m.character_id = new.id
     and m.campaign_id is distinct from new.campaign_id;
  return null;
end;
$$;

revoke all on function private.drop_character_parties() from public, anon, authenticated;

create trigger drop_character_parties
  after update of campaign_id on public.characters
  for each row
  when (old.campaign_id is distinct from new.campaign_id)
  execute function private.drop_character_parties();

-- Members of the campaign see all memberships (party names stay encrypted).
create policy campaign_party_members_select_members on public.campaign_party_members
  for select to authenticated
  using (private.is_campaign_member(campaign_id));

-- DM roles add any character of the campaign; players ask for their own.
create policy campaign_party_members_insert on public.campaign_party_members
  for insert to authenticated
  with check (
    private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm'])
    or exists (
      select 1 from public.characters ch
       where ch.id = character_id and ch.owner_id = (select auth.uid())
    )
  );

-- Accepting a request is a DM decision.
create policy campaign_party_members_update_dm on public.campaign_party_members
  for update to authenticated
  using (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']))
  with check (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));

-- DM roles remove anyone; players take their own characters out or withdraw a request.
create policy campaign_party_members_delete on public.campaign_party_members
  for delete to authenticated
  using (
    private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm'])
    or exists (
      select 1 from public.characters ch
       where ch.id = character_id and ch.owner_id = (select auth.uid())
    )
  );

grant select, insert, update, delete on public.campaign_party_members to authenticated;

create trigger broadcast_change
  after insert or update or delete on public.campaign_party_members
  for each row execute function private.broadcast_change();
