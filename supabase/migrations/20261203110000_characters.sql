-- ==============================================================================
-- Migration: 20261203110000_characters.sql
--   Phase 7 of plan 006: end-to-end encrypted player characters.
--
--   1. Quota trigger measures columns with octet_length, so bytea columns
--      are charged with their real size (text columns are unchanged).
--   2. characters: plaintext metadata only (owner, campaign, status, counters).
--   3. character_sections: one ciphertext per section (card, sheet, story),
--      signed by the owner. Every update must raise the revision by exactly
--      one; the previous version moves to character_section_revisions while
--      the character is complete (drafts keep no history).
--   4. character_section_revisions: older versions, at most
--      plan_limits.max_revisions_per_item versions per section in total.
--      The owner may delete them ("delete older versions").
--   5. character_key_grants: section keys wrapped for the owner, the
--      campaign key or the DM key of the campaign.
--   6. character_approvals: DM approvals (written from phase 8 on).
--
--   Everything a user stores is charged to the character owner
--   (plan section 8.2), including revisions and grants. Child tables carry
--   owner_id through a composite foreign key with on update cascade, so the
--   quota follows the owner even when a character changes hands later.
-- ==============================================================================

begin;

-- ------------------------------------------------------------------------------
-- 1. Byte-accurate quota measurement
-- ------------------------------------------------------------------------------

-- Sum of octet_length of the listed columns of a row (text and bytea)
create or replace function private.row_column_bytes(p_row anyelement, p_columns text[])
returns bigint
language plpgsql
stable
set search_path = ''
as $$
declare
  v_sql text;
  v_bytes bigint;
begin
  if coalesce(cardinality(p_columns), 0) = 0 then
    return 0;
  end if;
  select 'select ' || string_agg(format('coalesce(octet_length(($1).%I), 0)::bigint', c), ' + ')
    into v_sql
  from unnest(p_columns) as c;
  execute v_sql into v_bytes using p_row;
  return v_bytes;
end;
$$;

revoke all on function private.row_column_bytes(anyelement, text[]) from public;

-- Same contract as before (see 20261203080000); only the measurement changed.
create or replace function private.enforce_storage_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_subject_type text := tg_argv[0];
  v_subject_column text := tg_argv[1];
  v_columns text[] := tg_argv[2:];
  v_new_subject uuid;
  v_old_subject uuid;
  v_new_bytes bigint := 0;
  v_old_bytes bigint := 0;
begin
  if tg_op in ('INSERT', 'UPDATE') then
    v_new_subject := (to_jsonb(new) ->> v_subject_column)::uuid;
    v_new_bytes := private.row_column_bytes(new, v_columns) + private.row_overhead_bytes();
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    v_old_subject := (to_jsonb(old) ->> v_subject_column)::uuid;
    v_old_bytes := private.row_column_bytes(old, v_columns) + private.row_overhead_bytes();
  end if;

  if tg_op = 'INSERT' then
    perform private.charge_storage(v_subject_type, v_new_subject, v_new_bytes, 0, 1);
  elsif tg_op = 'DELETE' then
    perform private.charge_storage(v_subject_type, v_old_subject, -v_old_bytes, 0, -1);
  elsif v_new_subject is not distinct from v_old_subject then
    perform private.charge_storage(v_subject_type, v_new_subject, v_new_bytes - v_old_bytes, 0, 0);
  else
    -- Refund first, so moving a row never fails because of the old owner.
    perform private.charge_storage(v_subject_type, v_old_subject, -v_old_bytes, 0, -1);
    perform private.charge_storage(v_subject_type, v_new_subject, v_new_bytes, 0, 1);
  end if;

  return null;
end;
$$;

revoke all on function private.enforce_storage_quota() from public;

-- ------------------------------------------------------------------------------
-- 2. Tables
-- ------------------------------------------------------------------------------

create table public.characters (
  id               uuid primary key default private.uuid_v7(),
  public_id        text not null unique default private.random_code(10),
  owner_id         uuid not null references auth.users(id) on delete cascade,
  campaign_id      uuid null references public.campaigns(id) on delete set null,
  ruleset          text not null default 'srd-5.2.1' check (ruleset in ('srd-5.2.1')),
  status           text not null default 'draft' check (status in ('draft', 'complete')),
  -- Counts section saves; raised by the section trigger only
  revision         integer not null default 1 check (revision > 0),
  key_version      integer not null default 1 check (key_version > 0),
  -- Set when a DM detached the character (phase 8)
  rekey_required   boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, owner_id)
);

comment on table public.characters is
  'Player characters. Name, class, level and everything else live encrypted in character_sections.';

create index idx_characters_owner_id on public.characters (owner_id);
create index idx_characters_campaign_id on public.characters (campaign_id) where campaign_id is not null;

create table public.character_sections (
  character_id     uuid not null,
  owner_id         uuid not null,
  section          text not null check (section in ('card', 'sheet', 'story')),
  key_version      integer not null check (key_version > 0),
  revision         integer not null check (revision > 0),
  iv               bytea not null check (octet_length(iv) = 12),
  -- Padded to the tiers 1, 4, 16, 64, 256 KiB (src/lib/crypto/padding.ts)
  ciphertext       bytea not null check (octet_length(ciphertext) in (1024, 4096, 16384, 65536, 262144)),
  owner_signature  bytea not null check (octet_length(owner_signature) <= 4096),
  updated_at       timestamptz not null default now(),
  primary key (character_id, section),
  foreign key (character_id, owner_id) references public.characters (id, owner_id)
    on delete cascade on update cascade
);

-- Covers the composite foreign key (on update cascade of owner_id)
create index idx_character_sections_character_owner on public.character_sections (character_id, owner_id);

create table public.character_section_revisions (
  character_id     uuid not null,
  owner_id         uuid not null,
  section          text not null check (section in ('card', 'sheet', 'story')),
  key_version      integer not null check (key_version > 0),
  revision         integer not null check (revision > 0),
  iv               bytea not null check (octet_length(iv) = 12),
  ciphertext       bytea not null check (octet_length(ciphertext) in (1024, 4096, 16384, 65536, 262144)),
  owner_signature  bytea not null check (octet_length(owner_signature) <= 4096),
  saved_at         timestamptz not null,
  primary key (character_id, section, revision),
  foreign key (character_id, owner_id) references public.characters (id, owner_id)
    on delete cascade on update cascade
);

-- Covers the composite foreign key (on update cascade of owner_id)
create index idx_character_section_revisions_character_owner on public.character_section_revisions (character_id, owner_id);

create table public.character_key_grants (
  id               uuid primary key default private.uuid_v7(),
  character_id     uuid not null,
  owner_id         uuid not null,
  section          text not null check (section in ('card', 'sheet', 'story')),
  key_version      integer not null check (key_version > 0),
  recipient_kind   text not null check (recipient_kind in ('owner', 'campaign', 'campaign_gm')),
  -- User id for 'owner', campaign id otherwise
  recipient_id     uuid not null,
  wrapped_key      bytea not null check (octet_length(wrapped_key) between 1 and 2048),
  created_at       timestamptz not null default now(),
  unique (character_id, section, key_version, recipient_kind, recipient_id),
  foreign key (character_id, owner_id) references public.characters (id, owner_id)
    on delete cascade on update cascade
);

-- Covers the composite foreign key (on update cascade of owner_id)
create index idx_character_key_grants_character_owner on public.character_key_grants (character_id, owner_id);
create index idx_character_key_grants_recipient on public.character_key_grants (recipient_kind, recipient_id);

create table public.character_approvals (
  id               uuid primary key default private.uuid_v7(),
  character_id     uuid not null references public.characters(id) on delete cascade,
  campaign_id      uuid not null references public.campaigns(id) on delete cascade,
  approver_id      uuid not null references auth.users(id) on delete cascade,
  revision         integer not null check (revision > 0),
  sheet_hash       bytea not null check (octet_length(sheet_hash) = 32),
  signature        bytea not null check (octet_length(signature) <= 4096),
  approved_at      timestamptz not null default now()
);

create index idx_character_approvals_character_id on public.character_approvals (character_id);
create index idx_character_approvals_campaign_id on public.character_approvals (campaign_id);
create index idx_character_approvals_approver_id on public.character_approvals (approver_id);

-- ------------------------------------------------------------------------------
-- 3. Characters: platform columns, owned limit, quota
-- ------------------------------------------------------------------------------

/*
 * Users create drafts and switch the status; everything else changes only
 * through triggers and security-definer functions (assign, detach and
 * rekeying in phase 8), which run as the function owner.
 */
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
    if new.campaign_id is not null or new.revision <> 1 or new.key_version <> 1 or new.rekey_required then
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
     or new.created_at is distinct from old.created_at then
    raise exception 'Platform columns of characters can''t be changed by users'
      using errcode = '42501';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create trigger protect_character_columns
  before insert or update on public.characters
  for each row
  execute function private.protect_character_columns();

create trigger enforce_owned_limit
  before insert or update of owner_id on public.characters
  for each row
  execute function private.enforce_owned_limit('owner_id', 'max_owned_characters', 'owned_characters');

-- The row itself only costs the fixed overhead and counts towards max rows.
create trigger enforce_storage_quota
  after insert or update or delete on public.characters
  for each row
  execute function private.enforce_storage_quota('user', 'owner_id');

-- ------------------------------------------------------------------------------
-- 4. Sections: owner, key version, revision chain, history
-- ------------------------------------------------------------------------------

/*
 * - owner_id always comes from the character (clients may omit it).
 * - key_version must be the character's current key version.
 * - Insert starts at revision 1; every update raises it by exactly one
 *   (plan section 6.4, rollback protection).
 * - At most one save per section and second (autosave runs every 2 s).
 * - Complete characters keep older versions in character_section_revisions,
 *   pruned to max_revisions_per_item versions per section including the
 *   current one.
 */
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

  if v_character.status = 'complete' then
    insert into public.character_section_revisions
      (character_id, owner_id, section, key_version, revision, iv, ciphertext, owner_signature, saved_at)
    values
      (old.character_id, old.owner_id, old.section, old.key_version, old.revision, old.iv, old.ciphertext,
       old.owner_signature, old.updated_at);

    v_keep := greatest((private.current_plan_limits()).max_revisions_per_item - 1, 0);
    delete from public.character_section_revisions r
    where r.character_id = old.character_id
      and r.section = old.section
      and r.revision <= new.revision - 1 - v_keep;
  end if;

  return new;
end;
$$;

revoke all on function private.prepare_character_section() from public;

create trigger prepare_character_section
  before insert or update on public.character_sections
  for each row
  execute function private.prepare_character_section();

-- Every section save counts as a revision of the character.
create or replace function private.touch_character()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.characters c
  set revision = c.revision + 1,
      updated_at = now()
  where c.id = new.character_id;
  return null;
end;
$$;

revoke all on function private.touch_character() from public;

create trigger touch_character
  after insert or update on public.character_sections
  for each row
  execute function private.touch_character();

create trigger enforce_storage_quota
  after insert or update or delete on public.character_sections
  for each row
  execute function private.enforce_storage_quota('user', 'owner_id', 'iv', 'ciphertext', 'owner_signature');

create trigger enforce_storage_quota
  after insert or update or delete on public.character_section_revisions
  for each row
  execute function private.enforce_storage_quota('user', 'owner_id', 'iv', 'ciphertext', 'owner_signature');

-- ------------------------------------------------------------------------------
-- 5. Grants: owner, recipients, count limit
-- ------------------------------------------------------------------------------

/*
 * - owner_id always comes from the character.
 * - 'owner' grants go to the character owner only; campaign grants only to
 *   the character's current campaign (assigned in phase 8).
 * - At most 200 grants per character (plan section 6.6).
 */
create or replace function private.prepare_character_key_grant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_character public.characters;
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
  if new.recipient_kind in ('campaign', 'campaign_gm') and new.recipient_id is distinct from v_character.campaign_id then
    raise exception 'Campaign grants need the character''s campaign' using errcode = '42501';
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

revoke all on function private.prepare_character_key_grant() from public;

create trigger prepare_character_key_grant
  before insert on public.character_key_grants
  for each row
  execute function private.prepare_character_key_grant();

create trigger enforce_storage_quota
  after insert or update or delete on public.character_key_grants
  for each row
  execute function private.enforce_storage_quota('user', 'owner_id', 'wrapped_key');

-- ------------------------------------------------------------------------------
-- 6. Row level security
-- ------------------------------------------------------------------------------

/*
 * May the current user read this section? The owner always; campaign
 * members when the owner granted the section to the campaign key; DM roles
 * when it was granted to the DM key. Grants of an old key version don't
 * count, so a rekey revokes access at once.
 */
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
              and g.recipient_id = c.campaign_id
              and (
                (g.recipient_kind = 'campaign' and private.is_campaign_member(c.campaign_id))
                or (g.recipient_kind = 'campaign_gm' and private.has_campaign_role(c.campaign_id, array['owner', 'co_owner', 'dm']))
              )
          )
        )
      )
  );
$$;

revoke all on function private.can_read_character_section(uuid, text) from public;
grant execute on function private.can_read_character_section(uuid, text) to authenticated;

alter table public.characters enable row level security;
alter table public.character_sections enable row level security;
alter table public.character_section_revisions enable row level security;
alter table public.character_key_grants enable row level security;
alter table public.character_approvals enable row level security;

-- characters
create policy "characters_select_owner_or_campaign_member"
  on public.characters for select to authenticated
  using (
    owner_id = (select auth.uid())
    or (campaign_id is not null and private.is_campaign_member(campaign_id))
  );

create policy "characters_insert_owner"
  on public.characters for insert to authenticated
  with check (owner_id = (select auth.uid()));

create policy "characters_update_owner"
  on public.characters for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "characters_delete_owner"
  on public.characters for delete to authenticated
  using (owner_id = (select auth.uid()));

-- character_sections (never deleted by users; they go with the character)
create policy "character_sections_select_granted"
  on public.character_sections for select to authenticated
  using (private.can_read_character_section(character_id, section));

create policy "character_sections_insert_owner"
  on public.character_sections for insert to authenticated
  with check (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = (select auth.uid()))
  );

create policy "character_sections_update_owner"
  on public.character_sections for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- character_section_revisions (written by the section trigger only)
create policy "character_section_revisions_select_owner"
  on public.character_section_revisions for select to authenticated
  using (owner_id = (select auth.uid()));

create policy "character_section_revisions_delete_owner"
  on public.character_section_revisions for delete to authenticated
  using (owner_id = (select auth.uid()));

-- character_key_grants (immutable; replaced by delete and insert)
create policy "character_key_grants_select_owner_or_recipient"
  on public.character_key_grants for select to authenticated
  using (
    owner_id = (select auth.uid())
    or (recipient_kind = 'campaign' and private.is_campaign_member(recipient_id))
    or (recipient_kind = 'campaign_gm' and private.has_campaign_role(recipient_id, array['owner', 'co_owner', 'dm']))
  );

create policy "character_key_grants_insert_owner"
  on public.character_key_grants for insert to authenticated
  with check (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = (select auth.uid()))
  );

create policy "character_key_grants_delete_owner"
  on public.character_key_grants for delete to authenticated
  using (owner_id = (select auth.uid()));

-- character_approvals (written by the approval function in phase 8)
create policy "character_approvals_select_owner_or_dm"
  on public.character_approvals for select to authenticated
  using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = (select auth.uid()))
    or private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm'])
  );

grant select, insert, update, delete on public.characters to authenticated;
grant select, insert, update on public.character_sections to authenticated;
grant select, delete on public.character_section_revisions to authenticated;
grant select, insert, delete on public.character_key_grants to authenticated;
grant select on public.character_approvals to authenticated;

revoke all on public.characters, public.character_sections, public.character_section_revisions,
  public.character_key_grants, public.character_approvals from anon;

commit;
