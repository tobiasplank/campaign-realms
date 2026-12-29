-- Answers to a proposal stay under "Needs you" until a DM role has opened them.
--
-- answers_seen_at: when that happened. The server sets the time, only DM roles
-- mark, only answers that are there; a new answer or a new version of the
-- proposal starts over. Nothing is deleted. Older releases never touch the
-- column and keep working.

begin;

alter table public.character_proposals add column answers_seen_at timestamptz;

-- As in 20261204210018_fix_definer_role_checks.sql, with answers_seen_at.
create or replace function private.prepare_character_proposal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_is_dm boolean;
  v_is_owner boolean;
  v_dm_changed boolean;
  v_player_changed boolean;
  -- The caller's role comes from the request's JWT (see above)
  v_from_client boolean := coalesce(auth.role(), '') in ('authenticated', 'anon');
begin
  if tg_op = 'INSERT' then
    if not exists (
      select 1 from public.characters ch where ch.id = new.character_id and ch.campaign_id = new.campaign_id
    ) then
      raise exception 'The character is not in this campaign' using errcode = '23514', detail = 'character_not_in_campaign';
    end if;
    if new.player_iv is not null or new.player_revision <> 0 or new.status = 'answered' then
      raise exception 'A new proposal has no answers' using errcode = '23514';
    end if;
    new.revision := 1;
    new.created_at := now();
    new.updated_at := now();
    if v_from_client then
      new.author_id := v_uid;
    end if;
    return new;
  end if;

  if new.id is distinct from old.id or new.campaign_id is distinct from old.campaign_id
     or new.character_id is distinct from old.character_id or new.created_at is distinct from old.created_at then
    raise exception 'A proposal keeps its character and campaign' using errcode = '42501';
  end if;
  new.updated_at := now();
  v_dm_changed := (new.dm_iv, new.dm_ciphertext, new.dm_signature, new.dm_wrapped_key, new.owner_wrapped_key, new.dm_key_version)
    is distinct from (old.dm_iv, old.dm_ciphertext, old.dm_signature, old.dm_wrapped_key, old.owner_wrapped_key, old.dm_key_version);
  v_player_changed := (new.player_iv, new.player_ciphertext, new.player_signature, new.player_revision)
    is distinct from (old.player_iv, old.player_ciphertext, old.player_signature, old.player_revision);
  new.answers_seen_at := case
    when v_dm_changed or v_player_changed or new.status <> 'answered' or new.answers_seen_at is null then null
    else coalesce(old.answers_seen_at, now())
  end;

  if v_dm_changed and v_player_changed then
    raise exception 'DM and player parts change separately' using errcode = '42501';
  end if;

  -- The revision counts DM writes, whoever writes
  if not v_from_client then
    new.revision := case when v_dm_changed then old.revision + 1 else old.revision end;
    return new;
  end if;

  v_is_dm := private.has_campaign_role(old.campaign_id, array['owner', 'co_owner', 'dm']);
  v_is_owner := exists (select 1 from public.characters ch where ch.id = old.character_id and ch.owner_id = v_uid);

  if v_player_changed then
    if not v_is_owner or old.status = 'draft' then
      raise exception 'Only the owner answers a sent proposal' using errcode = '42501';
    end if;
    if new.player_revision <> old.revision or new.player_iv is null then
      raise exception 'Answers refer to the current proposal' using errcode = '23514';
    end if;
    new.status := 'answered';
    new.revision := old.revision;
    new.author_id := old.author_id;
    return new;
  end if;

  if not v_is_dm then
    raise exception 'Only DM roles change a proposal' using errcode = '42501';
  end if;
  if new.status = 'answered' and old.status <> 'answered' then
    raise exception 'Only the owner answers' using errcode = '42501';
  end if;
  if v_dm_changed then
    new.revision := old.revision + 1;
    new.author_id := v_uid;
  else
    new.revision := old.revision;
    new.author_id := old.author_id;
  end if;
  return new;
end;
$$;

revoke all on function private.prepare_character_proposal() from public, anon, authenticated;

commit;
