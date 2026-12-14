-- ==============================================================================
-- Migration: 20261213233000_character_checkpoints.sql
--   Replaces the per-save history of characters with checkpoints.
--
--   character_section_revisions kept the previous revision of every section
--   on each save of a complete character, pruned to max_revisions_per_item
--   per section. With autosave every two seconds it held only the last
--   seconds of an edit, and the sections were pruned apart. It is dropped.
--
--   A checkpoint copies the live card, sheet and story ciphertexts of a
--   player character as one unit, at fixed moments:
--     completed       the character was completed (trigger)
--     campaign_join   the character joined a campaign (trigger)
--     level_up        before a level up (level-up wizard)
--     before_restore  before a checkpoint is restored (versions page)
--     manual          on request of the owner
--   The copies keep their key version and revision, so the owner opens them
--   with the owner grants of that key version (kept since 20261213232000).
--   The server copies ciphertext only; it never sees content. A checkpoint
--   equal to the newest one is skipped. At most 20 per character; the oldest
--   goes first. Storage is charged to the owner through the quota trigger.
-- ==============================================================================

begin;

-- ------------------------------------------------------------------------------
-- 1. No more per-save history
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.prepare_character_section()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_character public.characters;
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

  return new;
end;
$function$;

-- Row by row first: the quota trigger gives the storage back (drop table fires no row triggers)
delete from public.character_section_revisions;
drop table public.character_section_revisions;

-- ------------------------------------------------------------------------------
-- 2. Checkpoints
-- ------------------------------------------------------------------------------

create table public.character_checkpoints (
  id               uuid primary key default private.uuid_v7(),
  character_id     uuid not null,
  owner_id         uuid not null,
  reason           text not null check (reason in ('completed', 'campaign_join', 'level_up', 'before_restore', 'manual')),
  created_at       timestamptz not null default now(),
  foreign key (character_id, owner_id) references public.characters (id, owner_id)
    on delete cascade on update cascade
);

create index idx_character_checkpoints_character_owner on public.character_checkpoints (character_id, owner_id);

create table public.character_checkpoint_sections (
  checkpoint_id    uuid not null references public.character_checkpoints (id) on delete cascade,
  owner_id         uuid not null references auth.users (id) on delete cascade,
  section          text not null check (section in ('card', 'sheet', 'story')),
  key_version      integer not null check (key_version > 0),
  revision         integer not null check (revision > 0),
  iv               bytea not null check (octet_length(iv) = 12),
  ciphertext       bytea not null check (octet_length(ciphertext) in (1024, 4096, 16384, 65536, 262144)),
  owner_signature  bytea not null check (octet_length(owner_signature) <= 4096),
  primary key (checkpoint_id, section)
);

create index idx_character_checkpoint_sections_owner on public.character_checkpoint_sections (owner_id);

alter table public.character_checkpoints enable row level security;
alter table public.character_checkpoint_sections enable row level security;

-- Written only by the functions below; the owner reads and deletes
create policy "character_checkpoints_select_owner"
  on public.character_checkpoints for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "character_checkpoints_delete_owner"
  on public.character_checkpoints for delete to authenticated
  using (owner_id = (select auth.uid()));
create policy "character_checkpoint_sections_select_owner"
  on public.character_checkpoint_sections for select to authenticated
  using (owner_id = (select auth.uid()));

create trigger enforce_storage_quota
  after insert or delete or update on public.character_checkpoint_sections
  for each row execute function private.enforce_storage_quota('user', 'owner_id', 'iv', 'ciphertext', 'owner_signature');

-- Copies the live sections of a player character; null when nothing changed
-- since the newest checkpoint or the character can't have one
create or replace function private.create_character_checkpoint(p_character_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_character public.characters;
  v_latest uuid;
  v_id uuid;
begin
  select c.* into v_character from public.characters c where c.id = p_character_id;
  if not found or v_character.kind <> 'pc' or v_character.status <> 'complete' or v_character.rekey_required then
    return null;
  end if;

  select k.id into v_latest
    from public.character_checkpoints k
   where k.character_id = p_character_id
   order by k.created_at desc, k.id desc
   limit 1;
  -- Same revisions as the newest checkpoint: nothing to keep
  if v_latest is not null and not exists (
    select s.section, s.key_version, s.revision from public.character_sections s
     where s.character_id = p_character_id and s.section in ('card', 'sheet', 'story')
    except
    select k.section, k.key_version, k.revision from public.character_checkpoint_sections k
     where k.checkpoint_id = v_latest
  ) then
    return null;
  end if;

  insert into public.character_checkpoints (character_id, owner_id, reason)
  values (p_character_id, v_character.owner_id, p_reason)
  returning id into v_id;

  insert into public.character_checkpoint_sections
    (checkpoint_id, owner_id, section, key_version, revision, iv, ciphertext, owner_signature)
  select v_id, v_character.owner_id, s.section, s.key_version, s.revision, s.iv, s.ciphertext, s.owner_signature
    from public.character_sections s
   where s.character_id = p_character_id
     and s.section in ('card', 'sheet', 'story');

  delete from public.character_checkpoints k
   where k.character_id = p_character_id
     and k.id not in (
       select keep.id from public.character_checkpoints keep
        where keep.character_id = p_character_id
        order by keep.created_at desc, keep.id desc
        limit 20
     );

  return v_id;
end;
$$;

revoke all on function private.create_character_checkpoint(uuid, text) from public, anon, authenticated;

-- The owner's moments: before a level up, before a restore, on request
create or replace function public.create_character_checkpoint(p_character_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_reason not in ('level_up', 'before_restore', 'manual') then
    raise exception 'Malformed request' using errcode = '22023';
  end if;
  if not exists (select 1 from public.characters c where c.id = p_character_id and c.owner_id = v_user) then
    raise exception 'Character not found' using errcode = '42501';
  end if;
  return private.create_character_checkpoint(p_character_id, p_reason);
end;
$$;

revoke all on function public.create_character_checkpoint(uuid, text) from public, anon;
grant execute on function public.create_character_checkpoint(uuid, text) to authenticated;

-- Completing and joining a campaign keep the state of that moment
create or replace function private.checkpoint_character_moments()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'complete' and old.status is distinct from 'complete' then
    perform private.create_character_checkpoint(new.id, 'completed');
  elsif new.campaign_id is not null and new.campaign_id is distinct from old.campaign_id then
    perform private.create_character_checkpoint(new.id, 'campaign_join');
  end if;
  return null;
end;
$$;

create trigger checkpoint_character_moments
  after update of status, campaign_id on public.characters
  for each row execute function private.checkpoint_character_moments();

commit;
