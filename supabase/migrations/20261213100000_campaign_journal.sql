-- A4: campaign journal v1 (plan 20261212_plan_alpha_launch, section 4).
--
-- - Party journal: campaign_content rows of kind 'journal' (visibility
--   'party', under the campaign key) that any member writes while the
--   journal module is on. Text, title, author mode (player or character),
--   assignment and session live in the ciphertext only. Comments are rows of
--   kind 'journal_comment'. Authors edit and delete their own rows; DM roles
--   may change or delete any (assigning entries, moderation).
-- - Private journal: campaign_journal_private, one row per entry, readable
--   only by its author. The key is derived from the author's private keys
--   for this campaign; every ciphertext is bound to user, campaign, entry
--   and revision. No DM key is involved, so DM roles can't read it, and the
--   server can't forge entries. Charged to the author's storage quota. DM roles
--   only see how many private entries each member keeps
--   (public.journal_private_counts). The member's cockpit notes are one
--   row of kind 'notes' in the same table.
-- - Sessions show up in the journal from campaign_sessions; nothing is
--   copied.
-- - campaigns.module_settings holds per-module options; the journal stores
--   who writes party entries there ({ "journal": { "authors": ... } }).
-- - Log events journal.created and journal.commented (category 'journal').

-- ---------------------------------------------------------------------------
-- 1. Kinds and module settings
-- ---------------------------------------------------------------------------

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment'
));

alter table public.campaigns
  add column module_settings jsonb not null default '{}'::jsonb
  constraint campaigns_module_settings_object check (jsonb_typeof(module_settings) = 'object' and octet_length(module_settings::text) <= 4096);

comment on column public.campaigns.module_settings is
  'Options of single modules, e.g. { "journal": { "authors": "player" | "character" | "both" } }.';

-- The journal module is on unless the campaign turned it off
create or replace function private.journal_enabled(p_campaign_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case when jsonb_typeof(c.modules -> 'journal') = 'boolean' then (c.modules ->> 'journal')::boolean else true end
      from public.campaigns c
     where c.id = p_campaign_id
  ), false);
$$;

revoke all on function private.journal_enabled(uuid) from public;
grant execute on function private.journal_enabled(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Party journal rows players write
-- ---------------------------------------------------------------------------

create or replace function private.is_journal_creator(p_content_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.campaign_content c
     where c.id = p_content_id
       and c.kind in ('journal', 'journal_comment')
       and c.creator_id = (select auth.uid())
  );
$$;

revoke all on function private.is_journal_creator(uuid) from public;
grant execute on function private.is_journal_creator(uuid) to authenticated;

create policy campaign_content_insert_journal on public.campaign_content
  for insert to authenticated
  with check (
    kind in ('journal', 'journal_comment')
    and visibility = 'party'
    and creator_id = (select auth.uid())
    and private.is_campaign_member(campaign_id)
    and private.journal_enabled(campaign_id)
  );

create policy campaign_content_update_journal on public.campaign_content
  for update to authenticated
  using (
    kind in ('journal', 'journal_comment')
    and creator_id = (select auth.uid())
    and private.is_campaign_member(campaign_id)
  )
  with check (kind in ('journal', 'journal_comment') and visibility = 'party');

create policy campaign_content_delete_journal on public.campaign_content
  for delete to authenticated
  using (
    kind in ('journal', 'journal_comment')
    and creator_id = (select auth.uid())
    and private.is_campaign_member(campaign_id)
  );

create policy campaign_content_key_grants_insert_journal on public.campaign_content_key_grants
  for insert to authenticated
  with check (recipient_kind = 'campaign' and private.is_journal_creator(content_id));

create policy campaign_content_key_grants_delete_journal on public.campaign_content_key_grants
  for delete to authenticated
  using (private.is_journal_creator(content_id));

-- Rate limit for rows players write: 10 per kind and minute
create or replace function private.protect_member_content()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon')
     or private.has_campaign_role(new.campaign_id, array['owner', 'co_owner', 'dm']) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.kind in ('wiki_comment', 'journal', 'journal_comment') and (
      select count(*) from public.campaign_content c
       where c.campaign_id = new.campaign_id
         and c.kind = new.kind
         and c.creator_id = (select auth.uid())
         and c.created_at > now() - interval '1 minute'
    ) >= 10 then
      raise exception 'rate_limited' using errcode = 'PT429';
    end if;
    return new;
  end if;

  if new.kind = 'wiki' and (new.visibility is distinct from old.visibility or new.key_version is distinct from old.key_version) then
    raise exception 'Editors keep the entry''s audience' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Private journal
-- ---------------------------------------------------------------------------

create table public.campaign_journal_private (
  id           uuid primary key default private.uuid_v7(),
  campaign_id  uuid not null references public.campaigns (id) on delete cascade,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- 'entry' for a private journal entry, 'notes' for the member's cockpit notes (one per campaign)
  kind         text not null default 'entry' check (kind in ('entry', 'notes')),
  revision     integer not null default 1 check (revision > 0),
  iv           bytea not null check (octet_length(iv) = 12),
  -- Padded to the tiers 1, 4, 16, 64, 256 KiB (src/lib/crypto/padding.ts)
  ciphertext   bytea not null check (octet_length(ciphertext) in (1024, 4096, 16384, 65536, 262144)),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

comment on table public.campaign_journal_private is
  'Private journal entries, end-to-end encrypted for their author only. DM roles see counts, never rows.';

create index idx_campaign_journal_private_owner on public.campaign_journal_private (campaign_id, user_id, updated_at desc);
create index idx_campaign_journal_private_user on public.campaign_journal_private (user_id);
create unique index uq_campaign_journal_private_notes on public.campaign_journal_private (campaign_id, user_id) where kind = 'notes';

alter table public.campaign_journal_private enable row level security;

create policy campaign_journal_private_select_own on public.campaign_journal_private
  for select to authenticated
  using (user_id = (select auth.uid()) and private.is_campaign_member(campaign_id));

create policy campaign_journal_private_insert_own on public.campaign_journal_private
  for insert to authenticated
  with check (user_id = (select auth.uid()) and private.is_campaign_member(campaign_id) and private.journal_enabled(campaign_id));

create policy campaign_journal_private_update_own on public.campaign_journal_private
  for update to authenticated
  using (user_id = (select auth.uid()) and private.is_campaign_member(campaign_id))
  with check (user_id = (select auth.uid()));

create policy campaign_journal_private_delete_own on public.campaign_journal_private
  for delete to authenticated
  using (user_id = (select auth.uid()) and private.is_campaign_member(campaign_id));

grant select, insert, update, delete on public.campaign_journal_private to authenticated;
revoke all on public.campaign_journal_private from anon;

-- Times come from the database, owner and campaign never change, every
-- update is the next revision (the revision is part of the AAD, so the
-- server can't serve an older ciphertext as the current one unnoticed)
create or replace function private.prepare_journal_private()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.revision <> 1 then
      raise exception 'revision_conflict' using errcode = '40001', detail = 'revision_conflict';
    end if;
    if (
      select count(*) from public.campaign_journal_private p
       where p.user_id = new.user_id and p.created_at > now() - interval '1 minute'
    ) >= 20 then
      raise exception 'rate_limited' using errcode = 'PT429';
    end if;
    if (
      select count(*) from public.campaign_journal_private p
       where p.user_id = new.user_id and p.campaign_id = new.campaign_id
    ) >= 2000 then
      raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'journal_private';
    end if;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  if new.campaign_id is distinct from old.campaign_id or new.user_id is distinct from old.user_id
     or new.kind is distinct from old.kind or new.created_at is distinct from old.created_at then
    raise exception 'Journal entries keep campaign and author' using errcode = '42501';
  end if;
  if new.revision <> old.revision + 1 then
    raise exception 'revision_conflict' using errcode = '40001', detail = 'revision_conflict';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.prepare_journal_private() from public;

create trigger prepare_journal_private
  before insert or update on public.campaign_journal_private
  for each row execute function private.prepare_journal_private();

create trigger enforce_storage_quota
  after insert or update or delete on public.campaign_journal_private
  for each row
  execute function private.enforce_storage_quota('user', 'user_id', 'iv', 'ciphertext');

-- How many private entries each member keeps (DM roles only)
create or replace function public.journal_private_counts(p_campaign_id uuid)
returns table (user_id uuid, entries integer)
language sql
stable
security definer
set search_path = ''
as $$
  select p.user_id, count(*)::integer
    from public.campaign_journal_private p
    join public.campaign_members m on m.campaign_id = p.campaign_id and m.user_id = p.user_id
   where p.campaign_id = p_campaign_id
     and p.kind = 'entry'
     and private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm'])
   group by p.user_id;
$$;

revoke all on function public.journal_private_counts(uuid) from public, anon;
grant execute on function public.journal_private_counts(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Campaign log
-- ---------------------------------------------------------------------------

alter table public.campaign_logs drop constraint campaign_logs_category_check;
alter table public.campaign_logs add constraint campaign_logs_category_check
  check (category in ('character', 'approval', 'proposal', 'advancement', 'membership', 'party', 'inventory', 'npc', 'wiki', 'encounter', 'journal'));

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
  'inventory.trade_offered', 'inventory.trade_accepted', 'inventory.trade_declined',
  'npc.created', 'npc.deleted', 'npc.revealed', 'npc.hidden', 'npc.assigned', 'npc.unassigned',
  'wiki.created', 'wiki.changed', 'wiki.deleted', 'wiki.commented',
  'encounter.started', 'encounter.ended',
  'journal.created', 'journal.commented'
));

create or replace function private.log_journal_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'journal' then
    perform private.write_campaign_log(new.campaign_id, 'journal', 'journal.created', null, null, new.id);
  elsif new.kind = 'journal_comment' then
    perform private.write_campaign_log(new.campaign_id, 'journal', 'journal.commented');
  end if;
  return null;
end;
$$;

revoke all on function private.log_journal_change() from public;

create trigger log_journal_change
  after insert on public.campaign_content
  for each row
  when (new.kind in ('journal', 'journal_comment'))
  execute function private.log_journal_change();

-- ---------------------------------------------------------------------------
-- 5. Sessions appear in the journal live
-- ---------------------------------------------------------------------------

create trigger broadcast_change
  after insert or update or delete on public.campaign_sessions
  for each row execute function private.broadcast_change();
