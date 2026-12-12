-- Phase P2e-2: unique NPCs as characters (plan 20261211_plan_phaseP2e_npcs, section 2).
--
-- An NPC is a row in characters with kind 'npc'. It belongs to one campaign
-- for its whole life and is owned by the DM role that created it. Every DM
-- role of the campaign may edit it; a member the DM assigns it to (the
-- controller) acts for it in parties and, with permission, plays its sheet.
--
-- Keys: NPC sections are granted to the DM key ('campaign_gm', every
-- section), to the campaign key for the card while the NPC is revealed,
-- and to the controller ('controller', card and story; sheet and state only
-- with play permission). Clients open NPC sections through these grants,
-- never through the owner grant, so the owner can change without a re-key.
--
-- Signatures: character_sections.signed_by names who sealed a revision.
-- Clients verify against that user's signing key and accept for NPCs only
-- DM roles or a controller with play permission.
--
-- Storage stays charged to the owner (enforce_storage_quota moves the
-- charge when owner_id changes). NPCs don't count toward the owner's
-- character limit; a campaign holds at most 300 NPCs.

-- ------------------------------------------------------------------------------
-- 1. Kind
-- ------------------------------------------------------------------------------
alter table public.characters
  add column kind text not null default 'pc' check (kind in ('pc', 'npc')),
  add constraint characters_npc_campaign check (kind = 'pc' or campaign_id is not null);

create index idx_characters_campaign_kind on public.characters (campaign_id, kind) where campaign_id is not null;

create or replace function private.protect_character_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.campaign_id is not null or new.revision <> 1 or new.key_version <> 1 or new.rekey_required or new.kind <> 'pc' then
      raise exception 'Platform columns of characters can''t be set by users'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.id is distinct from old.id
     or new.public_id is distinct from old.public_id
     or new.owner_id is distinct from old.owner_id
     or new.campaign_id is distinct from old.campaign_id
     or new.ruleset is distinct from old.ruleset
     or new.revision is distinct from old.revision
     or new.key_version is distinct from old.key_version
     or new.rekey_required is distinct from old.rekey_required
     or new.kind is distinct from old.kind
     or new.created_at is distinct from old.created_at then
    raise exception 'Platform columns of characters can''t be changed by users'
      using errcode = '42501';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- NPCs don't count toward the owner's character limit
drop trigger enforce_owned_limit on public.characters;
create trigger enforce_owned_limit
  before insert or update of owner_id on public.characters
  for each row when (new.kind = 'pc')
  execute function private.enforce_owned_limit('owner_id', 'max_owned_characters', 'owned_characters');

-- NPCs never submit themselves for review
create or replace function private.notify_character_submitted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'pc' and new.status = 'complete' and new.campaign_id is not null
     and (tg_op = 'INSERT' or old.status <> 'complete' or old.campaign_id is distinct from new.campaign_id) then
    perform private.notify(
      array_remove(private.campaign_dm_ids(new.campaign_id), new.owner_id),
      'character_submitted', new.campaign_id, new.id, new.id::text
    );
  end if;
  return null;
end;
$$;

create or replace function private.log_character_campaign()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind <> 'pc' then
    return null;
  end if;
  if tg_op = 'UPDATE' and old.campaign_id is not null and new.campaign_id is distinct from old.campaign_id and old.status = 'complete' then
    perform private.write_campaign_log(old.campaign_id, 'character', 'character.left', new.id);
  end if;
  if new.status = 'complete' and new.campaign_id is not null
     and (tg_op = 'INSERT' or old.status <> 'complete' or old.campaign_id is distinct from new.campaign_id) then
    perform private.write_campaign_log(new.campaign_id, 'character', 'character.submitted', new.id);
  end if;
  return null;
end;
$$;

-- A deleted campaign takes its NPCs along (the foreign key would only clear campaign_id)
create or replace function private.drop_campaign_npcs()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.characters c where c.campaign_id = old.id and c.kind = 'npc';
  return old;
end;
$$;

create trigger drop_campaign_npcs
  before delete on public.campaigns
  for each row execute function private.drop_campaign_npcs();

-- ------------------------------------------------------------------------------
-- 2. NPC settings
-- ------------------------------------------------------------------------------
create table public.campaign_npcs (
  character_id         uuid primary key references public.characters(id) on delete cascade,
  campaign_id          uuid not null references public.campaigns(id) on delete cascade,
  revealed             boolean not null default false,
  controller_id        uuid null references auth.users(id) on delete set null,
  controller_can_play  boolean not null default false,
  combat               text not null default 'none' check (combat in ('none', 'build', 'statblock')),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  check (controller_id is not null or not controller_can_play)
);

comment on table public.campaign_npcs is
  'Plaintext settings of an NPC character: revealed to the members, assigned member (controller), kind of combat sheet. Written by the NPC functions only.';

create index idx_campaign_npcs_campaign on public.campaign_npcs (campaign_id);
create index idx_campaign_npcs_controller on public.campaign_npcs (controller_id) where controller_id is not null;

alter table public.campaign_npcs enable row level security;

-- ------------------------------------------------------------------------------
-- 3. Helpers
-- ------------------------------------------------------------------------------

-- DM roles of the NPC's campaign
create or replace function private.is_npc_dm(p_character_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.characters c
     where c.id = p_character_id and c.kind = 'npc'
       and private.has_campaign_role(c.campaign_id, array['owner', 'co_owner', 'dm'])
  );
$$;

-- The member the NPC is assigned to; p_play also needs play permission
create or replace function private.is_npc_controller(p_character_id uuid, p_play boolean default false)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.campaign_npcs n
     where n.character_id = p_character_id
       and n.controller_id = (select auth.uid())
       and (not p_play or n.controller_can_play)
  );
$$;

/*
 * Members see an NPC row when they are a DM role, it is revealed, it is
 * assigned to them, or it shares a party with one of their characters
 * (an unrevealed NPC then shows as "unknown member").
 */
create or replace function private.can_see_npc(p_character_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_npc_dm(p_character_id)
      or exists (
        select 1 from public.campaign_npcs n
         where n.character_id = p_character_id
           and private.is_campaign_member(n.campaign_id)
           and (n.revealed or n.controller_id = (select auth.uid()))
      )
      or exists (
        select 1
          from public.campaign_party_members npc_m
          join public.campaign_party_members own_m on own_m.party_id = npc_m.party_id
          join public.characters own on own.id = own_m.character_id
         where npc_m.character_id = p_character_id
           and own.owner_id = (select auth.uid())
      );
$$;

/*
 * Who may act for a character in parties and storages: the owner of a
 * player character; for an NPC every DM role and its controller.
 */
create or replace function private.acts_for_character(p_character_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.characters c
     where c.id = p_character_id
       and (
         (c.kind = 'pc' and c.owner_id = p_user_id)
         or (c.kind = 'npc' and (
               private.user_has_campaign_role(c.campaign_id, p_user_id, array['owner', 'co_owner', 'dm'])
               or exists (select 1 from public.campaign_npcs n where n.character_id = c.id and n.controller_id = p_user_id)
            ))
       )
  );
$$;

-- ------------------------------------------------------------------------------
-- 4. Grants: the controller and NPC grants of the DM key
-- ------------------------------------------------------------------------------
alter table public.character_key_grants drop constraint character_key_grants_recipient_kind_check;
alter table public.character_key_grants add constraint character_key_grants_recipient_kind_check
  check (recipient_kind in ('owner', 'campaign', 'campaign_gm', 'controller'));
alter table public.character_key_grants drop constraint character_key_grants_campaign_key_version_present;
alter table public.character_key_grants add constraint character_key_grants_campaign_key_version_present
  check ((recipient_kind in ('owner', 'controller')) = (campaign_key_version is null));
-- Player characters keep their combinations; NPC grants are checked by the trigger
alter table public.character_key_grants drop constraint character_key_grants_campaign_sections;
alter table public.character_key_grants add constraint character_key_grants_campaign_sections
  check (
    recipient_kind in ('owner', 'controller')
    or (recipient_kind = 'campaign' and section in ('card', 'sheet'))
    or (recipient_kind = 'campaign_gm')
  );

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
    if new.recipient_kind = 'campaign_gm' and new.section not in ('sheet', 'story') then
      raise exception 'Player characters grant only sheet and story to the DM key' using errcode = '23514';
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

-- ------------------------------------------------------------------------------
-- 5. Signer of a section revision
-- ------------------------------------------------------------------------------
alter table public.character_sections add column signed_by uuid null references auth.users(id) on delete set null;
alter table public.character_section_revisions add column signed_by uuid null references auth.users(id) on delete set null;
-- Existing revisions were all sealed by their owner (triggers would see a new revision)
alter table public.character_sections disable trigger user;
update public.character_sections set signed_by = owner_id;
alter table public.character_sections enable trigger user;
update public.character_section_revisions set signed_by = owner_id;
create index idx_character_sections_signed_by on public.character_sections (signed_by);
create index idx_character_section_revisions_signed_by on public.character_section_revisions (signed_by);

create or replace function private.prepare_character_section()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_character public.characters;
  v_keep integer;
begin
  select c.* into v_character
  from public.characters c
  where c.id = new.character_id;

  if not found then
    raise exception 'Character not found' using errcode = '23503';
  end if;

  new.owner_id := v_character.owner_id;
  -- Users always sign as themselves (re-key and re-share re-sign as the caller)
  new.signed_by := coalesce((select auth.uid()), new.signed_by, v_character.owner_id);

  if new.key_version <> v_character.key_version then
    raise exception 'Section key version must match the character' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    if new.revision <> 1 then
      raise exception 'A new section starts at revision 1' using errcode = '23514';
    end if;
    new.updated_at := now();
    return new;
  end if;

  if new.character_id is distinct from old.character_id or new.section is distinct from old.section then
    raise exception 'Sections can''t move' using errcode = '42501';
  end if;
  if new.revision <> old.revision + 1 then
    raise exception 'revision_conflict'
      using errcode = '40001', detail = 'expected ' || (old.revision + 1);
  end if;
  if old.updated_at > now() - interval '1 second' then
    raise exception 'rate_limited' using errcode = 'PT429';
  end if;
  new.updated_at := now();

  -- The play state changes all the time and keeps no history
  if v_character.status = 'complete' and old.section <> 'state' then
    insert into public.character_section_revisions
      (character_id, owner_id, section, key_version, revision, iv, ciphertext, owner_signature, saved_at, signed_by)
    values
      (old.character_id, old.owner_id, old.section, old.key_version, old.revision, old.iv, old.ciphertext,
       old.owner_signature, old.updated_at, old.signed_by);

    v_keep := greatest((private.current_plan_limits()).max_revisions_per_item - 1, 0);
    delete from public.character_section_revisions r
    where r.character_id = old.character_id
      and r.section = old.section
      and r.revision <= new.revision - 1 - v_keep;
  end if;

  return new;
end;
$$;

-- DM roles edit NPCs all the time; only a controller's saves are logged
create or replace function private.log_character_section()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
  v_kind text;
begin
  if new.section not in ('sheet', 'story', 'card') then
    return null;
  end if;
  if tg_op = 'UPDATE' and new.key_version <> old.key_version then
    return null;
  end if;
  select c.campaign_id, c.kind into v_campaign, v_kind
  from public.characters c
  where c.id = new.character_id and c.status = 'complete' and c.campaign_id is not null;
  if v_campaign is null then
    return null;
  end if;
  if v_kind = 'npc' and private.has_campaign_role(v_campaign, array['owner', 'co_owner', 'dm']) then
    return null;
  end if;
  perform private.write_campaign_log(
    v_campaign, 'character',
    case new.section when 'sheet' then 'character.sheet_changed' when 'story' then 'character.story_changed' else 'character.card_changed' end,
    new.character_id
  );
  return null;
end;
$$;

-- ------------------------------------------------------------------------------
-- 6. Reading
-- ------------------------------------------------------------------------------
create or replace function private.can_read_character_section(p_character_id uuid, p_section text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.characters c
    where c.id = p_character_id
      and (
        c.owner_id = (select auth.uid())
        or (
          c.campaign_id is not null
          and exists (
            select 1
            from public.character_key_grants g
            where g.character_id = c.id
              and g.section = p_section
              and g.key_version = c.key_version
              and (
                (g.recipient_id = c.campaign_id and g.recipient_kind = 'campaign' and private.is_campaign_member(c.campaign_id))
                or (g.recipient_id = c.campaign_id and g.recipient_kind = 'campaign_gm' and private.has_campaign_role(c.campaign_id, array['owner', 'co_owner', 'dm']))
                or (g.recipient_kind = 'controller' and g.recipient_id = (select auth.uid()) and private.is_campaign_member(c.campaign_id))
              )
          )
        )
      )
  );
$$;

drop policy "characters_select_owner_or_campaign_member" on public.characters;
create policy "characters_select_owner_or_campaign_member"
  on public.characters for select to authenticated
  using (
    owner_id = (select auth.uid())
    or (campaign_id is not null and private.is_campaign_member(campaign_id) and (kind = 'pc' or private.can_see_npc(id)))
  );

drop policy "character_key_grants_select_owner_or_recipient" on public.character_key_grants;
create policy "character_key_grants_select_owner_or_recipient"
  on public.character_key_grants for select to authenticated
  using (
    owner_id = (select auth.uid())
    or (recipient_kind = 'campaign' and private.is_campaign_member(recipient_id))
    or (recipient_kind = 'campaign_gm' and private.has_campaign_role(recipient_id, array['owner', 'co_owner', 'dm']))
    or (recipient_kind = 'controller' and recipient_id = (select auth.uid()))
  );

drop policy "character_section_revisions_select_owner" on public.character_section_revisions;
create policy "character_section_revisions_select_owner"
  on public.character_section_revisions for select to authenticated
  using (owner_id = (select auth.uid()) or private.is_npc_dm(character_id));

create policy campaign_npcs_select on public.campaign_npcs
  for select to authenticated
  using (private.can_see_npc(character_id));

grant select on public.campaign_npcs to authenticated;

-- ------------------------------------------------------------------------------
-- 7. Writing NPC sections and grants
-- ------------------------------------------------------------------------------

-- DM roles write every NPC section; a controller with play permission the sheet and play state
create or replace function private.can_write_npc_section(p_character_id uuid, p_section text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_npc_dm(p_character_id)
      or (p_section in ('sheet', 'state') and private.is_npc_controller(p_character_id, true));
$$;

create policy "character_sections_insert_npc"
  on public.character_sections for insert to authenticated
  with check (private.can_write_npc_section(character_id, section));

create policy "character_sections_update_npc"
  on public.character_sections for update to authenticated
  using (private.can_write_npc_section(character_id, section))
  with check (private.can_write_npc_section(character_id, section));

-- DM roles manage the grants of NPCs (the trigger checks recipients and sections)
create policy "character_key_grants_insert_npc"
  on public.character_key_grants for insert to authenticated
  with check (private.is_npc_dm(character_id));

create policy "character_key_grants_delete_npc"
  on public.character_key_grants for delete to authenticated
  using (private.is_npc_dm(character_id));

-- DM roles may mark an NPC complete (status); the trigger guards the other columns
create policy "characters_update_npc"
  on public.characters for update to authenticated
  using (kind = 'npc' and private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']))
  with check (kind = 'npc' and private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));

-- ------------------------------------------------------------------------------
-- 8. Ownership when the owner leaves or loses the DM role
-- ------------------------------------------------------------------------------

-- Hands the NPCs a user owns in a campaign to the campaign owner
create or replace function private.reassign_npcs(p_campaign_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  select c.owner_id into v_owner from public.campaigns c where c.id = p_campaign_id;
  if v_owner is null or v_owner = p_user_id then
    return;
  end if;
  -- The old owner's own wraps go; DM grants keep the NPC readable
  delete from public.character_key_grants g
   using public.characters c
   where g.character_id = c.id and c.kind = 'npc' and c.campaign_id = p_campaign_id
     and c.owner_id = p_user_id and g.recipient_kind = 'owner';
  update public.characters c
     set owner_id = v_owner
   where c.kind = 'npc' and c.campaign_id = p_campaign_id and c.owner_id = p_user_id;
end;
$$;

create or replace function private.release_characters_of_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.characters c
     set campaign_id = null
   where c.owner_id = old.user_id
     and c.campaign_id = old.campaign_id
     and c.kind = 'pc';
  perform private.reassign_npcs(old.campaign_id, old.user_id);
  -- A leaving member no longer controls NPCs
  update public.campaign_npcs n
     set controller_id = null, controller_can_play = false, updated_at = now()
   where n.campaign_id = old.campaign_id and n.controller_id = old.user_id;
  return null;
end;
$$;

create or replace function private.reassign_npcs_on_role_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.user_has_campaign_role(new.campaign_id, new.user_id, array['owner', 'co_owner', 'dm']) then
    perform private.reassign_npcs(new.campaign_id, new.user_id);
  end if;
  return null;
end;
$$;

create trigger reassign_npcs_on_role_change
  after update of role on public.campaign_members
  for each row execute function private.reassign_npcs_on_role_change();

-- A new controller gets fresh grants; the old one's go
create or replace function private.drop_npc_controller_grants()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.controller_id is distinct from old.controller_id then
    delete from public.character_key_grants g
     where g.character_id = old.character_id and g.recipient_kind = 'controller';
  elsif old.controller_can_play and not new.controller_can_play then
    delete from public.character_key_grants g
     where g.character_id = old.character_id and g.recipient_kind = 'controller' and g.section in ('sheet', 'state');
  end if;
  return null;
end;
$$;

create trigger drop_npc_controller_grants
  after update on public.campaign_npcs
  for each row execute function private.drop_npc_controller_grants();

-- NPCs don't vote for party leaders
create or replace function private.party_eligible(p_party_id uuid)
returns table(character_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select m.character_id
    from public.campaign_party_members m
    join public.characters c on c.id = m.character_id
   where m.party_id = p_party_id
     and m.status = 'active'
     and c.kind = 'pc'
     and not exists (select 1 from public.campaign_inactive_characters i where i.character_id = m.character_id);
$$;

-- ------------------------------------------------------------------------------
-- 9. Log events
-- ------------------------------------------------------------------------------
alter table public.campaign_logs drop constraint campaign_logs_category_check;
alter table public.campaign_logs add constraint campaign_logs_category_check
  check (category in ('character', 'approval', 'proposal', 'advancement', 'membership', 'party', 'inventory', 'npc'));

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
  'inventory.dm_changed', 'inventory.exchanged',
  'inventory.party_changed', 'inventory.deposited', 'inventory.withdrawal_requested',
  'inventory.withdrawal_decided', 'inventory.leader_distributed',
  'npc.created', 'npc.deleted', 'npc.revealed', 'npc.hidden', 'npc.assigned', 'npc.unassigned'
));

-- ------------------------------------------------------------------------------
-- 10. NPC functions
-- ------------------------------------------------------------------------------

-- A DM role creates an NPC in the campaign; the client then saves card and story
create or replace function public.create_npc(p_campaign_id uuid)
returns table (id uuid, public_id text, key_version integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_count integer;
  v_character public.characters;
begin
  if not private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm']) then
    raise exception 'Only DM roles create NPCs' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('npcs:' || p_campaign_id::text, 0));
  select count(*) into v_count from public.characters c where c.campaign_id = p_campaign_id and c.kind = 'npc';
  if v_count >= 300 then
    raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'campaign_npcs';
  end if;

  insert into public.characters (owner_id, campaign_id, kind)
  values (v_user, p_campaign_id, 'npc')
  returning * into v_character;
  insert into public.campaign_npcs (character_id, campaign_id) values (v_character.id, p_campaign_id);

  perform private.write_campaign_log(p_campaign_id, 'npc', 'npc.created', v_character.id);
  return query select v_character.id, v_character.public_id, v_character.key_version;
end;
$$;

create or replace function public.delete_npc(p_character_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
begin
  if not private.is_npc_dm(p_character_id) then
    raise exception 'Only DM roles delete NPCs' using errcode = '42501';
  end if;
  select c.campaign_id into v_campaign from public.characters c where c.id = p_character_id;
  perform private.write_campaign_log(v_campaign, 'npc', 'npc.deleted', null);
  delete from public.characters c where c.id = p_character_id;
end;
$$;

/*
 * Reveals the NPC to all members (the caller stored the campaign grant of
 * the card first) or hides it again (its campaign grants go; the client
 * re-keys so later revisions stay closed).
 */
create or replace function public.set_npc_revealed(p_character_id uuid, p_revealed boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_character public.characters;
begin
  if not private.is_npc_dm(p_character_id) then
    raise exception 'Only DM roles reveal NPCs' using errcode = '42501';
  end if;
  select c.* into v_character from public.characters c where c.id = p_character_id;
  if p_revealed and not exists (
    select 1 from public.character_key_grants g
     where g.character_id = p_character_id and g.recipient_kind = 'campaign' and g.section = 'card'
       and g.key_version = v_character.key_version
  ) then
    raise exception 'Grant the card to the campaign first' using errcode = '23514', detail = 'card_grant_missing';
  end if;
  if not p_revealed then
    delete from public.character_key_grants g where g.character_id = p_character_id and g.recipient_kind = 'campaign';
  end if;
  update public.campaign_npcs n set revealed = p_revealed, updated_at = now()
   where n.character_id = p_character_id and n.revealed is distinct from p_revealed;
  if found then
    perform private.write_campaign_log(v_character.campaign_id, 'npc', case when p_revealed then 'npc.revealed' else 'npc.hidden' end, p_character_id);
  end if;
end;
$$;

/*
 * Assigns the NPC to an active member (or nobody). The old controller's
 * grants go at once; the caller then wraps the sections for the new one.
 */
create or replace function public.set_npc_controller(p_character_id uuid, p_user_id uuid, p_can_play boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
  v_old uuid;
begin
  if not private.is_npc_dm(p_character_id) then
    raise exception 'Only DM roles assign NPCs' using errcode = '42501';
  end if;
  select n.campaign_id, n.controller_id into v_campaign, v_old from public.campaign_npcs n where n.character_id = p_character_id for update;
  if p_user_id is not null and not exists (
    select 1 from public.campaign_members m where m.campaign_id = v_campaign and m.user_id = p_user_id
  ) then
    raise exception 'The controller must be a member of the campaign' using errcode = '23514', detail = 'not_a_member';
  end if;
  update public.campaign_npcs n
     set controller_id = p_user_id,
         controller_can_play = p_user_id is not null and coalesce(p_can_play, false),
         updated_at = now()
   where n.character_id = p_character_id;
  if v_old is not null and v_old is distinct from p_user_id then
    perform private.write_campaign_log(v_campaign, 'npc', 'npc.unassigned', p_character_id, v_old);
  end if;
  if p_user_id is not null and v_old is distinct from p_user_id then
    perform private.write_campaign_log(v_campaign, 'npc', 'npc.assigned', p_character_id, p_user_id);
  end if;
end;
$$;

create or replace function public.set_npc_combat(p_character_id uuid, p_combat text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_npc_dm(p_character_id) then
    raise exception 'Only DM roles change NPCs' using errcode = '42501';
  end if;
  if p_combat not in ('none', 'build', 'statblock') then
    raise exception 'Unknown combat sheet' using errcode = '22023';
  end if;
  update public.campaign_npcs n set combat = p_combat, updated_at = now() where n.character_id = p_character_id;
end;
$$;

revoke all on function public.create_npc(uuid) from public, anon;
revoke all on function public.delete_npc(uuid) from public, anon;
revoke all on function public.set_npc_revealed(uuid, boolean) from public, anon;
revoke all on function public.set_npc_controller(uuid, uuid, boolean) from public, anon;
revoke all on function public.set_npc_combat(uuid, text) from public, anon;
grant execute on function public.create_npc(uuid) to authenticated;
grant execute on function public.delete_npc(uuid) to authenticated;
grant execute on function public.set_npc_revealed(uuid, boolean) to authenticated;
grant execute on function public.set_npc_controller(uuid, uuid, boolean) to authenticated;
grant execute on function public.set_npc_combat(uuid, text) to authenticated;

-- ------------------------------------------------------------------------------
-- 11. Realtime
-- ------------------------------------------------------------------------------
create trigger broadcast_change
  after insert or update or delete on public.campaign_npcs
  for each row execute function private.broadcast_change();
