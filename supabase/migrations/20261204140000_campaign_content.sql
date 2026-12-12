-- ==============================================================================
-- Migration: 20261204140000_campaign_content.sql
--   Phase 10.1 of plan 006: end-to-end encrypted campaign content.
--
--   1. campaign_content: NPCs, creatures, homebrew (spell, item, class,
--      subclass, species, background, feat), notes and the campaign's ruleset
--      manifest. Only kind, visibility, counters, sizes and timestamps are
--      plaintext. campaign_id is immutable: content never leaves its campaign.
--   2. campaign_content_revisions: older versions, at most
--      plan_limits.max_revisions_per_item versions per content in total.
--   3. campaign_content_key_grants: every content row has its own content key,
--      wrapped for the campaign key ('party'), the DM key ('gm', and DM access
--      to 'selected') or single members ('selected'). Rotating a campaign or
--      DM key only re-wraps these grants; the content stays untouched.
--   4. save_campaign_content: create, update and re-key in one transaction
--      (security invoker, so RLS and triggers apply).
--   5. rotate_campaign_key re-wraps content grants as well.
--   6. A member who leaves loses their 'selected' grants; the affected content
--      is marked rekey_required.
--   7. campaign_secrets is dropped (plan section 7.4): it held no data and is
--      replaced by kind 'note' with visibility 'gm'.
--
--   The ruleset manifest (plan section 7.5) is a campaign_content row with
--   kind 'ruleset' (one per campaign, visibility 'party') instead of a table
--   of its own, so it gets revisions, grants, signatures and quotas for free.
--   Everything is charged to the campaign's storage quota.
-- ==============================================================================

begin;

-- ------------------------------------------------------------------------------
-- 1. Tables
-- ------------------------------------------------------------------------------

create table public.campaign_content (
  id               uuid primary key default private.uuid_v7(),
  campaign_id      uuid not null references public.campaigns(id) on delete cascade,
  -- Only the creator may copy content into another campaign (plan section 7.3)
  creator_id       uuid null references auth.users(id) on delete set null,
  -- Signer of the current revision (last editor)
  author_id        uuid null references auth.users(id) on delete set null,
  kind             text not null check (kind in (
                     'npc', 'creature', 'spell', 'item', 'class', 'subclass',
                     'species', 'background', 'feat', 'note', 'ruleset')),
  visibility       text not null check (visibility in ('party', 'gm', 'selected')),
  key_version      integer not null check (key_version > 0),
  revision         integer not null check (revision > 0),
  iv               bytea not null check (octet_length(iv) = 12),
  -- Padded to the tiers 1, 4, 16, 64, 256 KiB (src/lib/crypto/padding.ts)
  ciphertext       bytea not null check (octet_length(ciphertext) in (1024, 4096, 16384, 65536, 262144)),
  signature        bytea not null check (octet_length(signature) <= 4096),
  -- Set when a member with a 'selected' grant left; cleared by the next re-key
  rekey_required   boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, campaign_id),
  constraint campaign_content_ruleset_party check (kind <> 'ruleset' or visibility = 'party')
);

comment on table public.campaign_content is
  'End-to-end encrypted campaign content. Names, texts and mechanics live in the ciphertext only.';

create index idx_campaign_content_campaign_kind on public.campaign_content (campaign_id, kind);
create index idx_campaign_content_creator_id on public.campaign_content (creator_id) where creator_id is not null;
create index idx_campaign_content_author_id on public.campaign_content (author_id) where author_id is not null;
create unique index uq_campaign_content_ruleset on public.campaign_content (campaign_id) where kind = 'ruleset';

create table public.campaign_content_revisions (
  content_id       uuid not null,
  campaign_id      uuid not null,
  author_id        uuid null references auth.users(id) on delete set null,
  visibility       text not null check (visibility in ('party', 'gm', 'selected')),
  key_version      integer not null check (key_version > 0),
  revision         integer not null check (revision > 0),
  iv               bytea not null check (octet_length(iv) = 12),
  ciphertext       bytea not null check (octet_length(ciphertext) in (1024, 4096, 16384, 65536, 262144)),
  signature        bytea not null check (octet_length(signature) <= 4096),
  saved_at         timestamptz not null,
  primary key (content_id, revision),
  foreign key (content_id, campaign_id) references public.campaign_content (id, campaign_id) on delete cascade
);

create index idx_campaign_content_revisions_content_campaign on public.campaign_content_revisions (content_id, campaign_id);
create index idx_campaign_content_revisions_campaign_id on public.campaign_content_revisions (campaign_id);
create index idx_campaign_content_revisions_author_id on public.campaign_content_revisions (author_id) where author_id is not null;

create table public.campaign_content_key_grants (
  id                    uuid primary key default private.uuid_v7(),
  content_id            uuid not null,
  campaign_id           uuid not null,
  key_version           integer not null check (key_version > 0),
  recipient_kind        text not null check (recipient_kind in ('campaign', 'campaign_gm', 'user')),
  -- Campaign id for 'campaign' and 'campaign_gm', user id for 'user'
  recipient_id          uuid not null,
  -- Version of the campaign or DM key the grant is wrapped with; null for 'user'
  campaign_key_version  integer null check (campaign_key_version is null or campaign_key_version > 0),
  wrapped_key           bytea not null check (octet_length(wrapped_key) between 1 and 2048),
  created_at            timestamptz not null default now(),
  unique (content_id, key_version, recipient_kind, recipient_id),
  constraint campaign_content_key_grants_version_present check ((recipient_kind = 'user') = (campaign_key_version is null)),
  foreign key (content_id, campaign_id) references public.campaign_content (id, campaign_id) on delete cascade
);

create index idx_campaign_content_key_grants_content_campaign on public.campaign_content_key_grants (content_id, campaign_id);
create index idx_campaign_content_key_grants_rotation
  on public.campaign_content_key_grants (campaign_id, recipient_kind, campaign_key_version);
create index idx_campaign_content_key_grants_user
  on public.campaign_content_key_grants (recipient_id) where recipient_kind = 'user';

-- ------------------------------------------------------------------------------
-- 2. Content: platform columns, revision chain, history
-- ------------------------------------------------------------------------------

/*
 * User writes (security invoker, so current_user tells users from platform
 * functions, which run as the function owner):
 * - creator_id and author_id come from auth.uid().
 * - campaign_id, creator_id, kind and created_at never change.
 * - Insert starts at revision 1 and key version 1; every update raises the
 *   revision by exactly one. The key version stays or rises by one (re-key);
 *   a visibility change needs a re-key. Only a re-key clears rekey_required.
 * - At most one save per content and second.
 * - Only active campaigns with both keys accept content.
 */
create or replace function private.protect_campaign_content()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_campaign record;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  select c.is_suspended, c.is_archived, c.campaign_key_version, c.dm_key_version
    into v_campaign
    from public.campaigns c
   where c.id = new.campaign_id;
  if not found then
    raise exception 'Campaign not found' using errcode = '23503';
  end if;
  if v_campaign.is_suspended or v_campaign.is_archived then
    raise exception 'The campaign is not active' using errcode = '23514', detail = 'campaign_inactive';
  end if;
  if v_campaign.campaign_key_version = 0 or v_campaign.dm_key_version = 0 then
    raise exception 'The campaign has no keys yet' using errcode = '23514', detail = 'campaign_keys_missing';
  end if;

  if tg_op = 'INSERT' then
    if new.revision <> 1 or new.key_version <> 1 or new.rekey_required then
      raise exception 'New content starts at revision 1 and key version 1' using errcode = '23514';
    end if;
    new.creator_id := (select auth.uid());
    new.author_id := (select auth.uid());
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  if new.id is distinct from old.id
     or new.campaign_id is distinct from old.campaign_id
     or new.creator_id is distinct from old.creator_id
     or new.kind is distinct from old.kind
     or new.created_at is distinct from old.created_at then
    raise exception 'Content can''t move or change its kind' using errcode = '42501';
  end if;
  if new.revision <> old.revision + 1 then
    raise exception 'revision_conflict' using errcode = '40001', detail = 'revision_conflict';
  end if;
  if new.key_version not in (old.key_version, old.key_version + 1) then
    raise exception 'The key version rises by one at most' using errcode = '23514';
  end if;
  if new.visibility <> old.visibility and new.key_version = old.key_version then
    raise exception 'A visibility change needs a new content key' using errcode = '23514';
  end if;
  if old.updated_at > now() - interval '1 second' then
    raise exception 'rate_limited' using errcode = 'PT429';
  end if;

  new.author_id := (select auth.uid());
  new.rekey_required := case when new.key_version > old.key_version then false else old.rekey_required end;
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.protect_campaign_content() from public;

create trigger protect_campaign_content
  before insert or update on public.campaign_content
  for each row
  execute function private.protect_campaign_content();

/*
 * History after a save:
 * - same key version: the previous version moves to
 *   campaign_content_revisions, pruned to max_revisions_per_item versions
 *   including the current one;
 * - re-key: grants and revisions of older content keys are deleted (the old
 *   keys are gone with their grants, so the history can't be opened anyway).
 */
create or replace function private.archive_campaign_content()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_keep integer;
begin
  if new.key_version > old.key_version then
    delete from public.campaign_content_key_grants g
     where g.content_id = new.id
       and g.key_version < new.key_version;
    delete from public.campaign_content_revisions r
     where r.content_id = new.id
       and r.key_version < new.key_version;
  elsif new.revision > old.revision then
    insert into public.campaign_content_revisions
      (content_id, campaign_id, author_id, visibility, key_version, revision, iv, ciphertext, signature, saved_at)
    values
      (old.id, old.campaign_id, old.author_id, old.visibility, old.key_version, old.revision, old.iv, old.ciphertext,
       old.signature, old.updated_at);

    v_keep := greatest((private.current_plan_limits()).max_revisions_per_item - 1, 0);
    delete from public.campaign_content_revisions r
     where r.content_id = new.id
       and r.revision <= new.revision - 1 - v_keep;
  end if;
  return null;
end;
$$;

revoke all on function private.archive_campaign_content() from public;

create trigger archive_campaign_content
  after update on public.campaign_content
  for each row
  execute function private.archive_campaign_content();

create trigger enforce_storage_quota
  after insert or update or delete on public.campaign_content
  for each row
  execute function private.enforce_storage_quota('campaign', 'campaign_id', 'iv', 'ciphertext', 'signature');

create trigger enforce_storage_quota
  after insert or update or delete on public.campaign_content_revisions
  for each row
  execute function private.enforce_storage_quota('campaign', 'campaign_id', 'iv', 'ciphertext', 'signature');

-- ------------------------------------------------------------------------------
-- 3. Grants: recipients, versions, count limit
-- ------------------------------------------------------------------------------

/*
 * - campaign_id always comes from the content.
 * - key_version is the content's current key version or the next one (grants
 *   are written before the re-key that switches to them).
 * - 'campaign' and 'campaign_gm' grants go to the content's campaign and name
 *   the current campaign or DM key version; 'user' grants go to members.
 * - At most 200 grants per content.
 */
create or replace function private.prepare_campaign_content_key_grant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_content public.campaign_content;
  v_campaign public.campaigns;
  v_count integer;
begin
  select c.* into v_content
  from public.campaign_content c
  where c.id = new.content_id
  for update;

  if not found then
    raise exception 'Content not found' using errcode = '23503';
  end if;

  new.campaign_id := v_content.campaign_id;

  if new.key_version not in (v_content.key_version, v_content.key_version + 1) then
    raise exception 'Grants need the current or the next content key version' using errcode = '23514';
  end if;

  if new.recipient_kind in ('campaign', 'campaign_gm') then
    if new.recipient_id is distinct from v_content.campaign_id then
      raise exception 'Campaign grants need the content''s campaign' using errcode = '42501';
    end if;
    select c.* into v_campaign from public.campaigns c where c.id = v_content.campaign_id;
    if new.campaign_key_version is distinct from
       (case new.recipient_kind when 'campaign' then v_campaign.campaign_key_version else v_campaign.dm_key_version end) then
      raise exception 'Campaign grants need the current campaign key version'
        using errcode = '40001', detail = 'key_version_conflict';
    end if;
  elsif not private.user_has_campaign_role(v_content.campaign_id, new.recipient_id, array['owner', 'co_owner', 'dm', 'player']) then
    raise exception 'User grants go to members of the campaign' using errcode = '42501';
  end if;

  select count(*) into v_count
  from public.campaign_content_key_grants g
  where g.content_id = new.content_id;

  if v_count >= 200 then
    raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'content_grants';
  end if;

  return new;
end;
$$;

revoke all on function private.prepare_campaign_content_key_grant() from public;

create trigger prepare_campaign_content_key_grant
  before insert on public.campaign_content_key_grants
  for each row
  execute function private.prepare_campaign_content_key_grant();

create trigger enforce_storage_quota
  after insert or update or delete on public.campaign_content_key_grants
  for each row
  execute function private.enforce_storage_quota('campaign', 'campaign_id', 'wrapped_key');

-- ------------------------------------------------------------------------------
-- 4. Row level security
-- ------------------------------------------------------------------------------

/*
 * May the current user read this content? 'party' content every member; 'gm'
 * content DM roles; 'selected' content DM roles and members with a grant of
 * the current content key version.
 */
create or replace function private.can_read_campaign_content(
  p_content_id uuid,
  p_campaign_id uuid,
  p_visibility text,
  p_key_version integer
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_campaign_member(p_campaign_id)
    and (
      p_visibility = 'party'
      or private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm'])
      or (
        p_visibility = 'selected'
        and exists (
          select 1
          from public.campaign_content_key_grants g
          where g.content_id = p_content_id
            and g.key_version = p_key_version
            and g.recipient_kind = 'user'
            and g.recipient_id = (select auth.uid())
        )
      )
    );
$$;

revoke all on function private.can_read_campaign_content(uuid, uuid, text, integer) from public;
grant execute on function private.can_read_campaign_content(uuid, uuid, text, integer) to authenticated;

alter table public.campaign_content enable row level security;
alter table public.campaign_content_revisions enable row level security;
alter table public.campaign_content_key_grants enable row level security;

-- campaign_content
create policy "campaign_content_select_readers"
  on public.campaign_content for select to authenticated
  using (private.can_read_campaign_content(id, campaign_id, visibility, key_version));

create policy "campaign_content_insert_dm"
  on public.campaign_content for insert to authenticated
  with check (
    creator_id = (select auth.uid())
    and private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm'])
  );

create policy "campaign_content_update_dm"
  on public.campaign_content for update to authenticated
  using (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']))
  with check (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));

create policy "campaign_content_delete_dm"
  on public.campaign_content for delete to authenticated
  using (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));

-- campaign_content_revisions (written by the content trigger only)
create policy "campaign_content_revisions_select_dm"
  on public.campaign_content_revisions for select to authenticated
  using (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));

create policy "campaign_content_revisions_delete_dm"
  on public.campaign_content_revisions for delete to authenticated
  using (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));

-- campaign_content_key_grants (immutable except for rotations; replaced by re-keys)
create policy "campaign_content_key_grants_select_recipient"
  on public.campaign_content_key_grants for select to authenticated
  using (
    private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm'])
    or (recipient_kind = 'campaign' and private.is_campaign_member(campaign_id))
    or (recipient_kind = 'user' and recipient_id = (select auth.uid()) and private.is_campaign_member(campaign_id))
  );

create policy "campaign_content_key_grants_insert_dm"
  on public.campaign_content_key_grants for insert to authenticated
  with check (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));

create policy "campaign_content_key_grants_delete_dm"
  on public.campaign_content_key_grants for delete to authenticated
  using (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));

grant select, insert, update, delete on public.campaign_content to authenticated;
grant select, delete on public.campaign_content_revisions to authenticated;
grant select, insert, delete on public.campaign_content_key_grants to authenticated;

revoke all on public.campaign_content, public.campaign_content_revisions, public.campaign_content_key_grants from anon;

-- ------------------------------------------------------------------------------
-- 5. Saving content in one transaction
--    p_grants: [{ "recipientKind", "recipientId", "campaignKeyVersion"?, "wrappedKey" (base64) }]
--    - create (p_revision = 1): the client chose the id (it is part of the
--      AAD); grants of key version 1 are required.
--    - update (same key version): no grants; the previous revision must be
--      p_revision - 1.
--    - re-key (key version + 1): the complete grant set of the new version.
--    'party' content needs a 'campaign' grant, 'gm' and 'selected' content a
--    'campaign_gm' grant, so DM roles can always open it.
-- ------------------------------------------------------------------------------
create or replace function public.save_campaign_content(
  p_campaign_id uuid,
  p_content_id uuid,
  p_kind text,
  p_visibility text,
  p_key_version integer,
  p_revision integer,
  p_iv bytea,
  p_ciphertext bytea,
  p_signature bytea,
  p_grants jsonb default '[]'::jsonb
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_current public.campaign_content;
  v_item jsonb;
  v_required text := case p_visibility when 'party' then 'campaign' else 'campaign_gm' end;
begin
  if (select auth.uid()) is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if jsonb_typeof(p_grants) is distinct from 'array' or jsonb_array_length(p_grants) > 200 then
    raise exception 'Malformed grants' using errcode = '22023';
  end if;

  if p_revision = 1 then
    insert into public.campaign_content
      (id, campaign_id, creator_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
    values
      (p_content_id, p_campaign_id, (select auth.uid()), p_kind, p_visibility, p_key_version, 1, p_iv, p_ciphertext, p_signature);
  else
    select c.* into v_current
      from public.campaign_content c
     where c.id = p_content_id
       and c.campaign_id = p_campaign_id
       for update;
    if not found then
      raise exception 'Content not found' using errcode = '42501';
    end if;
    if v_current.revision <> p_revision - 1 then
      raise exception 'revision_conflict' using errcode = '40001', detail = 'revision_conflict';
    end if;
    if v_current.kind <> p_kind then
      raise exception 'Content can''t change its kind' using errcode = '23514';
    end if;
    if p_key_version = v_current.key_version and jsonb_array_length(p_grants) > 0 then
      raise exception 'Grants come with a new content key only' using errcode = '22023';
    end if;
    -- Leftovers of an interrupted re-key
    delete from public.campaign_content_key_grants g
     where g.content_id = p_content_id
       and g.key_version = v_current.key_version + 1;
  end if;

  if p_revision = 1 or p_key_version <> coalesce(v_current.key_version, 0) then
    for v_item in select * from jsonb_array_elements(p_grants) loop
      insert into public.campaign_content_key_grants
        (content_id, campaign_id, key_version, recipient_kind, recipient_id, campaign_key_version, wrapped_key)
      values
        (p_content_id, p_campaign_id, p_key_version, v_item->>'recipientKind', (v_item->>'recipientId')::uuid,
         (v_item->>'campaignKeyVersion')::integer, decode(v_item->>'wrappedKey', 'base64'));
    end loop;
    if not exists (
      select 1 from public.campaign_content_key_grants g
       where g.content_id = p_content_id
         and g.key_version = p_key_version
         and g.recipient_kind = v_required
    ) then
      raise exception 'The content key must be granted to the campaign' using errcode = '23514', detail = 'grants_missing';
    end if;
  end if;

  if p_revision > 1 then
    update public.campaign_content
       set visibility = p_visibility,
           key_version = p_key_version,
           revision = p_revision,
           iv = p_iv,
           ciphertext = p_ciphertext,
           signature = p_signature
     where id = p_content_id;
  end if;

  return p_revision;
end;
$$;

revoke all on function public.save_campaign_content(uuid, uuid, text, text, integer, integer, bytea, bytea, bytea, jsonb) from public, anon;
grant execute on function public.save_campaign_content(uuid, uuid, text, text, integer, integer, bytea, bytea, bytea, jsonb) to authenticated;

-- ------------------------------------------------------------------------------
-- 6. Rotation re-wraps content grants too
--    p_rewrapped_content: [{ "grantId", "wrappedKey" }] must name exactly the
--    content grants of this kind at the current campaign or DM key version.
-- ------------------------------------------------------------------------------
drop function if exists public.rotate_campaign_key(uuid, text, integer, bytea, bytea, text, text, jsonb);

create or replace function public.rotate_campaign_key(
  p_campaign_id uuid,
  p_key_kind text,
  p_from_version integer,
  p_key_check bytea,
  p_wrapped_key bytea,
  p_dm_public_key_x25519 text default null,
  p_dm_public_key_mlkem text default null,
  p_rewrapped jsonb default '[]'::jsonb,
  p_rewrapped_content jsonb default '[]'::jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_current integer;
  v_next integer;
  v_grant_kind text := case p_key_kind when 'dm' then 'campaign_gm' else 'campaign' end;
  v_expected uuid[];
  v_supplied uuid[];
  v_item jsonb;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_key_kind not in ('campaign', 'dm') then
    raise exception 'Unknown key kind' using errcode = '22023';
  end if;
  if octet_length(p_key_check) is distinct from 32 or octet_length(p_wrapped_key) is distinct from 1181 then
    raise exception 'Malformed key' using errcode = '22023';
  end if;
  if (p_key_kind = 'dm') <> (p_dm_public_key_x25519 is not null and p_dm_public_key_mlkem is not null)
     or (p_key_kind = 'campaign' and (p_dm_public_key_x25519 is not null or p_dm_public_key_mlkem is not null)) then
    raise exception 'The DM key needs its public key, the campaign key none' using errcode = '22023';
  end if;
  if jsonb_typeof(p_rewrapped) is distinct from 'array' or jsonb_typeof(p_rewrapped_content) is distinct from 'array' then
    raise exception 'Malformed grants' using errcode = '22023';
  end if;
  if not private.user_has_campaign_role(p_campaign_id, v_user, array['owner', 'co_owner', 'dm']) then
    raise exception 'Only DM roles can create campaign keys' using errcode = '42501';
  end if;

  select case p_key_kind when 'dm' then c.dm_key_version else c.campaign_key_version end
    into v_current
    from public.campaigns c
   where c.id = p_campaign_id
     for update;

  if v_current is distinct from p_from_version then
    raise exception 'The campaign key was changed in the meantime'
      using errcode = '40001', detail = 'key_version_conflict';
  end if;

  v_next := v_current + 1;

  -- Character grants of this kind at the current version
  select coalesce(array_agg(g.id order by g.id), '{}') into v_expected
    from public.character_key_grants g
   where g.recipient_id = p_campaign_id
     and g.recipient_kind = v_grant_kind
     and g.campaign_key_version = v_current;
  select coalesce(array_agg((e->>'grantId')::uuid order by (e->>'grantId')::uuid), '{}') into v_supplied
    from jsonb_array_elements(p_rewrapped) e;
  if v_expected <> v_supplied then
    raise exception 'The characters of the campaign changed in the meantime'
      using errcode = '40001', detail = 'grants_changed';
  end if;

  -- Content grants of this kind at the current version
  select coalesce(array_agg(g.id order by g.id), '{}') into v_expected
    from public.campaign_content_key_grants g
   where g.campaign_id = p_campaign_id
     and g.recipient_kind = v_grant_kind
     and g.campaign_key_version = v_current;
  select coalesce(array_agg((e->>'grantId')::uuid order by (e->>'grantId')::uuid), '{}') into v_supplied
    from jsonb_array_elements(p_rewrapped_content) e;
  if v_expected <> v_supplied then
    raise exception 'The content of the campaign changed in the meantime'
      using errcode = '40001', detail = 'grants_changed';
  end if;

  if p_key_kind = 'dm' then
    update public.campaigns
       set dm_key_version = v_next,
           dm_key_check = p_key_check,
           dm_public_key_x25519 = p_dm_public_key_x25519,
           dm_public_key_mlkem = p_dm_public_key_mlkem,
           dm_key_rotation_required = false
     where id = p_campaign_id;
  else
    update public.campaigns
       set campaign_key_version = v_next,
           campaign_key_check = p_key_check,
           campaign_key_rotation_required = false
     where id = p_campaign_id;
  end if;

  for v_item in select * from jsonb_array_elements(p_rewrapped) loop
    update public.character_key_grants
       set wrapped_key = decode(v_item->>'wrappedKey', 'base64'),
           campaign_key_version = v_next
     where id = (v_item->>'grantId')::uuid;
  end loop;

  for v_item in select * from jsonb_array_elements(p_rewrapped_content) loop
    update public.campaign_content_key_grants
       set wrapped_key = decode(v_item->>'wrappedKey', 'base64'),
           campaign_key_version = v_next
     where id = (v_item->>'grantId')::uuid;
  end loop;

  insert into public.campaign_keys (campaign_id, user_id, key_kind, key_version, wrapped_key, distributed_by)
  values (p_campaign_id, v_user, p_key_kind, v_next, p_wrapped_key, v_user);

  return v_next;
end;
$$;

revoke all on function public.rotate_campaign_key(uuid, text, integer, bytea, bytea, text, text, jsonb, jsonb) from public, anon;
grant execute on function public.rotate_campaign_key(uuid, text, integer, bytea, bytea, text, text, jsonb, jsonb) to authenticated;

-- ------------------------------------------------------------------------------
-- 7. Leaving members lose their 'selected' grants
-- ------------------------------------------------------------------------------
create or replace function private.revoke_member_content_grants()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- They knew these content keys: a DM client re-keys the content.
  update public.campaign_content c
     set rekey_required = true
   where c.campaign_id = old.campaign_id
     and exists (
       select 1 from public.campaign_content_key_grants g
        where g.content_id = c.id
          and g.key_version = c.key_version
          and g.recipient_kind = 'user'
          and g.recipient_id = old.user_id
     );

  delete from public.campaign_content_key_grants g
   where g.campaign_id = old.campaign_id
     and g.recipient_kind = 'user'
     and g.recipient_id = old.user_id;
  return null;
end;
$$;

revoke all on function private.revoke_member_content_grants() from public;

create trigger revoke_member_content_grants
  after delete on public.campaign_members
  for each row
  execute function private.revoke_member_content_grants();

-- ------------------------------------------------------------------------------
-- 8. campaign_secrets is replaced by kind 'note'
-- ------------------------------------------------------------------------------
drop table public.campaign_secrets;

commit;
