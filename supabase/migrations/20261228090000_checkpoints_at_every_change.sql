-- ==============================================================================
-- Migration: 20261228090000_checkpoints_at_every_change.sql
--   More moments keep a checkpoint of a player character:
--     before_change  before the owner's browser stores a changed build
--                    (editor, campaign rules, accepted proposal)
--     approved       a DM role approved the sheet (trigger)
--     handover       the new owner has taken the character over
--
--   The database itself keeps the state a save finds when nobody asked for a
--   checkpoint (save_state_at_rest).
--
--   Pruning makes room before a checkpoint is stored, so a character with 20
--   of them never needs more storage for the next one. The newest state of each
--   lasting moment (completed, joined, handed over, approved) and the last three
--   before a change go last, the owner's own before them, all others first.
--
--   Approving and taking over never fail because the owner's storage is full;
--   public.character_state_kept tells the browser when nothing was kept.
--   The function's signature stays: the release before this one uses it and
--   leaves out checkpoints whose reason it doesn't know.
-- ==============================================================================

begin;

-- The reasons join the list in force ([DB-7])
do $$
declare
  v_reasons text[];
begin
  select array_agg(m[1]) into v_reasons
    from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m
   where c.conrelid = 'public.character_checkpoints'::regclass and c.conname = 'character_checkpoints_reason_check';
  if coalesce(cardinality(v_reasons), 0) < 5 then
    raise exception 'character_checkpoints_reason_check not found as expected';
  end if;
  alter table public.character_checkpoints drop constraint character_checkpoints_reason_check;
  execute 'alter table public.character_checkpoints add constraint character_checkpoints_reason_check check (reason in ('
    || (select string_agg(distinct quote_literal(r), ', ') from unnest(v_reasons || array['before_change', 'approved', 'handover']) as r) || '))';
end;
$$;

-- The owner hears when an approval found no room for a checkpoint
do $$
declare
  v_kinds text[];
begin
  select array_agg(m[1]) into v_kinds
    from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m
   where c.conrelid = 'public.notifications'::regclass and c.conname = 'notifications_kind_check';
  if coalesce(cardinality(v_kinds), 0) < 13 then
    raise exception 'notifications_kind_check not found as expected';
  end if;
  alter table public.notifications drop constraint notifications_kind_check;
  execute 'alter table public.notifications add constraint notifications_kind_check check (kind in ('
    || (select string_agg(distinct quote_literal(k), ', ') from unnest(v_kinds || array['checkpoint_missed']) as k) || '))';
end;
$$;

-- Leaves p_keep checkpoints. Kept longest: the newest completed, joined, handed over and
-- approved state, then the last three others, then the owner's own
create function private.prune_character_checkpoints(p_character_id uuid, p_keep integer)
returns void
language sql
security definer
set search_path = ''
as $$
  with sorted as (
    select k.id, k.created_at,
           case when k.reason in ('completed', 'campaign_join', 'handover', 'approved') then 'lasting' when k.reason = 'manual' then 'manual' else 'small' end as sort,
           row_number() over (partition by k.reason order by k.created_at desc, k.id desc) as of_reason
      from public.character_checkpoints k
     where k.character_id = p_character_id
  ), placed as (
    select id, created_at,
           case when sort = 'lasting' and of_reason = 1 then 0
                when sort = 'manual' then 2
                when row_number() over (partition by sort = 'manual' or (sort = 'lasting' and of_reason = 1) order by created_at desc, id desc) <= 3 then 1
                else 3
           end as place
      from sorted
  )
  delete from public.character_checkpoints k
   where k.character_id = p_character_id
     and k.id not in (select placed.id from placed order by placed.place, placed.created_at desc, placed.id desc limit p_keep);
$$;

revoke all on function private.prune_character_checkpoints(uuid, integer) from public, anon, authenticated;

-- Whether the newest checkpoint holds the sections as they are now
create function private.character_state_kept(p_character_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.character_checkpoints k where k.character_id = p_character_id)
     and not exists (
       select s.section, s.key_version, s.revision from public.character_sections s
        where s.character_id = p_character_id and s.section in ('card', 'sheet', 'story')
       except
       select k.section, k.key_version, k.revision from public.character_checkpoint_sections k
        where k.checkpoint_id = (
          select newest.id from public.character_checkpoints newest
           where newest.character_id = p_character_id
           order by newest.created_at desc, newest.id desc
           limit 1
        )
     );
$$;

revoke all on function private.character_state_kept(uuid) from public, anon, authenticated;

-- For the owner and the DM roles of its campaign, after an approval or a handover
create function public.character_state_kept(p_character_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null or not exists (
    select 1 from public.characters c
     where c.id = p_character_id
       and (c.owner_id = v_user or (c.campaign_id is not null and private.is_campaign_dm(c.campaign_id)))
  ) then
    raise exception 'Character not found' using errcode = '42501';
  end if;
  return private.character_state_kept(p_character_id);
end;
$$;

revoke all on function public.character_state_kept(uuid) from public, anon;
grant execute on function public.character_state_kept(uuid) to authenticated;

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

  -- Same revisions as the newest checkpoint: nothing to keep
  if private.character_state_kept(p_character_id) then
    select k.id into v_latest
      from public.character_checkpoints k
     where k.character_id = p_character_id
     order by k.created_at desc, k.id desc
     limit 1;
    -- The kept state is the approved one from now on; a lasting moment and what the owner made keep their name
    if p_reason = 'approved' then
      update public.character_checkpoints k
         set reason = 'approved', created_at = now()
       where k.id = v_latest and k.reason in ('level_up', 'before_restore', 'before_change', 'approved');
    end if;
    return null;
  end if;

  perform private.prune_character_checkpoints(p_character_id, 19);

  insert into public.character_checkpoints (character_id, owner_id, reason)
  values (p_character_id, v_character.owner_id, p_reason)
  returning id into v_id;

  insert into public.character_checkpoint_sections
    (checkpoint_id, owner_id, section, key_version, revision, iv, ciphertext, owner_signature)
  select v_id, v_character.owner_id, s.section, s.key_version, s.revision, s.iv, s.ciphertext, s.owner_signature
    from public.character_sections s
   where s.character_id = p_character_id
     and s.section in ('card', 'sheet', 'story');

  return v_id;
end;
$$;

-- For steps of somebody else, which the owner's full storage must not stop
create function private.try_character_checkpoint(p_character_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.create_character_checkpoint(p_character_id, p_reason);
exception
  when sqlstate 'PT413' then
    null;
end;
$$;

revoke all on function private.try_character_checkpoint(uuid, text) from public, anon, authenticated;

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
  if p_reason is null or p_reason not in ('level_up', 'before_restore', 'manual', 'before_change') then
    raise exception 'Malformed request' using errcode = '22023';
  end if;
  if not exists (select 1 from public.characters c where c.id = p_character_id and c.owner_id = v_user) then
    raise exception 'Character not found' using errcode = '42501';
  end if;
  return private.create_character_checkpoint(p_character_id, p_reason);
end;
$$;

-- Whatever overwrites a complete character (an older page, a companion, a view still to come)
-- keeps the state it finds, when no checkpoint has it. Only a state at rest counts: while a
-- page saves again and again, the first save keeps the good state and the others none. A full
-- storage never stops the save.
create function private.checkpoint_overwritten_section()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.characters c where c.id = old.character_id and c.kind = 'pc' and c.status = 'complete')
     and not exists (
       select 1 from public.character_sections s
        where s.character_id = old.character_id
          and s.section in ('card', 'sheet', 'story')
          and s.updated_at > now() - interval '10 minutes'
     ) then
    perform private.try_character_checkpoint(old.character_id, 'before_change');
  end if;
  return new;
end;
$$;

revoke all on function private.checkpoint_overwritten_section() from public, anon, authenticated;

-- After prepare_character_section, which refuses outdated saves (triggers run by name)
create trigger save_state_at_rest
  before update on public.character_sections
  for each row
  when (old.section in ('card', 'sheet', 'story') and old.key_version = new.key_version and old.revision <> new.revision)
  execute function private.checkpoint_overwritten_section();

create function private.checkpoint_approved_character()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.try_character_checkpoint(new.character_id, 'approved');
  if not private.character_state_kept(new.character_id) then
    perform private.notify(array[c.owner_id], 'checkpoint_missed', new.campaign_id, c.id, c.id::text)
      from public.characters c where c.id = new.character_id;
  end if;
  return null;
end;
$$;

revoke all on function private.checkpoint_approved_character() from public, anon, authenticated;

create trigger checkpoint_approved_character
  after insert on public.character_approvals
  for each row execute function private.checkpoint_approved_character();

-- As in 20261214180000, with a checkpoint at the end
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
  if v_character.handover_from is null or v_character.campaign_id is null then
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

commit;
