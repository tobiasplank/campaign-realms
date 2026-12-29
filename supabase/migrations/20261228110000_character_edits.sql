-- DM roles edit a player's character (plan 20261228_plan_edit_for_player_and_approvals.md, section 1).
--
-- Only the owner's browser can encrypt and sign a character. What a DM role
-- changes waits here, encrypted for the owner and the DM keypair and signed by
-- its author, until the owner's browser takes it over when they open the sheet
-- or the campaign. One row per character; it stands beside the proposals, so
-- neither ever waits for the other. The server sees sizes, times and the
-- author, and the author's signed approval of the sheet that comes out.

create table public.character_edits (
  id                 uuid primary key default private.uuid_v7(),
  campaign_id        uuid not null references public.campaigns(id) on delete cascade,
  character_id       uuid not null unique references public.characters(id) on delete cascade,
  author_id          uuid not null references auth.users(id) on delete cascade,
  revision           integer not null default 1 check (revision > 0),
  dm_key_version     integer not null check (dm_key_version > 0),
  dm_wrapped_key     bytea not null check (octet_length(dm_wrapped_key) between 32 and 2048),
  owner_wrapped_key  bytea not null check (octet_length(owner_wrapped_key) between 32 and 2048),
  iv                 bytea not null check (octet_length(iv) = 12),
  ciphertext         bytea not null check (octet_length(ciphertext) in (1024, 4096, 16384, 65536, 262144)),
  signature          bytea not null check (octet_length(signature) = 3374),
  -- The author's approval of the sheet that comes out, when the edit changes it
  sheet_revision     integer check (sheet_revision > 1),
  sheet_hash         bytea check (octet_length(sheet_hash) = 32),
  sheet_signature    bytea check (octet_length(sheet_signature) = 3374),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint character_edits_approval check (
    (sheet_revision is null) = (sheet_hash is null) and (sheet_revision is null) = (sheet_signature is null)
  )
);

create index idx_character_edits_campaign on public.character_edits (campaign_id);
create index idx_character_edits_author on public.character_edits (author_id);

alter table public.character_edits enable row level security;
revoke all on public.character_edits from anon, authenticated;
grant select, insert, update, delete on public.character_edits to authenticated;

create policy character_edits_select on public.character_edits
  for select to authenticated
  using (
    private.is_campaign_dm(campaign_id)
    or (
      exists (select 1 from public.characters ch where ch.id = character_id and ch.owner_id = (select auth.uid()))
      -- What a former DM role left behind no longer reaches the owner
      and private.user_has_campaign_role(campaign_id, author_id, array['owner', 'co_owner', 'dm'])
    )
  );
create policy character_edits_insert_dm on public.character_edits
  for insert to authenticated with check (private.is_campaign_dm(campaign_id));
create policy character_edits_update_dm on public.character_edits
  for update to authenticated using (private.is_campaign_dm(campaign_id)) with check (private.is_campaign_dm(campaign_id));
create policy character_edits_delete_dm on public.character_edits
  for delete to authenticated using (private.is_campaign_dm(campaign_id));

create function private.prepare_character_edit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  -- The policies say the same, but only after this trigger has answered
  if v_uid is not null and not private.is_campaign_dm(new.campaign_id) then
    raise exception 'Only DM roles edit characters of players' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id or new.campaign_id is distinct from old.campaign_id or new.character_id is distinct from old.character_id then
      raise exception 'An edit keeps its character and campaign' using errcode = '42501';
    end if;
    new.revision := old.revision + 1;
    new.created_at := old.created_at;
  else
    new.revision := 1;
    new.created_at := now();
  end if;
  new.updated_at := now();
  new.author_id := coalesce(v_uid, new.author_id);
  if not exists (
    select 1 from public.characters ch
     where ch.id = new.character_id and ch.campaign_id = new.campaign_id
       and ch.kind = 'pc' and ch.status = 'complete' and not ch.rekey_required
       and ch.owner_id <> new.author_id
  ) then
    raise exception 'Only finished characters of other members are edited this way' using errcode = '23514', detail = 'not_editable';
  end if;
  return new;
end;
$$;
revoke all on function private.prepare_character_edit() from public, anon, authenticated;

create trigger prepare_character_edit
  before insert or update on public.character_edits
  for each row execute function private.prepare_character_edit();

create trigger enforce_storage_quota
  after insert or update or delete on public.character_edits
  for each row execute function private.enforce_storage_quota(
    'campaign', 'campaign_id',
    'dm_wrapped_key', 'owner_wrapped_key', 'iv', 'ciphertext', 'signature', 'sheet_hash', 'sheet_signature'
  );

create trigger broadcast_change
  after insert or update or delete on public.character_edits
  for each row execute function private.broadcast_change();

-- Another campaign, another owner or an NPC: the edit was meant for the character as it was
create function private.drop_character_edits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.character_edits e where e.character_id = new.id;
  return null;
end;
$$;
revoke all on function private.drop_character_edits() from public, anon, authenticated;

create trigger drop_character_edits
  after update of campaign_id, owner_id, kind on public.characters
  for each row
  when (old.campaign_id is distinct from new.campaign_id or old.owner_id is distinct from new.owner_id or old.kind is distinct from new.kind)
  execute function private.drop_character_edits();

-- New log events and the owner's notification, added to the lists as they stand
do $$
declare
  v_events text[];
begin
  select array_agg(m[1]) into v_events
    from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+\.[a-z_]+)''', 'g') m
   where c.conrelid = 'public.campaign_logs'::regclass and c.conname = 'campaign_logs_event_check';
  if coalesce(cardinality(v_events), 0) < 80 then
    raise exception 'campaign_logs_event_check not found as expected';
  end if;
  alter table public.campaign_logs drop constraint campaign_logs_event_check;
  execute 'alter table public.campaign_logs add constraint campaign_logs_event_check check (event in ('
    || (select string_agg(distinct quote_literal(e), ', ') from unnest(v_events || array['character.edited', 'character.edit_taken', 'character.edit_declined']) as e) || '))';
end;
$$;

do $$
declare
  v_kinds text[];
begin
  select array_agg(m[1]) into v_kinds
    from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m
   where c.conrelid = 'public.notifications'::regclass and c.conname = 'notifications_kind_check';
  if coalesce(cardinality(v_kinds), 0) < 14 then
    raise exception 'notifications_kind_check not found as expected';
  end if;
  alter table public.notifications drop constraint notifications_kind_check;
  execute 'alter table public.notifications add constraint notifications_kind_check check (kind in ('
    || (select string_agg(distinct quote_literal(k), ', ') from unnest(v_kinds || array['character_edited']) as k) || '))';
end;
$$;

create function private.tell_character_edit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.write_campaign_log(new.campaign_id, 'character', 'character.edited', new.character_id);
  perform private.notify(array[c.owner_id], 'character_edited', new.campaign_id, c.id, c.id::text)
    from public.characters c where c.id = new.character_id;
  return null;
end;
$$;
revoke all on function private.tell_character_edit() from public, anon, authenticated;

create trigger tell_character_edit
  after insert or update on public.character_edits
  for each row execute function private.tell_character_edit();

-- While an edit is taken over its one entry stands for the saved sections and the approval.
-- The setting lasts for the transaction and only settle_character_edit makes it.
create function private.takes_over_edit()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('realm.takes_over_edit', true), '') = 'on'
$$;
revoke all on function private.takes_over_edit() from public, anon, authenticated;

-- As in 20261211160000, without entries for an edit that is taken over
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

-- As in 20261208090000, likewise
create or replace function private.log_character_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.takes_over_edit() then
    perform private.write_campaign_log(new.campaign_id, 'approval', 'approval.granted', new.character_id);
  end if;
  return null;
end;
$$;

-- The owner ends an edit, all or nothing. `p_sections` null: they keep their character as it is.
-- Otherwise a checkpoint, the new sections (none when they hold the values already) and, with a
-- snapshot, the author's approval. `p_unkept`: the owner agreed to go on although no checkpoint fits.
-- The id with the revision names the edit: revisions start again with the next one.
create function public.settle_character_edit(
  p_character_id uuid,
  p_edit_id uuid,
  p_revision integer,
  p_sections jsonb,
  p_snapshot_iv bytea default null,
  p_snapshot bytea default null,
  p_unkept boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_character public.characters;
  v_edit public.character_edits;
  v_section jsonb;
begin
  select c.* into v_character from public.characters c where c.id = p_character_id for update;
  if v_user is null or not found or v_character.owner_id <> v_user or v_character.campaign_id is null then
    raise exception 'Character not found' using errcode = '42501';
  end if;
  select e.* into v_edit from public.character_edits e
   where e.character_id = p_character_id and e.campaign_id = v_character.campaign_id
     and private.user_has_campaign_role(e.campaign_id, e.author_id, array['owner', 'co_owner', 'dm'])
     for update;
  if not found or v_edit.id is distinct from p_edit_id or v_edit.revision is distinct from p_revision then
    raise exception 'The edit changed in the meantime' using errcode = '40001', detail = 'edit_changed';
  end if;

  delete from public.character_edits e where e.id = v_edit.id;
  if p_sections is null or jsonb_typeof(p_sections) = 'null' then
    perform private.write_campaign_log(v_edit.campaign_id, 'character', 'character.edit_declined', p_character_id);
    return;
  end if;

  if v_character.rekey_required then
    raise exception 'The character must be re-encrypted first' using errcode = '23514', detail = 'rekey_required';
  end if;
  if jsonb_typeof(p_sections) <> 'array' or jsonb_array_length(p_sections) > 3
     or exists (select 1 from jsonb_array_elements(p_sections) e where e->>'section' is null or e->>'section' not in ('card', 'sheet', 'story')) then
    raise exception 'Malformed request' using errcode = '22023';
  end if;

  perform set_config('realm.takes_over_edit', 'on', true);
  if jsonb_array_length(p_sections) > 0 then
    if p_unkept then
      perform private.try_character_checkpoint(p_character_id, 'before_change');
    else
      perform private.create_character_checkpoint(p_character_id, 'before_change');
    end if;
  end if;
  for v_section in select * from jsonb_array_elements(p_sections) loop
    -- The section trigger refuses any revision but the next one
    update public.character_sections s
       set revision = (v_section->>'revision')::integer,
           iv = decode(v_section->>'iv', 'base64'),
           ciphertext = decode(v_section->>'ciphertext', 'base64'),
           owner_signature = decode(v_section->>'signature', 'base64')
     where s.character_id = p_character_id and s.section = v_section->>'section';
    if not found then
      raise exception 'Section not found' using errcode = '23514';
    end if;
  end loop;

  if p_snapshot is not null and v_edit.sheet_revision is not null and exists (
    select 1 from public.character_sections s
     where s.character_id = p_character_id and s.section = 'sheet' and s.revision = v_edit.sheet_revision
  ) then
    insert into public.character_approvals
      (character_id, campaign_id, approver_id, revision, key_version, sheet_hash, signature, snapshot_iv, snapshot)
    values
      (p_character_id, v_edit.campaign_id, v_edit.author_id, v_edit.sheet_revision, v_character.key_version,
       v_edit.sheet_hash, v_edit.sheet_signature, p_snapshot_iv, p_snapshot);
    delete from public.character_approvals a
     where a.character_id = p_character_id
       and a.id not in (
         select k.id from public.character_approvals k
          where k.character_id = p_character_id
          order by k.approved_at desc, k.id desc
          limit 10
       );
  end if;
  perform set_config('realm.takes_over_edit', '', true);

  perform private.write_campaign_log(v_edit.campaign_id, 'character', 'character.edit_taken', p_character_id);
end;
$$;
revoke all on function public.settle_character_edit(uuid, uuid, integer, jsonb, bytea, bytea, boolean) from public, anon;
grant execute on function public.settle_character_edit(uuid, uuid, integer, jsonb, bytea, bytea, boolean) to authenticated;
