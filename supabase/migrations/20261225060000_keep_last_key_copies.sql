-- ==============================================================================
-- The last copy of a campaign key stays
--
-- Until now a DM could appoint a new DM, pass the crown on and leave before the
-- new one had a copy of the DM key: the triggers on campaign_members deleted the
-- last copy, and with it everything sealed for the DM roles.
--   1. A DM can't leave or step down as long as they alone hold a current key.
--   2. Whoever else is removed or demoted: their copy is deleted only while
--      another member holds the same version of the key. The last copy of a
--      version goes with the campaign or the account, never by itself.
--   3. Nobody replaces a key they don't hold while another member holds it.
--   4. A copy that does not open is marked, not deleted; a new one is delivered
--      beside it.
--   5. When nobody holds the key any more, a DM can start over with a new one,
--      knowing that what the old one sealed stays closed.
-- The release before runs on: it never writes broken_at, gets the refusal of 1 as
-- its general error, and the policy "Users can delete their own campaign keys"
-- stays one release longer ([DB-11]).
-- ==============================================================================

begin;

-- 1. Marked copies ---------------------------------------------------------------
alter table public.campaign_keys add column broken_at timestamptz null;
comment on column public.campaign_keys.broken_at is 'Its holder could not open this copy; another one may be delivered beside it';

create unique index campaign_keys_usable_copy_key
  on public.campaign_keys (campaign_id, user_id, key_kind, key_version) where broken_at is null;
alter table public.campaign_keys drop constraint campaign_keys_campaign_user_kind_version_key;

-- Copies are marked by set_aside_campaign_key only, never by who hands them on
create policy "Copies are handed on unmarked" on public.campaign_keys
  as restrictive for insert to authenticated
  with check (broken_at is null);

-- 2. Who holds a key ---------------------------------------------------------------
-- Whether a member other than p_except, whose role may hold it, has a usable copy of this version
create function private.campaign_key_version_held(p_campaign_id uuid, p_key_kind text, p_key_version integer, p_except uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.campaign_keys k
      join public.campaign_members m on m.campaign_id = k.campaign_id and m.user_id = k.user_id
     where k.campaign_id = p_campaign_id
       and k.key_kind = p_key_kind
       and k.key_version = p_key_version
       and k.broken_at is null
       and k.user_id is distinct from p_except
       and (p_key_kind = 'campaign' or m.role = 'dm')
  );
$$;
revoke all on function private.campaign_key_version_held(uuid, text, integer, uuid) from public, anon, authenticated;

-- The same for the current version
create function private.campaign_key_held(p_campaign_id uuid, p_key_kind text, p_except uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.campaigns c
     where c.id = p_campaign_id
       and private.campaign_key_version_held(c.id, p_key_kind, case p_key_kind when 'dm' then c.dm_key_version else c.campaign_key_version end, p_except)
  );
$$;
revoke all on function private.campaign_key_held(uuid, text, uuid) from public, anon, authenticated;

-- The current keys only this user has a usable copy of
create function private.sole_campaign_keys(p_campaign_id uuid, p_user_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(k.key_kind order by k.key_kind), '{}')
    from public.campaigns c
    join public.campaign_keys k
      on k.campaign_id = c.id and k.user_id = p_user_id and k.broken_at is null
     and k.key_version = case k.key_kind when 'dm' then c.dm_key_version else c.campaign_key_version end
   where c.id = p_campaign_id
     and not private.campaign_key_held(p_campaign_id, k.key_kind, p_user_id);
$$;
revoke all on function private.sole_campaign_keys(uuid, uuid) from public, anon, authenticated;

-- For the page: which keys does another member hold? Without one nobody hands them on.
create function public.campaign_keys_held_by_others(p_campaign_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.is_campaign_member(p_campaign_id) then
    array(select kind from unnest(array['campaign', 'dm']) kind
           where private.campaign_key_held(p_campaign_id, kind, (select auth.uid())))
  end;
$$;
revoke all on function public.campaign_keys_held_by_others(uuid) from public, anon;
grant execute on function public.campaign_keys_held_by_others(uuid) to authenticated;

-- For the question before a DM removes or demotes someone
create function public.campaign_keys_only_with(p_campaign_id uuid, p_user_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.is_campaign_dm(p_campaign_id) then private.sole_campaign_keys(p_campaign_id, p_user_id) end;
$$;
revoke all on function public.campaign_keys_only_with(uuid, uuid) from public, anon;
grant execute on function public.campaign_keys_only_with(uuid, uuid) to authenticated;

-- 3. A DM doesn't take the last copy along ------------------------------------------
create function private.keep_last_key_holder()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sole text[];
begin
  if tg_op = 'DELETE' or (old.role = 'dm' and new.role <> 'dm') then
    -- Two holders going at once must see each other. Not found: the campaign itself is being deleted.
    perform 1 from public.campaigns c where c.id = old.campaign_id for update;
    -- Only the DM's own step. Removing others and deleting accounts always works (4.).
    if found and old.role = 'dm' and old.user_id = (select auth.uid()) then
      v_sole := private.sole_campaign_keys(old.campaign_id, old.user_id);
      if 'dm' = any (v_sole) or (tg_op = 'DELETE' and 'campaign' = any (v_sole)) then
        raise exception 'Nobody else holds the key of this campaign yet' using errcode = '23514', detail = 'last_key_holder';
      end if;
    end if;
  end if;
  return coalesce(new, old);
end;
$$;
revoke all on function private.keep_last_key_holder() from public, anon, authenticated;

create trigger keep_last_key_holder
  before update of role or delete on public.campaign_members
  for each row execute function private.keep_last_key_holder();

-- 4. Taking copies back leaves the last one -------------------------------------------
-- The copy of a former member stays unread (they knew the key anyway) and opens the
-- campaign again if they come back. That holds for every version: after a new start
-- (7.) an earlier one may be all that is left of the old key, and it doesn't matter
-- how often its holder comes and goes. p_kinds: which keys they may no longer hold.
create function private.take_back_campaign_keys(p_campaign_id uuid, p_user_id uuid, p_kinds text[])
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.campaign_keys k
   where k.campaign_id = p_campaign_id
     and k.user_id = p_user_id
     and k.key_kind = any (p_kinds)
     and private.campaign_key_version_held(p_campaign_id, k.key_kind, k.key_version, p_user_id);
$$;
revoke all on function private.take_back_campaign_keys(uuid, uuid, text[]) from public, anon, authenticated;

-- Former members and former DMs don't read the copy that stayed
alter policy "Users can read their own campaign keys" on public.campaign_keys
  using (
    (select auth.uid()) = user_id
    and private.is_campaign_member(campaign_id)
    and (key_kind = 'campaign' or private.is_campaign_dm(campaign_id))
  );

create or replace function private.revoke_dm_keys_on_role_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.user_has_campaign_role(old.campaign_id, old.user_id, array['dm']) then
    perform private.take_back_campaign_keys(old.campaign_id, old.user_id, array['dm']);
  end if;
  return null;
end;
$$;

create or replace function private.revoke_dm_keys_on_owner_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.user_has_campaign_role(new.id, old.owner_id, array['dm']) then
    perform private.take_back_campaign_keys(new.id, old.owner_id, array['dm']);
  end if;
  return null;
end;
$$;

create or replace function private.require_key_rotation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_was_dm boolean := old.role = 'dm';
begin
  if tg_op = 'DELETE' then
    perform private.take_back_campaign_keys(old.campaign_id, old.user_id, array['campaign', 'dm']);

    update public.campaigns c
       set campaign_key_rotation_required = c.campaign_key_rotation_required or c.campaign_key_version > 0,
           dm_key_rotation_required = c.dm_key_rotation_required or (v_was_dm and c.dm_key_version > 0)
     where c.id = old.campaign_id;
  elsif v_was_dm and new.role <> 'dm' then
    update public.campaigns c
       set dm_key_rotation_required = c.dm_key_rotation_required or c.dm_key_version > 0
     where c.id = old.campaign_id;
  end if;
  return null;
end;
$$;

-- Once a member holds the same version again, the copy that stayed behind is no longer the last
create function private.clear_left_campaign_keys()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.broken_at is null and private.campaign_key_version_held(new.campaign_id, new.key_kind, new.key_version, null) then
    delete from public.campaign_keys k
     where k.campaign_id = new.campaign_id
       and k.key_kind = new.key_kind
       and k.key_version = new.key_version
       and not exists (
         select 1 from public.campaign_members m
          where m.campaign_id = k.campaign_id and m.user_id = k.user_id and (k.key_kind = 'campaign' or m.role = 'dm')
       );
  end if;
  -- What was set aside for an earlier version is of no use any more, as long as somebody can open that version
  delete from public.campaign_keys k
   where k.campaign_id = new.campaign_id
     and k.user_id = new.user_id
     and k.key_kind = new.key_kind
     and k.key_version < new.key_version
     and k.broken_at is not null
     and private.campaign_key_version_held(k.campaign_id, k.key_kind, k.key_version, null);
  return null;
end;
$$;
revoke all on function private.clear_left_campaign_keys() from public, anon, authenticated;

create trigger clear_left_campaign_keys
  after insert on public.campaign_keys
  for each row execute function private.clear_left_campaign_keys();

-- 5. No new key over one that another member holds -------------------------------------
create function private.protect_held_campaign_key()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_kind text;
  v_version integer;
begin
  foreach v_kind in array array['campaign', 'dm'] loop
    v_version := case v_kind when 'dm' then old.dm_key_version else old.campaign_key_version end;
    if v_version > 0
       and v_version <> (case v_kind when 'dm' then new.dm_key_version else new.campaign_key_version end)
       and not exists (
         select 1 from public.campaign_keys k
          where k.campaign_id = old.id and k.user_id = v_caller and k.key_kind = v_kind
            and k.key_version = v_version and k.broken_at is null
       )
       and private.campaign_key_held(old.id, v_kind, v_caller) then
      raise exception 'Another member holds the current key' using errcode = '42501', detail = 'key_held_by_others';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function private.protect_held_campaign_key() from public, anon, authenticated;

create trigger protect_held_campaign_key
  before update of campaign_key_version, dm_key_version on public.campaigns
  for each row execute function private.protect_held_campaign_key();

-- 6. "My copy does not open" -------------------------------------------------------------
-- True: the copy is set aside and the member waits for a new one. False: nothing changed,
-- because nobody else could deliver one or three were set aside already.
create function public.set_aside_campaign_key(p_campaign_id uuid, p_key_kind text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_version integer;
begin
  if v_caller is null or not private.is_campaign_member(p_campaign_id) then
    raise exception 'Not a member of this campaign' using errcode = '42501', detail = 'forbidden';
  end if;
  if p_key_kind is null or p_key_kind not in ('campaign', 'dm') then
    raise exception 'Unknown key kind' using errcode = '22023';
  end if;
  -- Two holders setting theirs aside at once must see each other
  select case p_key_kind when 'dm' then c.dm_key_version else c.campaign_key_version end into v_version
    from public.campaigns c where c.id = p_campaign_id for update;
  if not private.campaign_key_held(p_campaign_id, p_key_kind, v_caller)
     or (select count(*) from public.campaign_keys k
          where k.campaign_id = p_campaign_id and k.user_id = v_caller and k.key_kind = p_key_kind
            and k.key_version = v_version and k.broken_at is not null) >= 3 then
    return false;
  end if;
  update public.campaign_keys k set broken_at = now()
   where k.campaign_id = p_campaign_id and k.user_id = v_caller and k.key_kind = p_key_kind
     and k.key_version = v_version and k.broken_at is null;
  return found;
end;
$$;
revoke all on function public.set_aside_campaign_key(uuid, text) from public, anon;
grant execute on function public.set_aside_campaign_key(uuid, text) to authenticated;

-- 7. A new start ---------------------------------------------------------------------------
-- Nobody but perhaps the caller holds the key: the next version comes without re-wrapping
-- anything. Content sealed for the old version stays closed, nothing is deleted.
create function public.restart_campaign_key(
  p_campaign_id uuid,
  p_key_kind text,
  p_from_version integer,
  p_key_check bytea,
  p_wrapped_key bytea,
  p_dm_public_key_x25519 text default null,
  p_dm_public_key_mlkem text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_current integer;
begin
  if v_caller is null or not private.is_campaign_dm(p_campaign_id) then
    raise exception 'Only DM roles can create campaign keys' using errcode = '42501', detail = 'forbidden';
  end if;
  if p_key_kind is null or p_key_kind not in ('campaign', 'dm')
     or octet_length(p_key_check) is distinct from 32 or octet_length(p_wrapped_key) is distinct from 1181
     or (p_key_kind = 'dm') <> (p_dm_public_key_x25519 is not null and p_dm_public_key_mlkem is not null) then
    raise exception 'Malformed key' using errcode = '22023';
  end if;
  select case p_key_kind when 'dm' then c.dm_key_version else c.campaign_key_version end into v_current
    from public.campaigns c where c.id = p_campaign_id for update;
  if v_current is distinct from p_from_version or v_current < 1 then
    raise exception 'The campaign key was changed in the meantime' using errcode = '40001', detail = 'key_version_conflict';
  end if;
  if private.campaign_key_held(p_campaign_id, p_key_kind, v_caller) then
    raise exception 'Another member holds the current key' using errcode = '42501', detail = 'key_held_by_others';
  end if;

  if p_key_kind = 'dm' then
    update public.campaigns c
       set dm_key_version = v_current + 1, dm_key_check = p_key_check, dm_key_rotation_required = false,
           dm_public_key_x25519 = p_dm_public_key_x25519, dm_public_key_mlkem = p_dm_public_key_mlkem
     where c.id = p_campaign_id;
  else
    update public.campaigns c
       set campaign_key_version = v_current + 1, campaign_key_check = p_key_check, campaign_key_rotation_required = false
     where c.id = p_campaign_id;
  end if;
  insert into public.campaign_keys (campaign_id, user_id, key_kind, key_version, wrapped_key, distributed_by)
  values (p_campaign_id, v_caller, p_key_kind, v_current + 1, p_wrapped_key, v_caller);
  return v_current + 1;
end;
$$;
revoke all on function public.restart_campaign_key(uuid, text, integer, bytea, bytea, text, text) from public, anon;
grant execute on function public.restart_campaign_key(uuid, text, integer, bytea, bytea, text, text) to authenticated;

-- Members whose only copy was set aside wait again
create or replace function public.campaign_key_recipients(p_campaign_id uuid)
returns table (
  user_id uuid,
  key_kind text,
  key_version integer,
  public_key_x25519 text,
  public_key_mlkem text
)
language sql
stable
security definer
set search_path = ''
as $$
  with held as (
    select k.key_kind, k.key_version
      from public.campaign_keys k
      join public.campaigns c on c.id = k.campaign_id
     where k.campaign_id = p_campaign_id
       and k.user_id = (select auth.uid())
       and k.broken_at is null
       and k.key_version = case k.key_kind when 'dm' then c.dm_key_version else c.campaign_key_version end
       and private.is_campaign_member(p_campaign_id)
  )
  select m.user_id, h.key_kind, h.key_version, p.public_key_x25519, p.public_key_mlkem
    from held h
    join public.campaign_members m on m.campaign_id = p_campaign_id
    join public.profiles p on p.id = m.user_id
   where p.public_key_x25519 is not null
     and p.public_key_mlkem is not null
     and (h.key_kind = 'campaign' or m.role = 'dm')
     and not exists (
       select 1 from public.campaign_keys k
        where k.campaign_id = p_campaign_id
          and k.user_id = m.user_id
          and k.key_kind = h.key_kind
          and k.key_version = h.key_version
          and k.broken_at is null
     )
   order by m.joined_at
   limit 100;
$$;

commit;
