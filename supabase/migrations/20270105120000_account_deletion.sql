-- Deleting an account (plan documentation/20261225_plan_account_deletion.md).
--
-- - public.request_account_deletion notes the wish and signs out everywhere;
--   nothing else changes. Who signs in again within three days keeps the
--   account (private.keep_account).
-- - Then public.begin_closing_account suspends the account, and
--   private.close_account deletes what belongs to the person a good hour later. What they gave to
--   other people's campaigns stays; until day 30 a shell without name, address
--   and sign-in keeps the keys their signatures are checked with.
-- - An own campaign goes to whom the person chose. Without anybody it waits 14 days for a
--   member who takes it over (public.take_over_campaign), then it is deleted.
-- - public.former_member_origins says for each row of a former member whether
--   its signature was right and which DM confirmed it.
-- - On day 30 private.forget_account empties every column that still names the
--   account and removes the shell.
-- - This replaces what kept or tidied up a plain deletion until now
--   (20261223090000, 20270101130100, 20270101130200): there is none any more.
--
-- Only the server and the scheduled jobs call these functions. Additive for the
-- release before: columns that become nullable stay filled until the first day 30.

begin;

-- ------------------------------------------------------------------------------
-- 1. Columns
-- ------------------------------------------------------------------------------
alter table public.profiles
  add column closing_since timestamptz null,
  add column closing_begun_at timestamptz null,
  add column closing_tried_at timestamptz null,
  add column closing_kept_at timestamptz null,
  add column closing_kept_told boolean not null default true,
  add column deleted_at timestamptz null;
comment on column public.profiles.closing_since is 'The deletion of the account was asked for; the three days to change one''s mind and day 30 count from here';
comment on column public.profiles.closing_begun_at is 'The three days are over: suspended, and deleted a good hour later';
comment on column public.profiles.closing_tried_at is 'When a deadline last tried this account: one that fails goes to the end of the line';
comment on column public.profiles.closing_kept_at is 'The account was last kept by signing in again; a page from before that can''t ask for the deletion any more';
comment on column public.profiles.closing_kept_told is 'False until the person was told that the account stays';
comment on column public.profiles.deleted_at is 'The account is deleted; until day 30 the row keeps the signing keys of what stays in campaigns';
grant select (deleted_at) on public.profiles to authenticated;
create index idx_profiles_closing on public.profiles (closing_since) where closing_since is not null;

alter table public.campaigns
  add column ownerless_since timestamptz null,
  add column ending_tried_at timestamptz null,
  add column protected_until timestamptz null;
comment on column public.campaigns.ownerless_since is 'The account of the owner is being deleted: first when it was suspended for that, then when it was done; 14 days after that the campaign goes unless somebody takes it over';
comment on column public.campaigns.ending_tried_at is 'When the deadline last tried to end this campaign, as closing_tried_at';
comment on column public.campaigns.protected_until is 'After a take-over: until then nobody is removed and nothing of others deleted';
create index idx_campaigns_ownerless on public.campaigns (ownerless_since) where ownerless_since is not null;

-- What others still need outlives the account that wrote it
alter table public.campaign_inventory_entries alter column author_id drop not null;
alter table public.campaign_inventory_entries drop constraint campaign_inventory_entries_author_id_fkey;
alter table public.campaign_inventory_entries add constraint campaign_inventory_entries_author_id_fkey foreign key (author_id) references auth.users (id) on delete set null;
alter table public.character_approvals alter column approver_id drop not null;
alter table public.character_approvals drop constraint character_approvals_approver_id_fkey;
alter table public.character_approvals add constraint character_approvals_approver_id_fkey foreign key (approver_id) references auth.users (id) on delete set null;
alter table public.character_proposals alter column author_id drop not null;
alter table public.character_proposals drop constraint character_proposals_author_id_fkey;
alter table public.character_proposals add constraint character_proposals_author_id_fkey foreign key (author_id) references auth.users (id) on delete set null;
alter table public.character_play_requests alter column sender_id drop not null;
alter table public.character_play_requests drop constraint character_play_requests_sender_id_fkey;
alter table public.character_play_requests add constraint character_play_requests_sender_id_fkey foreign key (sender_id) references auth.users (id) on delete set null;
alter table public.character_repair_offers alter column sender_id drop not null;
alter table public.character_repair_offers drop constraint character_repair_offers_sender_id_fkey;
alter table public.character_repair_offers add constraint character_repair_offers_sender_id_fkey foreign key (sender_id) references auth.users (id) on delete set null;
alter table public.campaign_trades alter column created_by drop not null;
alter table public.campaign_trades drop constraint campaign_trades_created_by_fkey;
alter table public.campaign_trades add constraint campaign_trades_created_by_fkey foreign key (created_by) references auth.users (id) on delete set null;
alter table public.campaign_quest_acceptances alter column accepted_by drop not null;
alter table public.campaign_quest_acceptances drop constraint campaign_quest_acceptances_accepted_by_fkey;
alter table public.campaign_quest_acceptances add constraint campaign_quest_acceptances_accepted_by_fkey foreign key (accepted_by) references auth.users (id) on delete set null;
alter table public.admin_audit_logs alter column admin_id drop not null;
alter table public.admin_audit_logs drop constraint admin_audit_logs_admin_id_fkey;
alter table public.admin_audit_logs add constraint admin_audit_logs_admin_id_fkey foreign key (admin_id) references auth.users (id) on delete set null;

-- A random stand-in after day 30: what one person wrote in one distribution or
-- one fight still belongs together, and it leads nowhere else
alter table public.campaign_inventory_entries
  add column former_author uuid null,
  add column former_decider boolean not null default false;
comment on column public.campaign_inventory_entries.former_decider is 'Decided by a member who deleted their account';
alter table public.campaign_encounter_events add column former_author uuid null;
-- Wrapped for an account that is gone: the entry has to be wrapped anew for its reader
alter table public.campaign_inventory_parties add column wrap_anew boolean not null default false;

-- An empty signature: the key it belonged to is gone
alter table public.character_approvals drop constraint character_approvals_signature_length;
alter table public.character_approvals add constraint character_approvals_signature_length check (octet_length(signature) in (0, 3374));
alter table public.campaign_inventory_entries drop constraint campaign_inventory_entries_signature_check;
alter table public.campaign_inventory_entries add constraint campaign_inventory_entries_signature_check check (octet_length(signature) = 0 or octet_length(signature) between 64 and 8192);

-- ------------------------------------------------------------------------------
-- 2. Origins: what the server and the DMs say about rows of former members.
--    Read and written only by the server, which hands out what belongs to rows
--    it hands out anyway.
-- ------------------------------------------------------------------------------
create table public.former_member_origins (
  id            uuid primary key default private.uuid_v7(),
  campaign_id   uuid null references public.campaigns (id) on delete cascade,
  -- Exactly one of the four says which row is meant
  content_id    uuid null references public.campaign_content (id) on delete cascade,
  entry_id      uuid null references public.campaign_inventory_entries (id) on delete cascade,
  approval_id   uuid null references public.character_approvals (id) on delete cascade,
  character_id  uuid null references public.characters (id) on delete cascade,
  section       text null,
  -- Of content (the live row or an earlier version) and of a section
  revision      integer null check (revision > 0),
  state         text not null check (state in ('confirmed', 'vouched', 'unconfirmed', 'damaged')),
  -- sha256 of what the author had signed
  message_hash  bytea null check (octet_length(message_hash) = 32),
  confirmed_by  uuid null references auth.users (id) on delete set null,
  confirmed_at  timestamptz null,
  signature     bytea null check (octet_length(signature) = 3374),
  checked_at    timestamptz not null default now(),
  constraint former_member_origins_target check (num_nonnulls(content_id, entry_id, approval_id, character_id) = 1),
  constraint former_member_origins_revision check ((revision is not null) = (content_id is not null or character_id is not null)),
  constraint former_member_origins_section check ((section is not null) = (character_id is not null)),
  constraint former_member_origins_signed check ((signature is not null) = (state in ('confirmed', 'vouched')) and (signature is null or message_hash is not null))
);
comment on table public.former_member_origins is 'Rows of deleted accounts: whether the signature was right and which DM confirmed it (service role only)';
create unique index uq_former_member_origins_content on public.former_member_origins (content_id, revision) where content_id is not null;
create unique index uq_former_member_origins_entry on public.former_member_origins (entry_id) where entry_id is not null;
create unique index uq_former_member_origins_approval on public.former_member_origins (approval_id) where approval_id is not null;
create unique index uq_former_member_origins_section on public.former_member_origins (character_id, section, revision) where character_id is not null;
create index idx_former_member_origins_campaign on public.former_member_origins (campaign_id);
create index idx_former_member_origins_confirmed_by on public.former_member_origins (confirmed_by) where confirmed_by is not null;
alter table public.former_member_origins enable row level security;
revoke all on public.former_member_origins from anon, authenticated;
grant select on public.former_member_origins to service_role;

-- An earlier version that goes takes its origin along
create function private.drop_revision_origin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.former_member_origins o where o.content_id = old.content_id and o.revision = old.revision;
  return null;
end;
$$;
revoke all on function private.drop_revision_origin() from public;
create trigger drop_revision_origin
  after delete on public.campaign_content_revisions
  for each row execute function private.drop_revision_origin();

-- A section keeps no earlier versions
create function private.drop_section_origin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.former_member_origins o where o.character_id = old.character_id and o.section = old.section and (tg_op = 'DELETE' or o.revision < new.revision);
  return null;
end;
$$;
revoke all on function private.drop_section_origin() from public;
create trigger drop_section_origin
  after update of revision or delete on public.character_sections
  for each row execute function private.drop_section_origin();

-- What nobody stands for can't be signed anew by a run in a DM's browser, but
-- whoever may not read it any more loses it at once. A row for everyone goes to
-- DM roles; `withheld` tells that its author had signed it for everyone.
alter table public.campaign_content add column withheld boolean not null default false;
alter table public.campaign_content add constraint campaign_content_withheld check (not withheld or visibility = 'gm');
comment on column public.campaign_content.withheld is 'Taken from the players without a new signature: signed as party, until the next version (withhold_content only)';

-- A new version is signed for its own readers; members never set the mark
create function private.clear_withheld()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.revision <> old.revision or current_user in ('authenticated', 'anon') then
    new.withheld := false;
  end if;
  return new;
end;
$$;
revoke all on function private.clear_withheld() from public;
create trigger clear_withheld
  before insert or update on public.campaign_content
  for each row when (new.withheld)
  execute function private.clear_withheld();

-- DM roles: takes a row from the players named, or from all of them, and leaves
-- its words and signature alone. It gets a new key with its next version.
create function public.withhold_content(p_campaign_id uuid, p_content_id uuid, p_user_ids uuid[] default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.campaign_content;
begin
  if not private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm']) then
    raise exception 'Only DM roles' using errcode = '42501';
  end if;
  if cardinality(p_user_ids) > 200 then
    raise exception 'Too many members' using errcode = '22023';
  end if;
  select c.* into v_row from public.campaign_content c where c.id = p_content_id and c.campaign_id = p_campaign_id for update;
  if not found or v_row.kind in ('ruleset', 'advancements', 'currencies', 'encounter_report', 'stage') then
    raise exception 'Nothing to withhold' using errcode = '42501';
  end if;
  if v_row.visibility = 'party' and p_user_ids is null then
    update public.campaign_content c set visibility = 'gm', withheld = true, rekey_required = true where c.id = v_row.id;
  elsif v_row.visibility = 'selected' then
    -- First, so that the signal of a document still finds who loses it
    update public.campaign_content c set rekey_required = true where c.id = v_row.id;
    delete from public.campaign_content_key_grants g
     where g.content_id = v_row.id and g.recipient_kind = 'user' and (p_user_ids is null or g.recipient_id = any (p_user_ids));
  end if;
end;
$$;
revoke all on function public.withhold_content(uuid, uuid, uuid[]) from public, anon;
grant execute on function public.withhold_content(uuid, uuid, uuid[]) to authenticated;

-- Signed rows of closed accounts, and rows confirmed by one
create view private.former_rows as
with signed as (
  select 'content'::text as target, c.id, null::text as section, c.revision, c.campaign_id, c.author_id, null::text as author_role, null::uuid as distribution_id,
         null::text as holder, c.kind, case when c.withheld then 'party' else c.visibility end as visibility, c.key_version, c.iv, c.ciphertext, c.signature, null::bytea as sheet_hash, null::text as ruleset,
         o.state, o.message_hash, o.confirmed_by, o.signature as confirmed_signature
    from public.campaign_content c
    left join public.former_member_origins o on o.content_id = c.id and o.revision = c.revision
  union all
  select 'content', r.content_id, null, r.revision, r.campaign_id, r.author_id, null, null,
         null, c.kind, r.visibility, r.key_version, r.iv, r.ciphertext, r.signature, null, null,
         o.state, o.message_hash, o.confirmed_by, o.signature
    from public.campaign_content_revisions r
    join public.campaign_content c on c.id = r.content_id
    left join public.former_member_origins o on o.content_id = r.content_id and o.revision = r.revision
  union all
  select 'entry', e.id, null, null, e.campaign_id, e.author_id, e.author_role, e.distribution_id,
         -- As inventoryHolder in the app
         coalesce((select coalesce(p.character_id::text, 'party:' || p.party_id) from public.campaign_inventory_parties p where p.entry_id = e.id limit 1), 'party:' || e.party_id),
         null, null, null, e.iv, e.ciphertext, e.signature, null, null,
         o.state, o.message_hash, o.confirmed_by, o.signature
    from public.campaign_inventory_entries e
    left join public.former_member_origins o on o.entry_id = e.id
  union all
  select 'approval', a.id, null, a.revision, a.campaign_id, a.approver_id, null, null,
         a.character_id::text, null, null, a.key_version, null, null, a.signature, a.sheet_hash, h.ruleset,
         o.state, o.message_hash, o.confirmed_by, o.signature
    from public.character_approvals a
    join public.characters h on h.id = a.character_id
    left join public.former_member_origins o on o.approval_id = a.id
  union all
  select 'section', s.character_id, s.section, s.revision, c.campaign_id, s.signed_by, null, null,
         null, null, null, s.key_version, s.iv, s.ciphertext, s.owner_signature, null, null,
         o.state, o.message_hash, o.confirmed_by, o.signature
    from public.character_sections s
    join public.characters c on c.id = s.character_id
    left join public.former_member_origins o on o.character_id = s.character_id and o.section = s.section and o.revision = s.revision
)
select s.*, a.closing_since as author_closed, d.closing_since as confirmer_closed
  from signed s
  left join public.profiles a on a.id = s.author_id and a.deleted_at is not null
  left join public.profiles d on d.id = s.confirmed_by and d.deleted_at is not null
 where a.id is not null or d.id is not null or (s.author_id is null and s.state = 'unconfirmed');
revoke all on private.former_rows from public, anon, authenticated;

-- When a scheduled task of the server last finished; its absence raises the alarm
create table public.job_runs (
  job          text primary key check (char_length(job) between 1 and 40),
  finished_at  timestamptz not null default now()
);
comment on table public.job_runs is 'Last finished run of each scheduled task of the server (service role only)';
alter table public.job_runs enable row level security;
revoke all on public.job_runs from anon, authenticated;
grant select, insert, update on public.job_runs to service_role;

-- ------------------------------------------------------------------------------
-- 3. Forgetting an account changes nothing else. Triggers that would count,
--    log or refuse such a change ask this function. The setting alone opens
--    nothing: the change itself has to be exactly this one.
-- ------------------------------------------------------------------------------
create function private.erases_account(p_old jsonb, p_new jsonb, p_columns text[], p_signature text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('realm.erasing_account', true), '') <> ''
     and p_old - p_columns - p_signature = p_new - p_columns - p_signature
     and (p_new -> p_signature = p_old -> p_signature or p_new ->> p_signature = '\x')
     and p_old is distinct from p_new
     and not exists (
       select 1 from unnest(p_columns) as named (name)
        where p_new -> named.name is distinct from p_old -> named.name
          and (p_new ->> named.name is not null or p_old ->> named.name is distinct from current_setting('realm.erasing_account', true))
     )
     -- A signature goes only together with its author
     and exists (select 1 from unnest(p_columns) as named (name) where p_new -> named.name is distinct from p_old -> named.name)
$$;
revoke all on function private.erases_account(jsonb, jsonb, text[], text) from public, anon, authenticated;

-- As in 20270101130100_accounts_that_go.sql, for the way accounts go now
create or replace function private.prepare_character_section()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_character public.characters;
begin
  -- The account that signed it is forgotten: the rest stays as it is
  if tg_op = 'UPDATE' and private.erases_account(to_jsonb(old), to_jsonb(new), array['signed_by'], 'owner_signature') then
    return new;
  end if;

  select c.* into v_character
  from public.characters c
  where c.id = new.character_id;

  if not found then
    raise exception 'Character not found' using errcode = '23503';
  end if;

  new.owner_id := v_character.owner_id;

  -- A handover moves the owner (cascade from characters.owner_id): the stored section stays as it is
  if tg_op = 'UPDATE' and new.owner_id is distinct from old.owner_id
     and new.revision = old.revision and new.key_version = old.key_version
     and new.iv = old.iv and new.ciphertext = old.ciphertext and new.owner_signature = old.owner_signature then
    new.signed_by := old.signed_by;
    new.updated_at := old.updated_at;
    return new;
  end if;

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

  return new;
end;
$$;

create or replace function private.touch_character()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and private.erases_account(to_jsonb(old), to_jsonb(new), array['signed_by'], 'owner_signature') then
    return null;
  end if;
  update public.characters c
  set revision = c.revision + 1,
      updated_at = now()
  where c.id = new.character_id;
  return null;
end;
$$;

-- As in 20261228110000_character_edits.sql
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
  if tg_op = 'UPDATE' and private.erases_account(to_jsonb(old), to_jsonb(new), array['signed_by'], 'owner_signature') then
    return null;
  end if;
  if new.section not in ('sheet', 'story', 'card') or private.takes_over_edit() then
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

create or replace function private.check_encounter_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- The fight may be gone by now, the report stays
  if tg_op = 'UPDATE' and private.erases_account(to_jsonb(old), to_jsonb(new), array['author_id', 'creator_id'], 'signature') then
    return new;
  end if;
  if new.visibility <> 'party' then
    raise exception 'Fight reports are for every member' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.campaign_encounters e
     where e.id = new.id
       and e.campaign_id = new.campaign_id
       and e.status = 'ended'
  ) then
    raise exception 'A fight report needs an ended fight of the campaign' using errcode = '23514';
  end if;
  return new;
end;
$$;

-- Entries wrapped for an account that is gone are reported and wrapped anew
create or replace function public.npc_inventory_missing(p_character_id uuid)
returns table(entry_id uuid, user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select p.entry_id, private.character_reader(p_character_id)
    from public.campaign_inventory_parties p
   where p.character_id = p_character_id
     and private.is_npc_dm(p_character_id)
     and (p.wrap_anew or p.recipient_id is distinct from private.character_reader(p_character_id))
   limit 500;
$$;

create or replace function public.share_npc_inventory(p_character_id uuid, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reader uuid := private.character_reader(p_character_id);
  v_row jsonb;
  v_count integer := 0;
begin
  if not private.is_npc_dm(p_character_id) then
    raise exception 'Only DM roles share NPC entries' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'At most 500 rows' using errcode = '22023', detail = 'rows';
  end if;
  for v_row in select r from jsonb_array_elements(p_rows) r loop
    continue when v_row ->> 'userId' is not null and (v_row ->> 'userId')::uuid is distinct from v_reader;
    update public.campaign_inventory_parties p
       set recipient_id = v_reader, wrap_anew = false, wrapped_key = decode(v_row ->> 'wrappedKey', 'base64')
     where p.entry_id = (v_row ->> 'entryId')::uuid and p.character_id = p_character_id;
    if found then v_count := v_count + 1; end if;
  end loop;
  return v_count;
end;
$$;

-- The same for every NPC whose goods the caller reads now, because its DM is gone
create or replace function public.npc_inventory_to_take(p_campaign_id uuid)
returns table(entry_id uuid, character_id uuid, dm_key_version integer)
language sql
stable
security definer
set search_path = ''
as $$
  select p.entry_id, p.character_id, e.dm_key_version
    from public.campaign_npcs n
    join public.campaign_inventory_parties p on p.character_id = n.character_id
    join public.campaign_inventory_entries e on e.id = p.entry_id
   where n.campaign_id = p_campaign_id
     and p.campaign_id = p_campaign_id
     and private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm'])
     and (p.wrap_anew or p.recipient_id <> (select auth.uid()))
     and private.character_reader(n.character_id) = (select auth.uid())
   order by e.dm_key_version desc, p.entry_id
   limit 500;
$$;
revoke all on function public.npc_inventory_to_take(uuid) from public, anon;
grant execute on function public.npc_inventory_to_take(uuid) to authenticated;

-- Nobody can open those yet, so their reader is not asked to wrap them for the DM key
create or replace function public.inventory_dm_stale(p_campaign_id uuid)
returns table (entry_id uuid, character_id uuid, party_id uuid, wrapped_key text, reader_key_version integer)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, p.character_id, p.party_id, encode(p.wrapped_key, 'base64'), e.reader_key_version
    from public.campaign_inventory_parties p
    join public.campaign_inventory_entries e on e.id = p.entry_id
    join public.campaigns c on c.id = e.campaign_id
   where p.campaign_id = p_campaign_id
     and p.recipient_id = (select auth.uid())
     and not p.wrap_anew
     and private.is_campaign_member(p_campaign_id)
     and c.dm_key_version > 0
     and (e.dm_key_version < c.dm_key_version or e.dm_wrap_broken)
   order by e.created_at
   limit 200;
$$;

-- ------------------------------------------------------------------------------
-- 4. Closing
-- ------------------------------------------------------------------------------

-- What makes the shell stays as it is, for the server too. Other columns may
-- change: a later migration that touches every profile must not break off here.
create function private.keep_closed_account()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'The account was deleted' using errcode = '42501', detail = 'account_deleted';
end;
$$;
revoke all on function private.keep_closed_account() from public;
create trigger a_keep_closed_account
  before update on public.profiles
  for each row when (old.deleted_at is not null
    and (old.username, old.display_name, old.avatar_url, old.public_key_x25519, old.public_key_mlkem, old.public_key_ed25519, old.public_key_mldsa, old.is_admin, old.is_banned, old.deleted_at, old.closing_since)
        is distinct from (new.username, new.display_name, new.avatar_url, new.public_key_x25519, new.public_key_mlkem, new.public_key_ed25519, new.public_key_mldsa, new.is_admin, new.is_banned, new.deleted_at, new.closing_since))
  execute function private.keep_closed_account();

-- An account is deleted only through the functions below: a plain deletion
-- would close what others still read
create function private.refuse_plain_deletion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('realm.erasing_account', true), '') <> old.id::text then
    raise exception 'Accounts are deleted with public.request_account_deletion' using errcode = '55000', detail = 'plain_deletion';
  end if;
  return old;
end;
$$;
revoke all on function private.refuse_plain_deletion() from public, anon, authenticated;
create trigger a_refuse_plain_deletion
  before delete on auth.users
  for each row execute function private.refuse_plain_deletion();
-- What this replaces. drop_quests_of_character stays: it is about deleting characters.
drop trigger keep_what_others_need on auth.users;
drop function private.keep_what_others_need();
drop function private.losses_with_account(uuid);
drop trigger pass_crowns_then_leave on auth.users;
drop function private.leave_campaigns_of_account();
drop trigger pass_crowns_before_deletion on auth.users;
drop function private.pass_crowns_of_account();

-- The roles at the end of a fight, as with a pause: who was DM then stays the
-- DM of what happened, also when they leave. Readers judge by the row at the
-- last event, which no resumption ends.
create function private.keep_last_roles(p_encounter_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.campaign_encounter_pauses as p (encounter_id, campaign_id, seq, paused_at, dm_ids, owners)
  select e.id, e.campaign_id, e.last_seq, coalesce(e.ended_at, now()),
         coalesce((select array_agg(m.user_id) from public.campaign_members m where m.campaign_id = e.campaign_id and m.role = 'dm'), '{}'),
         coalesce((select jsonb_object_agg(ch.id, ch.owner_id) from public.characters ch where ch.campaign_id = e.campaign_id and ch.kind = 'pc'), '{}'::jsonb)
    from public.campaign_encounters e
   where e.id = p_encounter_id
  on conflict (encounter_id, seq) do update set resumed_at = null;
$$;
revoke all on function private.keep_last_roles(uuid) from public, anon, authenticated;

create or replace function public.end_encounter(p_encounter_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
begin
  select e.campaign_id into v_campaign from public.campaign_encounters e where e.id = p_encounter_id and e.status in ('running', 'paused') for update;
  if v_campaign is null or not private.is_campaign_dm(v_campaign) then
    raise exception 'Only DM roles end an open encounter' using errcode = '42501';
  end if;
  perform private.keep_last_roles(p_encounter_id);
  update public.campaign_encounters set status = 'ended', ended_at = now(), paused_at = null where id = p_encounter_id;
end;
$$;

-- Who takes over each own campaign, as the person chose it, with the DM key
-- their browser wrapped for that member. Only here until the account is
-- deleted: a change of mind leaves nothing behind. Without a row the Co-Owner
-- of then inherits; a row without a member means nobody.
create table private.closing_heirs (
  user_id         uuid not null references public.profiles (id) on delete cascade,
  campaign_id     uuid not null references public.campaigns (id) on delete cascade,
  heir_id         uuid null references public.profiles (id) on delete set null,
  dm_key_version  integer null,
  wrapped_key     bytea null check (octet_length(wrapped_key) = 1181),
  -- The public key it was wrapped for
  recipient_key   text null,
  primary key (user_id, campaign_id),
  check (num_nulls(dm_key_version, wrapped_key, recipient_key) in (0, 3))
);
create index idx_closing_heirs_campaign on private.closing_heirs (campaign_id);
create index idx_closing_heirs_heir on private.closing_heirs (heir_id) where heir_id is not null;
alter table private.closing_heirs enable row level security;
revoke all on private.closing_heirs from public, anon, authenticated;

-- Whether a session has shown its second factor, as isConfirmed in the app (mfaGate.ts)
create function private.is_full_sign_in(p_user_id uuid, p_session_id uuid, p_level text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_level = 'aal2' or exists (
    select 1 from public.confirmed_sessions c
     where c.session_id = p_session_id and c.user_id = p_user_id
       and (c.method = 'app-device' or not exists (select 1 from auth.mfa_factors f where f.user_id = p_user_id and f.status = 'verified'))
  )
$$;
revoke all on function private.is_full_sign_in(uuid, uuid, text) from public, anon, authenticated;

-- Step 1: the person asks for it. Every session ends; nothing else changes yet.
-- p_heirs: { "<campaign>": null or { "id": "<member>", "key": null or
-- { "version", "wrapped", "recipient" } } } for every own campaign, as the
-- person was shown it. p_kept_at: closing_kept_at as the page read it, so one
-- from before a change of mind can't ask again.
create function public.request_account_deletion(p_user_id uuid, p_heirs jsonb, p_kept_at timestamptz default null)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles;
begin
  perform 1 from public.campaigns c where c.owner_id = p_user_id order by c.id for update;
  select p.* into v_profile from public.profiles p where p.id = p_user_id and p.deleted_at is null for update;
  if v_profile.id is null or v_profile.is_banned then
    raise exception 'No open account' using errcode = 'P0002', detail = 'no_account';
  end if;
  -- Sent twice: the first one counts, and a sign-in since then stays
  if v_profile.closing_since is not null then
    return v_profile.closing_since;
  end if;
  if v_profile.closing_kept_at is distinct from p_kept_at then
    raise exception 'The account was kept meanwhile' using errcode = '23514', detail = 'kept_meanwhile';
  end if;
  if jsonb_typeof(p_heirs) is distinct from 'object'
     or exists (select 1 from public.campaigns c where c.owner_id = p_user_id and not p_heirs ? c.id::text)
     or exists (select 1 from jsonb_object_keys(p_heirs) k where not exists (select 1 from public.campaigns c where c.owner_id = p_user_id and c.id::text = k))
     or exists (
       select 1 from jsonb_each(p_heirs) h
         join public.campaigns c on c.id::text = h.key
        where h.value <> 'null'::jsonb
          and not exists (
            select 1 from public.campaign_members m join public.profiles p on p.id = m.user_id
             where m.campaign_id = c.id and m.user_id::text = h.value ->> 'id' and m.user_id <> p_user_id
               and m.role in ('dm', 'player') and private.may_own(m.user_id)
               and (coalesce(h.value -> 'key', 'null'::jsonb) = 'null'::jsonb
                    or ((h.value -> 'key' ->> 'version')::integer = c.dm_key_version and h.value -> 'key' ->> 'recipient' = p.public_key_x25519))
          )
     ) then
    raise exception 'The campaigns are not as shown any more' using errcode = '23514', detail = 'heirs_changed';
  end if;
  delete from private.closing_heirs h where h.user_id = p_user_id;
  insert into private.closing_heirs (user_id, campaign_id, heir_id, dm_key_version, wrapped_key, recipient_key)
  select p_user_id, h.key::uuid, (h.value ->> 'id')::uuid, (h.value -> 'key' ->> 'version')::integer, decode(h.value -> 'key' ->> 'wrapped', 'base64'), h.value -> 'key' ->> 'recipient'
    from jsonb_each(p_heirs) h;
  update public.profiles p set closing_since = now(), closing_tried_at = null, closing_kept_told = true where p.id = p_user_id;
  delete from auth.sessions s where s.user_id = p_user_id;
  return now();
end;
$$;
revoke all on function public.request_account_deletion(uuid, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.request_account_deletion(uuid, jsonb, timestamptz) to service_role;

-- A whole sign-in since then ends the wish. All sessions ended with it, so any
-- that is there is a new one; a password without the second factor is none.
create function private.keep_account(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- As begin_closing_account: whoever comes second sees what the first one did
  perform 1 from public.profiles p where p.id = p_user_id and p.closing_since is not null and p.closing_begun_at is null and p.deleted_at is null for update;
  if not found or not exists (select 1 from auth.sessions s where s.user_id = p_user_id and private.is_full_sign_in(p_user_id, s.id, s.aal::text)) then
    return false;
  end if;
  update public.profiles p set closing_since = null, closing_tried_at = null, closing_kept_at = now(), closing_kept_told = false where p.id = p_user_id;
  delete from private.closing_heirs h where h.user_id = p_user_id;
  return true;
end;
$$;
revoke all on function private.keep_account(uuid) from public, anon, authenticated;

-- The server asks with every request of such an account; true once, when the person has to be told
create function public.keep_account(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.keep_account(p_user_id);
  update public.profiles p set closing_kept_told = true where p.id = p_user_id and not p.closing_kept_told;
  return found;
end;
$$;
revoke all on function public.keep_account(uuid) from public, anon, authenticated;
grant execute on function public.keep_account(uuid) to service_role;

-- Step 2, a transaction of its own, after the three days: suspended and signed
-- out everywhere. An access token already handed out works in the database for
-- up to an hour more, because only our server asks for the suspension. From
-- here on nothing brings the account back.
-- p_since: after a backup was put back, when the deletion had been asked for.
-- That account was deleted before, so nobody is asked again.
create function public.begin_closing_account(p_user_id uuid, p_since timestamptz default null)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles;
  v_again boolean;
  v_since timestamptz;
begin
  -- The campaigns are held first: a role or a crown that changes at the same moment finds a campaign without its owner
  perform 1 from public.campaigns c where c.owner_id = p_user_id order by c.id for update;
  select p.* into v_profile from public.profiles p where p.id = p_user_id and p.deleted_at is null for update;
  if v_profile.id is null then
    raise exception 'No open account' using errcode = 'P0002', detail = 'no_account';
  end if;
  if v_profile.closing_begun_at is not null then
    return v_profile.closing_since;
  end if;
  if p_since is null and (v_profile.closing_since is null or v_profile.closing_since > now() - interval '3 days') then
    raise exception 'Not due yet' using errcode = '55000', detail = 'not_due';
  end if;
  -- Somebody may be signing in right now. Whoever holds this row makes the other wait, so a sign-in
  -- is either seen here, and everything is undone, or it finds a suspended account. Never half of both.
  perform 1 from auth.users u where u.id = p_user_id for update;
  with gone as (delete from auth.sessions s where s.user_id = p_user_id returning s.id, s.aal::text as level)
  select coalesce(bool_or(private.is_full_sign_in(p_user_id, g.id, g.level)), false) into v_again from gone g;
  if p_since is null and v_again then
    raise exception 'The person signed in again' using errcode = '55000', detail = 'signed_in';
  end if;
  v_since := least(v_profile.closing_since, p_since, now());
  update public.profiles p set is_banned = true, closing_since = v_since, closing_begun_at = now() where p.id = p_user_id;
  update public.campaigns c set ownerless_since = now() where c.owner_id = p_user_id and c.ownerless_since is null;
  -- From here on a campaign is only taken over with the rules of take_over_campaign
  update public.campaign_crown_requests r set ended_at = now(), outcome = 'dropped'
    from public.campaigns c
   where c.id = r.campaign_id and r.ended_at is null and (c.owner_id = p_user_id or r.requester_id = p_user_id);
  update public.campaign_invites i set revoked_at = now()
    from public.campaigns c
   where c.id = i.campaign_id and c.owner_id = p_user_id and i.revoked_at is null;
  -- As BAN_FOREVER in the app; the sign-in service can't read 'infinity'
  update auth.users u set banned_until = now() + interval '100 years' where u.id = p_user_id;
  return v_since;
end;
$$;
revoke all on function public.begin_closing_account(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.begin_closing_account(uuid, timestamptz) to service_role;

-- As in 20261203070000_profiles_without_email_and_campaign_guards.sql, without deleted accounts
create or replace function public.admin_list_users(p_query text default null, p_limit integer default 100)
returns table (
  id uuid,
  username text,
  display_name text,
  email text,
  avatar_url text,
  is_admin boolean,
  is_banned boolean,
  mfa_enabled boolean,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.username, p.display_name, u.email::text, p.avatar_url,
         p.is_admin, p.is_banned, p.mfa_enabled, p.created_at, p.updated_at
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.deleted_at is null and (coalesce(trim(p_query), '') = ''
     or strpos(lower(p.username), lower(trim(p_query))) > 0
     or strpos(lower(coalesce(p.display_name, '')), lower(trim(p_query))) > 0
     or strpos(lower(coalesce(u.email, '')), lower(trim(p_query))) > 0)
  order by p.created_at desc
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
$$;

-- Whether somebody may carry a campaign: neither suspended nor going
create function private.may_own(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p where p.id = p_user_id and p.is_banned is not true and p.closing_since is null and p.deleted_at is null)
$$;
revoke all on function private.may_own(uuid) from public, anon, authenticated;

-- Neither crown goes to somebody who couldn't carry it, on whatever way it moves.
-- The functions that move one hold the campaign's row, as close_account does:
-- whoever comes second sees what the first one did.
create function private.refuse_closing_crowns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (new.owner_id is distinct from old.owner_id and not private.may_own(new.owner_id))
     or (new.deputy_owner_id is distinct from old.deputy_owner_id and new.deputy_owner_id is not null and not private.may_own(new.deputy_owner_id)) then
    raise exception 'This account can''t carry a campaign' using errcode = '23514', detail = 'invalid_target';
  end if;
  -- Who takes over was settled when the owner's account began to close
  if old.ownerless_since is not null and old.owner_id = (select auth.uid()) and new.deputy_owner_id is distinct from old.deputy_owner_id then
    raise exception 'The account of the owner is closing' using errcode = '42501', detail = 'forbidden';
  end if;
  return new;
end;
$$;
revoke all on function private.refuse_closing_crowns() from public, anon, authenticated;
create trigger a_refuse_closing_crowns
  before update of owner_id, deputy_owner_id on public.campaigns
  for each row execute function private.refuse_closing_crowns();

-- As in 20261223090000_roles_and_crowns.sql; a silver crown on such an account doesn't turn gold
create or replace function public.leave_campaign(p_campaign_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_owner uuid;
  v_deputy uuid;
begin
  if v_caller is null or not private.is_campaign_member(p_campaign_id) then
    raise exception 'Not a member of this campaign' using errcode = '42501', detail = 'forbidden';
  end if;
  select c.owner_id, c.deputy_owner_id into v_owner, v_deputy from public.campaigns c where c.id = p_campaign_id for update;
  if v_owner = v_caller then
    if v_deputy is null or not private.may_own(v_deputy) then
      raise exception 'Pass the crown on first' using errcode = '23514', detail = 'owner_must_pass';
    end if;
    perform private.move_crown(p_campaign_id, v_deputy, null, 'dropped');
    perform private.write_crown_log(p_campaign_id, 'crown.inherited', null, v_deputy);
  end if;
  delete from public.campaign_members m where m.campaign_id = p_campaign_id and m.user_id = v_caller;
end;
$$;

-- As there; a request of such an account ends, and holds up no other one
create or replace function private.settle_crown_requests(p_campaign_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_due record;
  v_owner uuid;
  v_request public.campaign_crown_requests;
  v_moved integer := 0;
begin
  for v_due in
    select r.id, r.campaign_id
      from public.campaign_crown_requests r
      join public.campaigns c on c.id = r.campaign_id and not c.is_suspended
     where r.ended_at is null and r.mailed_at is not null and r.due_at <= now()
       and (p_campaign_id is null or r.campaign_id = p_campaign_id)
     order by r.due_at
  loop
    select c.owner_id into v_owner from public.campaigns c where c.id = v_due.campaign_id for update;
    -- Refused or withdrawn while this waited for the lock
    select r.* into v_request from public.campaign_crown_requests r where r.id = v_due.id and r.ended_at is null for update;
    continue when v_owner is null or v_request.id is null;
    if not private.may_own(v_request.requester_id) then
      -- Who asked may still keep their account: the request waits as long
      continue when exists (select 1 from public.profiles p where p.id = v_request.requester_id and not p.is_banned and p.closing_since is not null and p.closing_begun_at is null);
      update public.campaign_crown_requests r set ended_at = now(), outcome = 'dropped' where r.id = v_request.id;
      perform private.write_crown_log(v_due.campaign_id, 'crown.request_ended', null, v_request.requester_id);
      continue;
    end if;
    begin
      perform private.move_crown(v_due.campaign_id, v_request.requester_id, null, 'taken_over');
      perform private.write_crown_log(v_due.campaign_id, 'crown.taken_over', v_request.requester_id, v_owner);
      v_moved := v_moved + 1;
    exception when sqlstate 'PT413' then
      -- Owns too many campaigns by now
      update public.campaign_crown_requests r set ended_at = now(), outcome = 'dropped' where r.id = v_request.id;
      perform private.write_crown_log(v_due.campaign_id, 'crown.request_ended', null, v_request.requester_id);
    end;
  end loop;
  if p_campaign_id is null then
    delete from public.campaign_crown_requests r where r.ended_at < now() - interval '90 days';
  end if;
  return v_moved;
end;
$$;

-- Rows about the person and nothing else. Some are still written afterwards, when
-- somebody finishes what the account had sent, so the last step asks again.
create function private.drop_rows_of_account(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.campaign_messages m where m.sender_id = p_user_id;
  delete from public.campaign_journal_private j where j.user_id = p_user_id;
  delete from public.campaign_member_visits v where v.user_id = p_user_id;
  delete from public.campaign_assistant_consents a where a.user_id = p_user_id;
  delete from public.campaign_crown_requests r where r.requester_id = p_user_id;
  delete from public.wiki_reads w where w.user_id = p_user_id;
  -- Also what others were told about them ("... joined"): the key names the account
  delete from public.notifications n where n.user_id = p_user_id or position(p_user_id::text in n.subject_key) > 0;
  delete from public.user_catalog_index i where i.user_id = p_user_id;
  delete from private.document_step_counts c where c.user_id = p_user_id;
  delete from private.map_action_counts c where c.user_id = p_user_id;
  -- Signed by them and never taken over: ended, not confirmed
  delete from public.character_proposals p where p.author_id = p_user_id;
  delete from public.character_edits e where e.author_id = p_user_id;
  delete from public.character_play_outcomes o where o.sender_id = p_user_id;
  -- Signing in
  delete from public.account_devices d where d.user_id = p_user_id;
  delete from public.account_events e where e.user_id = p_user_id;
  delete from public.sign_in_attempts a where a.user_id = p_user_id;
  delete from public.trusted_devices d where d.user_id = p_user_id;
  delete from public.confirmed_sessions c where c.user_id = p_user_id;
  delete from public.mail_code_pauses p where p.started_by = p_user_id;
  delete from public.used_passwords w where w.user_id = p_user_id;
  delete from public.user_key_vaults v where v.user_id = p_user_id;
  delete from public.user_recovery_codes c where c.user_id = p_user_id;
  delete from public.password_seed_challenges s where s.user_id = p_user_id;
  -- Text and notes may say who wrote it (20270101130000)
  delete from public.feedback_reports f where f.user_id = p_user_id;
end;
$$;
revoke all on function private.drop_rows_of_account(uuid) from public, anon, authenticated;

-- Step 3, called by the job below: what belongs to the person goes
create function private.close_account(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign record;
  v_heir private.closing_heirs;
  v_to uuid;
  v_characters uuid[];
  v_entries uuid[];
  v_open uuid[];
  v_fight uuid;
  v_place record;
begin
  -- With a caller, a DM who alone holds a key could not go (keep_last_key_holder)
  if (select auth.uid()) is not null then
    raise exception 'Only the server closes accounts' using errcode = '42501';
  end if;
  -- One order for everyone: campaigns, the profile, characters, then entries
  perform 1 from public.campaigns c
    where c.owner_id = p_user_id or exists (select 1 from public.campaign_members m where m.campaign_id = c.id and m.user_id = p_user_id)
    order by c.id for update;
  perform 1 from public.profiles p where p.id = p_user_id and p.deleted_at is null for update;
  if not found then
    raise exception 'No open account' using errcode = 'P0002', detail = 'no_account';
  end if;
  -- Longer than an access token is valid (jwt_expiry, one hour) and a request runs
  if not exists (select 1 from public.profiles p where p.id = p_user_id and p.is_banned and p.closing_begun_at < now() - interval '70 minutes')
     or exists (select 1 from auth.sessions s where s.user_id = p_user_id) then
    raise exception 'The account is not suspended long enough' using errcode = '55000', detail = 'account_not_suspended';
  end if;
  perform 1 from public.characters c where c.owner_id = p_user_id and c.kind = 'pc' order by c.id for update;

  -- 1. Fights that ended before their roles were stored
  for v_fight in
    select e.id from public.campaign_encounters e
      join public.campaign_members m on m.campaign_id = e.campaign_id and m.user_id = p_user_id
     where e.status = 'ended'
       and not exists (select 1 from public.campaign_encounter_pauses p where p.encounter_id = e.id and p.seq = e.last_seq and p.resumed_at is null)
  loop
    perform private.keep_last_roles(v_fight);
  end loop;

  -- 2. Own campaigns: whoever was chosen inherits, if they can still carry it. One nobody else plays in
  --    or could ever open goes at once; the others wait for somebody to take them over.
  perform set_config('realm.crown_inherited', 'on', true);
  perform set_config('realm.campaign_ends', 'on', true);
  for v_campaign in
    select c.id, c.deputy_owner_id, c.campaign_key_version, c.dm_key_version from public.campaigns c where c.owner_id = p_user_id order by c.id for update
  loop
    select h.* into v_heir from private.closing_heirs h where h.user_id = p_user_id and h.campaign_id = v_campaign.id;
    v_to := case when v_heir.user_id is null then v_campaign.deputy_owner_id else v_heir.heir_id end;
    if v_to is not null and private.may_own(v_to)
       and exists (select 1 from public.campaign_members m where m.campaign_id = v_campaign.id and m.user_id = v_to and m.role in ('dm', 'player')) then
      update public.campaign_members m set role = 'dm' where m.campaign_id = v_campaign.id and m.user_id = v_to and m.role <> 'dm';
      -- Useless once the key or the member's own changed: then the other DMs hand on the new one
      insert into public.campaign_keys (campaign_id, user_id, key_kind, key_version, wrapped_key, distributed_by)
      select v_campaign.id, v_to, 'dm', v_heir.dm_key_version, v_heir.wrapped_key, null
        from public.profiles p
       where p.id = v_to and v_heir.dm_key_version = v_campaign.dm_key_version and v_heir.recipient_key = p.public_key_x25519
         and not exists (select 1 from public.campaign_keys k where k.campaign_id = v_campaign.id and k.user_id = v_to and k.key_kind = 'dm' and k.key_version = v_heir.dm_key_version and k.broken_at is null);
      perform private.move_crown(v_campaign.id, v_to, null, 'dropped');
      perform private.write_crown_log(v_campaign.id, 'crown.inherited', null, v_to);
    elsif not exists (select 1 from public.campaign_members m where m.campaign_id = v_campaign.id and m.user_id <> p_user_id)
       or (v_campaign.campaign_key_version > 0 and not exists (
             select 1 from public.campaign_keys k join public.campaign_members m on m.campaign_id = k.campaign_id and m.user_id = k.user_id
              where k.campaign_id = v_campaign.id and k.key_kind = 'campaign' and k.user_id <> p_user_id)) then
      delete from public.campaigns c where c.id = v_campaign.id;
    else
      -- The 14 days to take it over count from now, however long the closing was held up. After a backup
      -- was put back as well: somebody may have taken it over since then, and only this brings it back to them.
      update public.campaigns c set deputy_owner_id = null, ownerless_since = now() where c.id = v_campaign.id;
    end if;
  end loop;
  perform set_config('realm.campaign_ends', '', true);
  perform set_config('realm.crown_inherited', '', true);
  delete from private.closing_heirs h where h.user_id = p_user_id;

  -- 3. Their characters. NPCs belong to their campaign and stay.
  update public.campaign_npcs n set controller_id = null, controller_can_play = false where n.controller_id = p_user_id;
  update public.campaign_trades t set status = 'cancelled', updated_at = now() where t.created_by = p_user_id and t.status = 'open';
  select coalesce(array_agg(c.id), '{}') into v_characters from public.characters c where c.owner_id = p_user_id and c.kind = 'pc';
  select coalesce(array_agg(distinct i.entry_id), '{}') into v_entries
    from public.campaign_inventory_parties i where i.character_id = any (v_characters);
  -- What is still open with someone else ends for both sides first: an answer
  -- afterwards would book the one side that is left
  select coalesce(array_agg(distinct e.distribution_id), '{}') into v_open
    from public.campaign_inventory_entries e
   where (e.id = any (v_entries) or e.author_id = p_user_id) and e.distribution_id is not null and (e.status = 'pending' or e.check_state = 'waiting');
  perform 1 from public.campaign_inventory_entries e
    where e.id = any (v_entries) or e.distribution_id = any (v_open) order by e.id for update;
  update public.campaign_inventory_entries e set status = 'withdrawn', decided_at = now(), decided_by = null
   where e.distribution_id = any (v_open) and e.status = 'pending';
  perform set_config('app.inventory_check', 'on', true);
  update public.campaign_inventory_entries e set check_state = 'declined', checked_at = now(), status = 'declined'
   where e.distribution_id = any (v_open) and e.check_state = 'waiting';
  perform set_config('app.inventory_check', 'off', true);
  -- What their characters owned goes with them; the other side of a finished transfer stays
  delete from public.campaign_inventory_entries e where e.id = any (v_entries);
  delete from public.characters c where c.id = any (v_characters);

  -- 4. Content in other campaigns that nobody else could ever open
  delete from public.campaign_content cc
   where cc.creator_id = p_user_id
     and cc.visibility = 'selected'
     and not exists (
       select 1 from public.campaign_content_key_grants g
        where g.content_id = cc.id and g.recipient_id is distinct from p_user_id
     );

  -- 5. Rows about the person
  perform private.drop_rows_of_account(p_user_id);
  -- An invite's note says in plain text whom it was for
  update public.registration_invites r set note = null
   where r.created_by = p_user_id or exists (select 1 from public.registration_invite_uses u where u.invite_id = r.id and u.user_id = p_user_id);
  update public.registration_invites r set created_by = null where r.created_by = p_user_id;
  delete from public.registration_invite_uses u where u.user_id = p_user_id;
  -- What an admin did, or what was done to the account, stays on record without address and details
  update public.admin_audit_logs a set ip_address = null where a.admin_id = p_user_id;
  update public.admin_audit_logs a set metadata = '{}'::jsonb where a.target_id = p_user_id::text;
  update public.notifications n set actor_id = null where n.actor_id = p_user_id;
  -- Leaving asks for new keys, as always; the copies open nothing without the vault
  delete from public.campaign_members m where m.user_id = p_user_id;
  -- Leaving hands NPCs to the owner; this holds also where no membership was left
  for v_campaign in
    select distinct c.campaign_id as id from public.characters c join public.campaigns g on g.id = c.campaign_id
     where c.owner_id = p_user_id and c.kind = 'npc' and g.owner_id <> p_user_id
  loop
    perform private.reassign_npcs(v_campaign.id, p_user_id);
  end loop;
  -- Only now: leaving writes an entry of its own ("member.left")
  update public.campaign_logs l set actor_id = null where l.actor_id = p_user_id;
  update public.campaign_logs l set subject_user_id = null where l.subject_user_id = p_user_id;
  delete from public.campaign_keys k where k.user_id = p_user_id;
  delete from public.campaign_content_key_grants g where g.recipient_id = p_user_id;
  delete from public.character_key_grants g where g.recipient_id = p_user_id;

  -- Their own pictures go on the list the server clears; files that belong to a campaign stay
  insert into public.media_removals (bucket_id, object_path)
    select m.bucket_id, m.object_path from public.media_objects m
     where m.subject_type = 'user' and m.subject_id = p_user_id
    on conflict do nothing;
  delete from public.media_objects m where m.subject_type = 'user' and m.subject_id = p_user_id;
  update public.media_objects m set uploaded_by = null where m.uploaded_by = p_user_id;
  -- Tables of the sign-in and storage service come and go with their versions
  for v_place in
    select a.attrelid::regclass as name, a.attname from pg_attribute a
     where a.attrelid in (to_regclass('storage.objects'), to_regclass('storage.s3_multipart_uploads'), to_regclass('storage.s3_multipart_uploads_parts'))
       and a.attname in ('owner', 'owner_id') and not a.attisdropped
  loop
    execute format('update %s set %I = null where %I::text = $1', v_place.name, v_place.attname, v_place.attname) using p_user_id::text;
  end loop;
  -- Last, because every deletion above still counts there
  delete from public.storage_usage s where s.subject_type = 'user' and s.subject_id = p_user_id;

  -- 6. The shell
  update public.profiles p
     set username = 'deleted_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16),
         display_name = null, avatar_url = null, mfa_enabled = false, last_password_change = null,
         is_admin = false, is_banned = true, public_key_x25519 = null, public_key_mlkem = null, deleted_at = now()
   where p.id = p_user_id;

  for v_place in
    select a.attrelid::regclass as name from pg_attribute a
      join unnest(array['sessions', 'refresh_tokens', 'identities', 'mfa_factors', 'mfa_recovery_code_sets', 'one_time_tokens', 'flow_state',
                        'webauthn_credentials', 'webauthn_challenges', 'oauth_consents', 'oauth_authorizations', 'scim_users']) as t (name)
        on a.attrelid = to_regclass('auth.' || t.name)
     where a.attname = 'user_id' and not a.attisdropped
  loop
    execute format('delete from %s where user_id::text = $1', v_place.name) using p_user_id::text;
  end loop;
  -- realtime.messages: only table names under the account's random id, and they expire by themselves
  -- The sign-in log names e-mail and address (IP)
  delete from auth.audit_log_entries a
   where a.payload ->> 'actor_id' = p_user_id::text or a.payload -> 'traits' ->> 'user_id' = p_user_id::text;
  update auth.users u
     set email = null, phone = null, encrypted_password = null, raw_user_meta_data = '{}'::jsonb, raw_app_meta_data = '{}'::jsonb,
         email_change = '', phone_change = '', confirmation_token = '', recovery_token = '', email_change_token_new = '',
         email_change_token_current = '', phone_change_token = '', reauthentication_token = '',
         last_sign_in_at = null, email_confirmed_at = null, phone_confirmed_at = null,
         banned_until = now() + interval '100 years', deleted_at = now()
   where u.id = p_user_id;
end;
$$;
revoke all on function private.close_account(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 5. A campaign without its owner
-- ------------------------------------------------------------------------------

-- Nobody joins a campaign whose owner is going
create function private.refuse_ownerless_invites()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.campaigns c where c.id = new.campaign_id and c.ownerless_since is not null) then
    raise exception 'The campaign has no owner' using errcode = '23514', detail = 'campaign_ownerless';
  end if;
  return new;
end;
$$;
revoke all on function private.refuse_ownerless_invites() from public, anon, authenticated;
create trigger refuse_ownerless_invites
  before insert on public.campaign_invites
  for each row execute function private.refuse_ownerless_invites();

-- As in 20261203100000_campaign_seats_as_plan_limit.sql, and not without an owner
create or replace function public.redeem_campaign_invite(p_code text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_invite public.campaign_invites%rowtype;
  v_campaign public.campaigns%rowtype;
  v_member_count integer;
begin
  if v_user_id is null then
    raise exception 'invite_unauthenticated' using errcode = '28000';
  end if;

  select * into v_invite
  from public.campaign_invites
  where code = private.normalize_invite_code(p_code)
  for update;

  if not found or v_invite.revoked_at is not null then
    raise exception 'invite_invalid' using errcode = 'P0001';
  end if;

  select * into v_campaign
  from public.campaigns
  where id = v_invite.campaign_id
  for update;

  if not found or v_campaign.is_suspended or v_campaign.is_archived or v_campaign.ownerless_since is not null then
    raise exception 'invite_invalid' using errcode = 'P0001';
  end if;

  if v_campaign.owner_id = v_user_id or exists (
    select 1 from public.campaign_members
    where campaign_id = v_campaign.id and user_id = v_user_id
  ) then
    return v_campaign.public_id;
  end if;

  if v_invite.expires_at <= now() then
    raise exception 'invite_expired' using errcode = 'P0001';
  end if;
  if v_invite.max_uses is not null and v_invite.use_count >= v_invite.max_uses then
    raise exception 'invite_used_up' using errcode = 'P0001';
  end if;

  select count(*) into v_member_count
  from public.campaign_members
  where campaign_id = v_campaign.id;

  if v_member_count >= (private.current_plan_limits()).max_campaign_seats then
    raise exception 'invite_campaign_full' using errcode = 'P0001';
  end if;

  insert into public.campaign_members (campaign_id, user_id, role)
  values (v_campaign.id, v_user_id, v_invite.role);

  update public.campaign_invites
  set use_count = use_count + 1
  where id = v_invite.id;

  return v_campaign.public_id;
end;
$$;

create function private.campaign_ownerless(p_campaign_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.campaigns c where c.id = p_campaign_id and c.ownerless_since is not null)
$$;
create function private.campaign_protected(p_campaign_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.campaigns c where c.id = p_campaign_id and c.protected_until > now())
$$;
revoke all on function private.campaign_ownerless(uuid), private.campaign_protected(uuid) from public, anon;
grant execute on function private.campaign_ownerless(uuid), private.campaign_protected(uuid) to authenticated;

-- A role waits for an account that begins to close at the same moment, and then sees it
create function private.hold_campaign(p_campaign_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  select 1 from public.campaigns c where c.id = p_campaign_id and private.is_campaign_member(p_campaign_id) for update
$$;
revoke all on function private.hold_campaign(uuid) from public, anon;
grant execute on function private.hold_campaign(uuid) to authenticated;

-- As in 20261223090000_roles_and_crowns.sql, with the time without an owner and after a take-over
create or replace function private.protect_owner_membership()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_owner uuid;
  v_ownerless boolean;
begin
  if tg_op <> 'DELETE' and new.role in ('owner', 'co_owner') then
    new.role := 'dm';
  end if;
  if current_user not in ('authenticated', 'anon') then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    raise exception 'Members join only with an invite' using errcode = '42501', detail = 'forbidden';
  end if;

  v_owner := private.campaign_owner_id(old.campaign_id);
  -- Without an owner, and for a while after a take-over, nobody shuts others out
  if old.user_id is distinct from (select auth.uid()) then
    perform private.hold_campaign(old.campaign_id);
    v_ownerless := private.campaign_ownerless(old.campaign_id);
    if (tg_op = 'DELETE' or new.role is distinct from old.role) and v_ownerless
       or (tg_op = 'DELETE' or (old.role = 'dm' and new.role <> 'dm')) and private.campaign_protected(old.campaign_id) then
      raise exception 'Nobody is removed for now' using errcode = '42501', detail = 'members_protected';
    end if;
  end if;
  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id or new.campaign_id is distinct from old.campaign_id then
      raise exception 'A membership stays with its member' using errcode = '42501', detail = 'forbidden';
    end if;
    if new.role is distinct from old.role then
      if old.user_id = v_owner then
        raise exception 'The owner stays Dungeon Master' using errcode = '42501', detail = 'owner_role';
      end if;
      if 'dm' in (old.role, new.role) and v_owner is distinct from (select auth.uid()) then
        raise exception 'Only the owner appoints and removes DMs' using errcode = '42501', detail = 'dm_role';
      end if;
    end if;
    return new;
  end if;

  if old.user_id = v_owner then
    raise exception 'The owner leaves only by passing the crown on' using errcode = '42501', detail = 'owner_role';
  end if;
  if old.role = 'dm' and old.user_id is distinct from (select auth.uid()) and v_owner is distinct from (select auth.uid()) then
    raise exception 'Only the owner removes DMs' using errcode = '42501', detail = 'dm_role';
  end if;
  return old;
end;
$$;

-- Whoever carries the crown now: the campaign has an owner again, on whatever way it moved
create function private.owned_again()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.ownerless_since := null;
  return new;
end;
$$;
revoke all on function private.owned_again() from public, anon, authenticated;
create trigger a_owned_again
  before update of owner_id on public.campaigns
  for each row when (new.owner_id is distinct from old.owner_id and new.ownerless_since is not null)
  execute function private.owned_again();

-- As in 20261223090000_roles_and_crowns.sql; an owner who is going isn't asked
create or replace function private.crown_request_kind(p_campaign_id uuid, p_user_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_deputy uuid;
  v_absent integer;
begin
  select c.owner_id, c.deputy_owner_id into v_owner, v_deputy
    from public.campaigns c where c.id = p_campaign_id and not c.is_suspended and c.ownerless_since is null;
  if v_owner is null or v_owner = p_user_id or not private.may_own(p_user_id) or not private.user_has_campaign_role(p_campaign_id, p_user_id, array['dm']) then
    return null;
  end if;
  v_absent := private.absent_days(v_owner);
  if v_deputy = p_user_id then
    return case when v_absent >= 14 then 'deputy' end;
  end if;
  if v_absent >= 30 and (v_deputy is null or private.absent_days(v_deputy) >= 30) then
    return 'dm';
  end if;
  return null;
end;
$$;

-- After a take-over nothing of others is deleted for a while. Cascades and the
-- functions of the database run as their owner and pass.
-- Parts a save drops by itself (hidden passages, veils, places, ties, copies on a shelf) may go, or saving
-- would fail. That destroys more than emptying the text would, which keeps its
-- earlier versions; it is the price for texts that stay editable. The DM notes
-- beside a quest, a shop or a document go only with the whole and stay.
create function private.protection_keeps(p_campaign_id uuid, p_kind text, p_creator_id uuid, p_author_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_kind not in ('wiki_fragment', 'text_fragment', 'quest_veil', 'world_secret', 'whereabouts',
                        'encounter_note', 'document_place', 'map_secret', 'map_view', 'shop_paper', 'world_ties', 'sheet_allowance')
     and (p_creator_id is distinct from (select auth.uid()) or p_author_id is distinct from (select auth.uid()))
     and private.campaign_protected(p_campaign_id) and private.is_campaign_dm(p_campaign_id)
$$;
revoke all on function private.protection_keeps(uuid, text, uuid, uuid) from public, anon;
grant execute on function private.protection_keeps(uuid, text, uuid, uuid) to authenticated;

create function private.keep_protected_content()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') and private.protection_keeps(old.campaign_id, old.kind, old.creator_id, old.author_id) then
    raise exception 'Content of others stays for now' using errcode = '42501', detail = 'campaign_protected';
  end if;
  return old;
end;
$$;
revoke all on function private.keep_protected_content() from public, anon;
grant execute on function private.keep_protected_content() to authenticated;
create trigger a_keep_protected_content
  before delete on public.campaign_content
  for each row execute function private.keep_protected_content();

-- Which of these rows the protection keeps: asked before something is deleted that
-- consists of several rows, so a refusal never leaves half of it
create function public.protected_content(p_campaign_id uuid, p_ids uuid[])
returns setof uuid
language sql
stable
set search_path = ''
as $$
  select c.id from public.campaign_content c
   where c.campaign_id = p_campaign_id and c.id = any (p_ids)
     and private.protection_keeps(c.campaign_id, c.kind, c.creator_id, c.author_id)
$$;
revoke all on function public.protected_content(uuid, uuid[]) from public, anon;
grant execute on function public.protected_content(uuid, uuid[]) to authenticated;

create function private.keep_protected_revisions()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') and old.author_id is distinct from (select auth.uid()) and private.campaign_protected(old.campaign_id) then
    raise exception 'Content of others stays for now' using errcode = '42501', detail = 'campaign_protected';
  end if;
  return old;
end;
$$;
revoke all on function private.keep_protected_revisions() from public, anon;
grant execute on function private.keep_protected_revisions() to authenticated;
create trigger a_keep_protected_revisions
  before delete on public.campaign_content_revisions
  for each row execute function private.keep_protected_revisions();

-- A text without its key is as good as deleted. Keys go with a new one, which a
-- save makes: directly only those of other versions than the one in force.
-- Taking a text from somebody (withhold_content, leaving) leaves the DM roles' key.
create function private.keep_protected_grants()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') and private.campaign_protected(old.campaign_id)
     and private.key_in_force(old.content_id, old.key_version) then
    raise exception 'Keys of texts stay for now' using errcode = '42501', detail = 'campaign_protected';
  end if;
  return old;
end;
$$;
create function private.key_in_force(p_content_id uuid, p_key_version integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.campaign_content c where c.id = p_content_id and c.key_version = p_key_version)
$$;
revoke all on function private.key_in_force(uuid, integer) from public, anon;
grant execute on function private.key_in_force(uuid, integer) to authenticated;
revoke all on function private.keep_protected_grants() from public, anon;
grant execute on function private.keep_protected_grants() to authenticated;
create trigger a_keep_protected_grants
  before delete on public.campaign_content_key_grants
  for each row execute function private.keep_protected_grants();

-- An NPC's sheet likewise. Saving one replaces its keys one after the other, so
-- this looks at the end of the transaction: the DM roles still have a key of every section
create function private.keep_protected_npc_grants()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.characters c join public.character_sections s on s.character_id = c.id and s.section = old.section
     where c.id = old.character_id and c.kind = 'npc' and private.campaign_protected(c.campaign_id)
       and not exists (
         select 1 from public.character_key_grants g
          where g.character_id = s.character_id and g.section = s.section and g.key_version = s.key_version and g.recipient_kind = 'campaign_gm')
  ) then
    raise exception 'Keys of NPCs stay for now' using errcode = '42501', detail = 'campaign_protected';
  end if;
  return null;
end;
$$;
revoke all on function private.keep_protected_npc_grants() from public, anon, authenticated;
create constraint trigger z_keep_protected_npc_grants
  after delete on public.character_key_grants
  deferrable initially deferred
  for each row when (old.recipient_kind = 'campaign_gm') execute function private.keep_protected_npc_grants();

-- Files of others stay as well. As in 20261224230000_maps.sql, with the protection
create or replace function public.can_delete_media(p_user_id uuid, p_bucket_id text, p_object_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.media_objects m
    where m.bucket_id = p_bucket_id
      and m.object_path = p_object_path
      and (
        (m.bucket_id <> 'campaign-maps' and m.uploaded_by = p_user_id)
        or (m.subject_type = 'user' and m.subject_id = p_user_id)
        or (m.subject_type = 'campaign'
            and private.user_has_campaign_role(m.subject_id, p_user_id, array['owner', 'co_owner', 'dm'])
            and (m.uploaded_by = p_user_id or not private.campaign_protected(m.subject_id)))
      )
  );
$$;

-- What a DM no longer needs while files stay is noted and goes when the
-- protection ends: a deleted account leaves no picture nobody can find any more.
-- Whoever puts such a picture back in takes the note away again (p_unused false)
alter table public.media_objects add column unused_since timestamptz null;
comment on column public.media_objects.unused_since is 'Taken out of the campaign while its files were protected; deleted when the protection ends';
create index idx_media_objects_unused on public.media_objects (subject_id) where unused_since is not null;
create function public.put_media_aside(p_user_id uuid, p_bucket_id text, p_object_paths text[], p_unused boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.media_objects m set unused_since = case when p_unused then coalesce(m.unused_since, now()) end
   where m.bucket_id = p_bucket_id and m.object_path = any (p_object_paths) and m.subject_type = 'campaign'
     and (not p_unused or private.campaign_protected(m.subject_id))
     and private.user_has_campaign_role(m.subject_id, p_user_id, array['owner', 'co_owner', 'dm']);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.put_media_aside(uuid, text, text[], boolean) from public, anon, authenticated;
grant execute on function public.put_media_aside(uuid, text, text[], boolean) to service_role;

create function private.drop_unused_media()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  with gone as (
    delete from public.media_objects m using public.campaigns c
     where m.unused_since is not null and m.subject_type = 'campaign' and c.id = m.subject_id
       and (c.protected_until is null or c.protected_until <= now())
    returning m.bucket_id, m.object_path
  )
  insert into public.media_removals (bucket_id, object_path) select g.bucket_id, g.object_path from gone g on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function private.drop_unused_media() from public, anon, authenticated;

-- NPCs name no author: those from before the take-over stay
create function private.keep_protected_npcs()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and exists (
    select 1 from public.campaigns c
     where c.id = old.campaign_id and c.protected_until > now() and old.created_at < c.protected_until - interval '14 days'
  ) then
    raise exception 'NPCs of others stay for now' using errcode = '42501', detail = 'campaign_protected';
  end if;
  return old;
end;
$$;
revoke all on function private.keep_protected_npcs() from public, anon, authenticated;
create trigger a_keep_protected_npcs
  before delete on public.characters
  for each row when (old.kind = 'npc') execute function private.keep_protected_npcs();

-- As in 20261222210000_encounter_bookings.sql and 20261203130000_character_assignment.sql;
-- during the protection only what is one's own
create or replace function public.delete_encounter(p_encounter_id uuid, p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
  v_status text;
  v_tracks boolean;
  v_starter uuid;
begin
  select e.campaign_id, e.status, e.tracks_bookings, e.started_by into v_campaign, v_status, v_tracks, v_starter
    from public.campaign_encounters e where e.id = p_encounter_id for update;
  if v_campaign is null or not private.is_campaign_dm(v_campaign) then
    raise exception 'Only DM roles delete a fight' using errcode = '42501';
  end if;
  if v_starter is distinct from (select auth.uid()) and private.campaign_protected(v_campaign) then
    raise exception 'Fights of others stay for now' using errcode = '42501', detail = 'campaign_protected';
  end if;
  if v_status <> 'ended' then
    raise exception 'Only ended fights can be deleted' using errcode = '40001', detail = 'encounter_not_ended';
  end if;
  if p_force is not true and (not v_tracks or exists (select 1 from private.encounter_missing(p_encounter_id))) then
    raise exception 'Not everyone took over the result' using errcode = '40001', detail = 'encounter_unconfirmed';
  end if;
  delete from public.campaign_content c where c.id = p_encounter_id and c.campaign_id = v_campaign and c.kind = 'encounter_report';
  delete from public.campaign_encounters e where e.id = p_encounter_id;
end;
$$;
create or replace function public.release_character(p_character_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_campaign_id uuid;
  v_owner uuid;
begin
  select c.campaign_id, c.owner_id into v_campaign_id, v_owner from public.characters c where c.id = p_character_id for update;
  if v_campaign_id is null
     or v_user is null
     or not private.user_has_campaign_role(v_campaign_id, v_user, array['owner', 'co_owner', 'dm']) then
    raise exception 'Character not found' using errcode = '42501';
  end if;

  if v_owner <> v_user and private.campaign_protected(v_campaign_id) then
    raise exception 'Characters of others stay for now' using errcode = '42501', detail = 'campaign_protected';
  end if;

  update public.characters set campaign_id = null where id = p_character_id;
end;
$$;

create function private.keep_protected_campaign()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.protected_until > now() and coalesce(current_setting('realm.campaign_ends', true), '') <> 'on' then
    raise exception 'The campaign was taken over a short while ago' using errcode = '42501', detail = 'campaign_protected';
  end if;
  return old;
end;
$$;
revoke all on function private.keep_protected_campaign() from public, anon, authenticated;
create trigger a_keep_protected_campaign
  before delete on public.campaigns
  for each row execute function private.keep_protected_campaign();

-- From when on somebody may take a campaign over; null when never. Members from
-- before the closing, no guests; other DMs come first for seven days, as long
-- as there is one who could.
create function private.takeover_from(p_campaign_id uuid, p_user_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when m.role = 'dm' then o.deleted_at
           when exists (
             select 1 from public.campaign_members d
              where d.campaign_id = c.id and d.role = 'dm' and d.user_id <> c.owner_id and d.joined_at < c.ownerless_since and private.may_own(d.user_id)
           ) then greatest(o.deleted_at, c.ownerless_since + interval '7 days')
           else o.deleted_at
         end
    from public.campaigns c
    join public.profiles o on o.id = c.owner_id and o.deleted_at is not null
    join public.campaign_members m on m.campaign_id = c.id and m.user_id = p_user_id
   where c.id = p_campaign_id
     and c.ownerless_since is not null
     and m.role in ('dm', 'player')
     and m.joined_at < c.ownerless_since
     and private.may_own(p_user_id)
$$;
revoke all on function private.takeover_from(uuid, uuid) from public, anon, authenticated;

-- What a member is told about a campaign without its owner
create function public.campaign_takeover(p_campaign_id uuid)
returns table (ends_at timestamptz, may_from timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select c.ownerless_since + interval '14 days', private.takeover_from(c.id, (select auth.uid()))
    from public.campaigns c
    join public.profiles o on o.id = c.owner_id and o.deleted_at is not null
   where c.id = p_campaign_id and c.ownerless_since is not null and private.is_campaign_member(c.id)
$$;
revoke all on function public.campaign_takeover(uuid) from public, anon;
grant execute on function public.campaign_takeover(uuid) to authenticated;

-- Whether anybody has a copy of the DM key, in any version: a member of any role, or a former
-- member, who keeps the last copy of a version (private.take_back_campaign_keys) and may come back
create function private.dm_key_left(p_campaign_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.campaign_keys k where k.campaign_id = p_campaign_id and k.key_kind = 'dm');
$$;
revoke all on function private.dm_key_left(uuid) from public, anon, authenticated;

create function public.take_over_campaign(p_campaign_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_owner uuid;
  v_from timestamptz;
  v_owned integer;
  v_until timestamptz := now() + interval '14 days';
begin
  -- Of two at once only one gets it
  select c.owner_id into v_owner from public.campaigns c where c.id = p_campaign_id and c.ownerless_since is not null for update;
  if v_caller is null or not private.is_campaign_member(p_campaign_id) then
    raise exception 'Only members take a campaign over' using errcode = '42501', detail = 'forbidden';
  end if;
  if v_owner is null then
    raise exception 'The campaign has an owner' using errcode = '40001', detail = 'campaign_owned';
  end if;
  v_from := private.takeover_from(p_campaign_id, v_caller);
  if v_from is null then
    raise exception 'The caller can''t take this campaign over' using errcode = '42501', detail = 'forbidden';
  end if;
  if v_from > now() then
    raise exception 'Other DMs come first' using errcode = '23514', detail = 'takeover_later';
  end if;
  select count(*) into v_owned from public.campaigns c where c.owner_id = v_caller;
  if v_owned >= (private.current_plan_limits()).max_owned_campaigns then
    raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'owned_campaigns';
  end if;

  update public.campaign_members m set role = 'dm' where m.campaign_id = p_campaign_id and m.user_id = v_caller and m.role <> 'dm';
  perform private.move_crown(p_campaign_id, v_caller, null, 'taken_over');
  update public.campaigns c set protected_until = v_until where c.id = p_campaign_id;
  perform private.reassign_npcs(p_campaign_id, v_owner);
  perform private.write_crown_log(p_campaign_id, 'crown.taken_over', v_caller, null);

  -- What only DMs could read and nobody has a key for, in any version: nobody can ever open it
  if not private.dm_key_left(p_campaign_id) then
    delete from public.campaign_content cc
     where cc.campaign_id = p_campaign_id and cc.visibility = 'gm'
       and not exists (select 1 from public.campaign_content_key_grants g where g.content_id = cc.id and g.recipient_kind <> 'campaign_gm');
  end if;
  return v_until;
end;
$$;
revoke all on function public.take_over_campaign(uuid) from public, anon;
grant execute on function public.take_over_campaign(uuid) to authenticated;

-- The browser of the new owner makes a new DM key right after the take-over, but only
-- when there is no copy of any version. Somebody who left or only lost the DM role may still
-- hold one: then the owner is warned first and decides (public.restart_campaign_key).
create function public.replace_lost_dm_key(
  p_campaign_id uuid,
  p_from_version integer,
  p_key_check bytea,
  p_wrapped_key bytea,
  p_dm_public_key_x25519 text,
  p_dm_public_key_mlkem text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  select c.owner_id into v_owner from public.campaigns c where c.id = p_campaign_id for update;
  if v_owner is null or v_owner is distinct from (select auth.uid()) then
    raise exception 'Only the owner replaces a lost key' using errcode = '42501', detail = 'forbidden';
  end if;
  if private.dm_key_left(p_campaign_id) then
    raise exception 'Somebody has a copy of the DM key' using errcode = '42501', detail = 'key_held_by_others';
  end if;
  return public.restart_campaign_key(p_campaign_id, 'dm', p_from_version, p_key_check, p_wrapped_key, p_dm_public_key_x25519, p_dm_public_key_mlkem);
end;
$$;
revoke all on function public.replace_lost_dm_key(uuid, integer, bytea, bytea, text, text) from public, anon;
grant execute on function public.replace_lost_dm_key(uuid, integer, bytea, bytea, text, text) to authenticated;

-- For the notice: nobody has a copy of the DM key any more, so nobody can come back with it. That only happens when an account is deleted.
create function public.campaign_dm_key_gone(p_campaign_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_campaign_dm(p_campaign_id)
     and exists (select 1 from public.campaigns c where c.id = p_campaign_id and c.dm_key_version > 0)
     and not private.dm_key_left(p_campaign_id);
$$;
revoke all on function public.campaign_dm_key_gone(uuid) from public, anon;
grant execute on function public.campaign_dm_key_gone(uuid) to authenticated;

-- ------------------------------------------------------------------------------
-- 6. Origins: what the server's check and a DM's confirmation write
-- ------------------------------------------------------------------------------

-- Rows whose signature nobody has checked yet
create function public.former_rows_to_check(p_limit integer)
returns setof private.former_rows
language sql
stable
security definer
set search_path = ''
as $$
  select r.* from private.former_rows r where r.author_closed is not null and r.state is null order by r.author_closed limit least(p_limit, 500)
$$;
revoke all on function public.former_rows_to_check(integer) from public, anon, authenticated;
grant execute on function public.former_rows_to_check(integer) to service_role;

-- Rows of a campaign a DM still has to confirm; both sides of a transfer stand together
-- With p_vouch what nobody confirmed in time instead: only a DM's own word is left.
-- Of p_ids an entry brings the other sides of its transfer along.
create function public.former_rows_to_confirm(p_campaign_id uuid, p_limit integer, p_vouch boolean default false, p_ids uuid[] default null)
returns setof private.former_rows
language sql
stable
security definer
set search_path = ''
as $$
  -- Both sides of a transfer come together, so the limit counts them as one
  select (o.r).* from (
    select r, dense_rank() over (order by coalesce(r.distribution_id::text, concat_ws('/', r.id, r.section, r.revision))) as place
      from private.former_rows r
     where r.campaign_id = p_campaign_id
       and (p_ids is null or r.id = any (p_ids)
            or r.distribution_id in (select e.distribution_id from public.campaign_inventory_entries e where e.id = any (p_ids) and e.campaign_id = p_campaign_id))
       -- Vouching is for what a page shows: older versions stay as they are
       and case when p_vouch then r.author_id is null and r.state = 'unconfirmed'
                     and (r.target <> 'content' or r.revision = (select c.revision from public.campaign_content c where c.id = r.id))
                else (r.author_closed is not null and r.state = 'unconfirmed') or (r.confirmer_closed is not null and r.state in ('confirmed', 'vouched')) end
  ) o where o.place <= least(p_limit, 500) order by o.place
$$;
revoke all on function public.former_rows_to_confirm(uuid, integer, boolean, uuid[]) from public, anon, authenticated;
grant execute on function public.former_rows_to_confirm(uuid, integer, boolean, uuid[]) to service_role;

-- How much is unchecked, for the alarm and the admin page
create function public.closing_overview()
returns table (user_id uuid, closing_since timestamptz, begun_at timestamptz, deleted_at timestamptz, unchecked bigint, unconfirmed bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.closing_since, p.closing_begun_at, p.deleted_at,
         (select count(*) from private.former_rows r where r.author_id = p.id and r.state is null),
         (select count(*) from private.former_rows r where (r.author_id = p.id and r.state = 'unconfirmed') or (r.confirmed_by = p.id and r.state in ('confirmed', 'vouched')))
    from public.profiles p where p.closing_since is not null order by p.closing_since
$$;
revoke all on function public.closing_overview() from public, anon, authenticated;
grant execute on function public.closing_overview() to service_role;

/*
 * Writes origins after the server has checked the signatures. Each row names
 * what was checked, so nothing changed in between is written:
 * { target, id, section?, revision?, contentHash, state, messageHash?, signature? } (base64)
 * p_confirmed_by: the DM for `confirmed` and `vouched`, null for the server's own check.
 * Both sides of a transfer by the same former member come together or not at all.
 */
create function public.save_former_origins(p_rows jsonb, p_confirmed_by uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_target text;
  v_id uuid;
  v_section text;
  v_revision integer;
  v_state text;
  v_hash bytea;
  v_campaign uuid;
  v_author uuid;
  v_distributions uuid[] := '{}';
  v_distribution uuid;
  v_origin public.former_member_origins;
  v_count integer := 0;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'At most 500 rows' using errcode = '22023', detail = 'rows';
  end if;
  for v_row in select r from jsonb_array_elements(p_rows) r order by r ->> 'target', r ->> 'id', r ->> 'section', (r ->> 'revision')::integer loop
    v_target := v_row ->> 'target';
    v_id := (v_row ->> 'id')::uuid;
    v_section := v_row ->> 'section';
    v_revision := (v_row ->> 'revision')::integer;
    v_state := v_row ->> 'state';
    v_distribution := null;
    v_campaign := null;
    v_hash := null;
    v_author := null;
    if (p_confirmed_by is null) <> (v_state in ('unconfirmed', 'damaged')) then
      raise exception 'Only DMs confirm' using errcode = '42501', detail = 'forbidden';
    end if;

    -- The row stays as it is until this commits
    if v_target = 'content' then
      select c.campaign_id, c.author_id, sha256(c.ciphertext) into v_campaign, v_author, v_hash
        from public.campaign_content c where c.id = v_id and c.revision = v_revision for share;
      if not found then
        select r.campaign_id, r.author_id, sha256(r.ciphertext) into v_campaign, v_author, v_hash
          from public.campaign_content_revisions r where r.content_id = v_id and r.revision = v_revision for share;
      end if;
    elsif v_target = 'entry' then
      select e.campaign_id, e.author_id, sha256(e.ciphertext), e.distribution_id into v_campaign, v_author, v_hash, v_distribution
        from public.campaign_inventory_entries e where e.id = v_id for share;
    elsif v_target = 'approval' then
      select a.campaign_id, a.approver_id, a.sheet_hash into v_campaign, v_author, v_hash
        from public.character_approvals a where a.id = v_id for share;
    elsif v_target = 'section' then
      select c.campaign_id, s.signed_by, sha256(s.ciphertext) into v_campaign, v_author, v_hash
        from public.character_sections s join public.characters c on c.id = s.character_id
       where s.character_id = v_id and s.section = v_section and s.revision = v_revision for share of s;
    else
      raise exception 'Unknown row' using errcode = '22023', detail = 'target';
    end if;
    -- Changed or deleted in the meantime: the next run sees what is there then
    continue when v_hash is null or v_hash is distinct from decode(v_row ->> 'contentHash', 'base64');

    select o.* into v_origin from public.former_member_origins o
     where case v_target
             when 'content' then o.content_id = v_id and o.revision = v_revision
             when 'entry' then o.entry_id = v_id
             when 'approval' then o.approval_id = v_id
             else o.character_id = v_id and o.section = v_section and o.revision = v_revision
           end
       for update;

    if p_confirmed_by is null then
      -- The server's check: rows of a closed account without an answer yet
      continue when v_origin.id is not null
        or not exists (select 1 from public.profiles p where p.id = v_author and p.deleted_at is not null);
    else
      if v_campaign is null or not private.user_has_campaign_role(v_campaign, p_confirmed_by, array['dm']) then
        raise exception 'Only DMs confirm' using errcode = '42501', detail = 'forbidden';
      end if;
      -- A confirmation keeps the kind it takes over; vouching is for rows whose author's key is gone
      if v_origin.state = 'unconfirmed' then
        if (v_state = 'confirmed') <> (v_author is not null) then
          raise exception 'Not this kind of statement' using errcode = '23514', detail = 'origin_kind';
        end if;
      elsif v_origin.state in ('confirmed', 'vouched') then
        continue when not exists (select 1 from public.profiles p where p.id = v_origin.confirmed_by and p.deleted_at is not null);
        if v_state <> v_origin.state then
          raise exception 'Not this kind of statement' using errcode = '23514', detail = 'origin_kind';
        end if;
      else
        raise exception 'Not open for confirming' using errcode = '23514', detail = 'origin_closed';
      end if;
      if v_distribution is not null then
        v_distributions := v_distributions || v_distribution;
      end if;
    end if;

    if v_origin.id is null then
      insert into public.former_member_origins (campaign_id, content_id, entry_id, approval_id, character_id, section, revision, state, message_hash)
      values (v_campaign,
              case when v_target = 'content' then v_id end, case when v_target = 'entry' then v_id end,
              case when v_target = 'approval' then v_id end, case when v_target = 'section' then v_id end,
              v_section, case when v_target in ('content', 'section') then v_revision end, v_state, decode(v_row ->> 'messageHash', 'base64'));
    else
      update public.former_member_origins o
         set state = v_state, message_hash = decode(v_row ->> 'messageHash', 'base64'), signature = decode(v_row ->> 'signature', 'base64'),
             confirmed_by = p_confirmed_by, confirmed_at = now()
       where o.id = v_origin.id;
    end if;
    v_count := v_count + 1;
  end loop;

  if exists (
    select 1 from public.campaign_inventory_entries e
      join public.former_member_origins o on o.entry_id = e.id
      join public.campaign_inventory_entries s on s.distribution_id = e.distribution_id and s.id <> e.id
      left join public.former_member_origins t on t.entry_id = s.id
      left join public.profiles d on d.id = t.confirmed_by
     where e.distribution_id = any (v_distributions) and o.confirmed_by = p_confirmed_by
       -- Not checked yet, not confirmed, or confirmed by somebody who left as well
       and (t.id is null or t.state = 'unconfirmed' or d.deleted_at is not null)
       and s.author_id is not distinct from e.author_id and s.former_author is not distinct from e.former_author
  ) then
    raise exception 'Both sides of a transfer are confirmed together' using errcode = '23514', detail = 'origin_pair';
  end if;
  return v_count;
end;
$$;
revoke all on function public.save_former_origins(jsonb, uuid) from public, anon, authenticated;
grant execute on function public.save_former_origins(jsonb, uuid) to service_role;

-- ------------------------------------------------------------------------------
-- 7. Characters handed over and not opened since. The giver may be forgotten
--    meanwhile: what still waits is told by rekey_required in a campaign, no
--    longer by handover_from.
-- ------------------------------------------------------------------------------
-- As in 20270103120000_leave_while_waiting.sql
create or replace function private.block_rekey_during_handover()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.rekey_required and old.campaign_id is not null and new.campaign_id is null
     and new.key_version is distinct from old.key_version then
    raise exception 'The new owner takes the character over first' using errcode = '23514', detail = 'rekey_required';
  end if;
  return new;
end;
$$;

-- As in 20261214180000_character_handover.sql
create or replace function public.set_character_reserve(p_character_id uuid, p_campaign_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_character public.characters;
begin
  select c.* into v_character from public.characters c where c.id = p_character_id for update;
  if v_user is null or not found or v_character.owner_id <> v_user or v_character.kind <> 'pc' then
    raise exception 'Character not found' using errcode = '42501';
  end if;
  if v_character.handover_from is not null or (v_character.rekey_required and v_character.campaign_id is not null) then
    raise exception 'The character must be re-encrypted first' using errcode = '23514', detail = 'rekey_required';
  end if;
  if p_campaign_id is not null then
    if not private.user_has_campaign_role(p_campaign_id, v_user, array['owner', 'co_owner', 'dm'])
       or (v_character.campaign_id is not null and v_character.campaign_id <> p_campaign_id) then
      raise exception 'Only DM roles of the character''s campaign park it in reserve' using errcode = '42501';
    end if;
  end if;
  update public.characters set reserve_campaign_id = p_campaign_id where id = p_character_id;
end;
$$;

-- As in 20261228090000_checkpoints_at_every_change.sql
create or replace function public.finish_character_handover(p_character_id uuid, p_sections jsonb, p_grants jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_character public.characters;
  v_next integer;
  v_section jsonb;
  v_grant jsonb;
  v_existing text[];
  v_supplied text[];
  v_owned text[];
begin
  select c.* into v_character from public.characters c where c.id = p_character_id for update;
  if v_user is null or not found or v_character.owner_id <> v_user then
    raise exception 'Character not found' using errcode = '42501';
  end if;
  if not v_character.rekey_required or v_character.campaign_id is null then
    raise exception 'Nothing to take over' using errcode = '23514', detail = 'not_assigned';
  end if;
  if jsonb_typeof(p_sections) <> 'array' or jsonb_typeof(p_grants) <> 'array' or jsonb_array_length(p_grants) > 16 then
    raise exception 'Malformed request' using errcode = '22023';
  end if;

  select coalesce(array_agg(s.section order by s.section), '{}') into v_existing
    from public.character_sections s where s.character_id = p_character_id;
  select coalesce(array_agg(e->>'section' order by e->>'section'), '{}') into v_supplied
    from jsonb_array_elements(p_sections) e;
  select coalesce(array_agg(e->>'section' order by e->>'section'), '{}') into v_owned
    from jsonb_array_elements(p_grants) e where e->>'recipientKind' = 'owner';
  if v_supplied <> v_existing or v_owned <> v_existing then
    raise exception 'Every section must be re-encrypted' using errcode = '23514', detail = 'sections_incomplete';
  end if;

  v_next := v_character.key_version + 1;
  update public.characters
     set key_version = v_next, rekey_required = false, handover_from = null
   where id = p_character_id;

  for v_section in select * from jsonb_array_elements(p_sections) loop
    update public.character_sections
       set key_version = v_next,
           revision = (v_section->>'revision')::integer,
           iv = decode(v_section->>'iv', 'base64'),
           ciphertext = decode(v_section->>'ciphertext', 'base64'),
           owner_signature = decode(v_section->>'signature', 'base64')
     where character_id = p_character_id
       and section = v_section->>'section';
  end loop;

  delete from public.character_key_grants g where g.character_id = p_character_id and g.key_version < v_next;

  for v_grant in select * from jsonb_array_elements(p_grants) loop
    if v_grant->>'recipientKind' = 'owner' then
      insert into public.character_key_grants
        (character_id, owner_id, section, key_version, recipient_kind, recipient_id, wrapped_key)
      values
        (p_character_id, v_user, v_grant->>'section', v_next, 'owner', v_user, decode(v_grant->>'wrappedKey', 'base64'));
    else
      insert into public.character_key_grants
        (character_id, owner_id, section, key_version, recipient_kind, recipient_id, campaign_key_version, wrapped_key)
      values
        (p_character_id, v_user, v_grant->>'section', v_next, v_grant->>'recipientKind', v_character.campaign_id,
         (v_grant->>'campaignKeyVersion')::integer, decode(v_grant->>'wrappedKey', 'base64'));
    end if;
  end loop;

  if not exists (
       select 1 from public.character_key_grants g
        where g.character_id = p_character_id and g.section = 'card' and g.recipient_kind = 'campaign' and g.key_version = v_next)
     or not exists (
       select 1 from public.character_key_grants g
        where g.character_id = p_character_id and g.section = 'sheet' and g.recipient_kind = 'campaign_gm' and g.key_version = v_next) then
    raise exception 'Card and sheet must be granted to the campaign' using errcode = '23514', detail = 'grants_missing';
  end if;

  -- The new owner starts with a state to go back to; the former checkpoints went with the former keys
  perform private.try_character_checkpoint(p_character_id, 'handover');

  return v_next;
end;
$$;

-- What a DM confirmed of such a character names a campaign that is gone then; that the server checked it stays
create function private.keep_section_origins()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.former_member_origins o
     set campaign_id = null, state = case o.state when 'damaged' then o.state else 'unconfirmed' end,
         signature = null, confirmed_by = null, confirmed_at = null
   where o.campaign_id = old.id and o.character_id is not null;
  return old;
end;
$$;
revoke all on function private.keep_section_origins() from public, anon, authenticated;
create trigger keep_section_origins
  before delete on public.campaigns
  for each row execute function private.keep_section_origins();

-- ------------------------------------------------------------------------------
-- 8. Day 30: every column forgets the account
-- ------------------------------------------------------------------------------
create function private.forget_account(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_column record;
  v_names boolean;
begin
  if (select auth.uid()) is not null then
    raise exception 'Only the server deletes accounts' using errcode = '42501';
  end if;
  perform 1 from public.profiles p
    where p.id = p_user_id and p.deleted_at is not null and p.closing_since < now() - interval '30 days' for update;
  if not found then
    raise exception 'Not due yet' using errcode = '55000', detail = 'not_due';
  end if;
  if exists (select 1 from public.campaigns c where c.owner_id = p_user_id) then
    raise exception 'A campaign still waits' using errcode = '55000', detail = 'campaign_left';
  end if;
  perform set_config('realm.erasing_account', p_user_id::text, true);
  perform set_config('app.inventory_check', 'on', true);

  -- 1. No extension: what nobody could check until now counts as damaged
  insert into public.former_member_origins (campaign_id, content_id, entry_id, approval_id, character_id, section, revision, state)
  select r.campaign_id, case when r.target = 'content' then r.id end, case when r.target = 'entry' then r.id end,
         case when r.target = 'approval' then r.id end, case when r.target = 'section' then r.id end,
         r.section, case when r.target in ('content', 'section') then r.revision end, 'damaged'
    from private.former_rows r where r.author_id = p_user_id and r.state is null;
  -- What they had confirmed for others and nobody confirmed again; the server had checked it
  update public.former_member_origins o set state = 'unconfirmed', signature = null, confirmed_by = null, confirmed_at = null where o.confirmed_by = p_user_id;

  -- 2. Signed rows lose the author and the signature together
  update public.campaign_content c set author_id = null, signature = '\x' where c.author_id = p_user_id;
  update public.campaign_content_revisions r set author_id = null, signature = '\x' where r.author_id = p_user_id;
  update public.character_approvals a set approver_id = null, signature = '\x' where a.approver_id = p_user_id;
  update public.character_sections s set signed_by = null, owner_signature = '\x' where s.signed_by = p_user_id;
  -- Materialized: drawn once per distribution, however the rows are joined
  with stand_ins as materialized (
    select coalesce(d.distribution_id, d.id) as belongs, gen_random_uuid() as stand_in
      from public.campaign_inventory_entries d where d.author_id = p_user_id group by 1
  )
  update public.campaign_inventory_entries e set author_id = null, signature = '\x', former_author = f.stand_in
    from stand_ins f
   where e.author_id = p_user_id and coalesce(e.distribution_id, e.id) = f.belongs;
  update public.campaign_inventory_entries e set decided_by = null, former_decider = true where e.decided_by = p_user_id;

  -- 3. Fights: one stand-in per fight for the events and the stored roles
  with fights as materialized (
    select f.encounter_id, gen_random_uuid() as stand_in from (
      select v.encounter_id from public.campaign_encounter_events v where v.author_id = p_user_id
      union select p.encounter_id from public.campaign_encounter_pauses p where p_user_id = any (p.dm_ids) or p.owners::text like '%' || p_user_id || '%'
    ) f
  ), events as (
    update public.campaign_encounter_events v set author_id = null, former_author = f.stand_in from fights f where v.encounter_id = f.encounter_id and v.author_id = p_user_id
  )
  update public.campaign_encounter_pauses p
     set dm_ids = array_replace(p.dm_ids, p_user_id, f.stand_in), owners = replace(p.owners::text, p_user_id::text, f.stand_in::text)::jsonb
    from fights f where p.encounter_id = f.encounter_id;

  -- 4. Goods wrapped for them: NPCs' for whoever has the NPC, a chest's row is of no use to anybody
  delete from public.campaign_inventory_parties p where p.recipient_id = p_user_id and p.party_id is not null;
  update public.campaign_inventory_parties p set recipient_id = private.character_reader(p.character_id), wrap_anew = true where p.recipient_id = p_user_id;
  update public.admin_audit_logs a set target_id = null where a.target_id = p_user_id::text;

  -- 5. What came in since the account was closed
  perform private.drop_rows_of_account(p_user_id);

  -- 6. Every other column with a foreign key to accounts. One that can't be
  --    empty has to be decided about first; the deletion would take the row along.
  for v_column in
    select c.conrelid::regclass as name, a.attname, a.attnotnull
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      join pg_namespace n on n.oid = (select r.relnamespace from pg_class r where r.oid = c.conrelid)
     where c.contype = 'f' and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
       and n.nspname in ('public', 'private') and c.conrelid <> 'public.profiles'::regclass
  loop
    if v_column.attnotnull then
      execute format('select exists (select 1 from %s where %I = $1)', v_column.name, v_column.attname) into v_names using p_user_id;
      if v_names then
        raise exception '%.% still names the account', v_column.name, v_column.attname using errcode = '55000', detail = 'account_named';
      end if;
    else
      execute format('update %s set %I = null where %I = $1', v_column.name, v_column.attname, v_column.attname) using p_user_id;
    end if;
  end loop;

  delete from auth.users u where u.id = p_user_id;
  perform set_config('app.inventory_check', 'off', true);
  perform set_config('realm.erasing_account', '', true);
end;
$$;
revoke all on function private.forget_account(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 9. The deadlines. One that fails holds up none of the others, is tried again
--    after all that wait and shows in closing_overview.
-- ------------------------------------------------------------------------------
create function private.close_due_accounts()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_begun timestamptz;
  v_done integer := 0;
begin
  -- Who signed in again and then closed the page keeps the account too
  for v_id in select p.id from public.profiles p where p.closing_since is not null and p.closing_begun_at is null and p.deleted_at is null loop
    perform private.keep_account(v_id);
  end loop;
  for v_id, v_begun in
    select p.id, p.closing_begun_at from public.profiles p
     where p.deleted_at is null and (p.closing_begun_at < now() - interval '70 minutes' or (p.closing_begun_at is null and p.closing_since < now() - interval '3 days'))
     order by p.closing_tried_at nulls first, p.closing_since limit 20
  loop
    begin
      if v_begun is null then
        perform public.begin_closing_account(v_id);
      else
        -- One the sign-in service was just making when the account was suspended: its token runs out first
        delete from auth.sessions s where s.user_id = v_id;
        if found then
          update public.profiles p set closing_begun_at = now() where p.id = v_id;
        else
          perform private.close_account(v_id);
          v_done := v_done + 1;
        end if;
      end if;
    exception when others then
      raise warning 'closing an account failed: %', sqlstate;
    end;
    -- Afterwards, because closing holds the campaigns before the profile
    update public.profiles p set closing_tried_at = clock_timestamp() where p.id = v_id;
  end loop;
  return v_done;
end;
$$;
revoke all on function private.close_due_accounts() from public, anon, authenticated;

create function private.end_ownerless_campaigns()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_done integer := 0;
begin
  perform set_config('realm.campaign_ends', 'on', true);
  for v_id in
    select c.id from public.campaigns c join public.profiles o on o.id = c.owner_id and o.deleted_at is not null
     where c.ownerless_since < now() - interval '14 days' order by c.ending_tried_at nulls first, c.ownerless_since limit 20
  loop
    update public.campaigns c set ending_tried_at = clock_timestamp() where c.id = v_id;
    begin
      -- Somebody may have taken it over a moment ago
      delete from public.campaigns c where c.id = v_id and c.ownerless_since < now() - interval '14 days';
      v_done := v_done + 1;
    exception when others then
      raise warning 'ending a campaign failed: %', sqlstate;
    end;
  end loop;
  perform set_config('realm.campaign_ends', '', true);
  return v_done;
end;
$$;
revoke all on function private.end_ownerless_campaigns() from public, anon, authenticated;

create function private.forget_due_accounts()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_done integer := 0;
begin
  for v_id in
    select p.id from public.profiles p
     where p.closing_since < now() - interval '30 days'
       -- Closed late, or again after a backup was put back: the hourly check of the signatures comes first,
       -- or everything they wrote would count as damaged; and a campaign of theirs has its 14 days
       and p.deleted_at < now() - interval '2 days'
       and not exists (select 1 from public.campaigns c where c.owner_id = p.id)
     order by p.closing_tried_at nulls first, p.closing_since limit 20
  loop
    update public.profiles p set closing_tried_at = clock_timestamp() where p.id = v_id;
    begin
      perform private.forget_account(v_id);
      v_done := v_done + 1;
    exception when others then
      raise warning 'forgetting an account failed: %', sqlstate;
    end;
  end loop;
  return v_done;
end;
$$;
revoke all on function private.forget_due_accounts() from public, anon, authenticated;

-- Without a limit of time, whatever the role has: running into one is no error the
-- functions can catch, and one slow account would undo the whole run every time
select cron.schedule('close-due-accounts', '*/5 * * * *', 'set statement_timeout = 0; select private.close_due_accounts()');
select cron.schedule('end-ownerless-campaigns', '11 * * * *', 'set statement_timeout = 0; select private.end_ownerless_campaigns()');
select cron.schedule('drop-unused-media', '21 * * * *', 'set statement_timeout = 0; select private.drop_unused_media()');
select cron.schedule('forget-due-accounts', '31 * * * *', 'set statement_timeout = 0; select private.forget_due_accounts()');

commit;
