-- Level-up plan, step L8: notifications about advancement.
--
-- - 'xp_awarded' / 'level_granted' (players): the advancement ledger is
--   encrypted, so the server can't see who received an award. The DM's
--   client names the characters through public.notify_advancement; the
--   server learns which characters received an entry, never amounts.
-- - 'character_leveled' (DM roles): the owner's client reports a saved
--   level up through public.notify_character_leveled.
-- - 'advancement_requested' (DM roles): a player sent an advancement entry
--   (campaign message of type 'advancement').

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('member_joined', 'character_submitted', 'character_approved', 'party_requested',
                  'party_accepted', 'proposal_received', 'proposal_answered',
                  'xp_awarded', 'level_granted', 'character_leveled', 'advancement_requested'));

create or replace function public.notify_advancement(p_campaign_id uuid, p_character_ids uuid[], p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_character record;
begin
  if p_kind not in ('xp_awarded', 'level_granted') then
    raise exception 'Unknown advancement notification' using errcode = '22023';
  end if;
  if not private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm']) then
    raise exception 'Only DM roles award advancement' using errcode = '42501';
  end if;
  if coalesce(array_length(p_character_ids, 1), 0) > 200 then
    raise exception 'Too many characters' using errcode = '22023';
  end if;
  for v_character in
    select c.id, c.owner_id from public.characters c
     where c.campaign_id = p_campaign_id and c.id = any (p_character_ids)
  loop
    perform private.notify(array[v_character.owner_id], p_kind, p_campaign_id, v_character.id, v_character.id::text);
  end loop;
end;
$$;

revoke all on function public.notify_advancement(uuid, uuid[], text) from public, anon;
grant execute on function public.notify_advancement(uuid, uuid[], text) to authenticated;

create or replace function public.notify_character_leveled(p_character_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
  v_owner uuid;
begin
  select c.campaign_id, c.owner_id into v_campaign, v_owner
    from public.characters c
   where c.id = p_character_id and c.status = 'complete';
  if v_owner is distinct from (select auth.uid()) then
    raise exception 'Only the owner reports a level up' using errcode = '42501';
  end if;
  if v_campaign is null then
    return;
  end if;
  perform private.notify(array_remove(private.campaign_dm_ids(v_campaign), v_owner), 'character_leveled', v_campaign, p_character_id, p_character_id::text);
end;
$$;

revoke all on function public.notify_character_leveled(uuid) from public, anon;
grant execute on function public.notify_character_leveled(uuid) to authenticated;

create or replace function private.notify_advancement_requested()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.message_type = 'advancement' then
    perform private.notify(array_remove(private.campaign_dm_ids(new.campaign_id), new.sender_id), 'advancement_requested', new.campaign_id, null, new.sender_id::text);
  end if;
  return null;
end;
$$;

revoke all on function private.notify_advancement_requested() from public, anon, authenticated;

create trigger notify_advancement_requested
  after insert on public.campaign_messages
  for each row execute function private.notify_advancement_requested();
