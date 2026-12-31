-- Accounts can be deleted with everything that hangs on them.
--
-- 1. A section keeps its content when the account that signed it goes.
-- 2. An inventory entry keeps its check when the account that made it goes.
-- 3. A character takes along that it accepted a quest alone. The quest itself
--    stays under way (its status is encrypted) until a DM role offers it again.
--    Accepted for a party it stays with the party when the character is
--    deleted; an acceptance goes with the account that made it.
-- 4. The account leaves the campaigns of others first, by the rules that hold
--    for everyone who leaves: their NPCs go to the owner of the campaign, and
--    nobody controls an NPC without an account. Deleting alone would take
--    those NPCs along and stop at campaign_npcs' check.

-- 1. Sections ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.prepare_character_section()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_character public.characters;
begin
  -- The account that signed it is gone (signed_by is set to null): the rest stays as it is.
  -- The character may be going with it, so this comes before looking for it.
  if tg_op = 'UPDATE' and new.signed_by is null and old.signed_by is not null
     and not exists (select 1 from auth.users u where u.id = old.signed_by) then
    new := old;
    new.signed_by := null;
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
$function$;

-- 2. Checks of inventory entries --------------------------------------------------
create or replace function private.protect_inventory_check()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_setting('app.inventory_check', true) = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.check_state := null;
    new.checked_by := null;
    new.checked_at := null;
    return new;
  end if;
  new.check_state := old.check_state;
  new.checked_at := old.checked_at;
  -- Only the end of the account takes its name off
  if new.checked_by is null and old.checked_by is not null then
    if not exists (select 1 from auth.users u where u.id = old.checked_by) then
      return new;
    end if;
  end if;
  new.checked_by := old.checked_by;
  return new;
end;
$$;

-- 3. Accepted quests -------------------------------------------------------------
-- Nobody would hold the acceptance any more, and its row needs a character or a party
create function private.drop_quests_of_character()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.campaign_quest_acceptances a where a.character_id = old.id and a.party_id is null;
  return old;
end;
$$;

revoke all on function private.drop_quests_of_character() from public, anon, authenticated;

create trigger drop_quests_of_character
  before delete on public.characters
  for each row execute function private.drop_quests_of_character();

-- 4. Leaving first ---------------------------------------------------------------
create function private.leave_campaigns_of_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Their own characters go with them anyway. Before leaving, which would have them
  -- change campaigns first, and one that is just being handed over can't.
  delete from public.characters c where c.owner_id = old.id and c.kind = 'pc';
  delete from public.campaign_members m
   using public.campaigns c
   where c.id = m.campaign_id and m.user_id = old.id and c.owner_id <> old.id;
  return old;
end;
$$;

revoke all on function private.leave_campaigns_of_account() from public, anon, authenticated;

-- Runs after pass_crowns_before_deletion (triggers run by name): who passed a crown on is a member then
create trigger pass_crowns_then_leave
  before delete on auth.users
  for each row execute function private.leave_campaigns_of_account();
