-- Phase P2c: players exchange their own coins within one currency (plan
-- 20261211, section 3). The server can't see what an entry holds, so it
-- records who wrote it: 'dm' (record_inventory_changes) or 'owner'
-- (record_own_inventory_exchange). Clients count owner entries only when
-- they swap coins of one currency without changing its value.

alter table public.campaign_inventory_entries
  add column author_role text not null default 'dm' check (author_role in ('dm', 'owner'));

alter table public.campaign_logs drop constraint campaign_logs_event_check;
alter table public.campaign_logs add constraint campaign_logs_event_check check (event in (
  'character.submitted', 'character.left', 'character.sheet_changed', 'character.story_changed', 'character.card_changed',
  'character.deactivated', 'character.reactivated',
  'approval.granted',
  'proposal.sent', 'proposal.answered',
  'advancement.requested',
  'member.joined', 'member.role_changed', 'member.left',
  'party.requested', 'party.accepted', 'party.left',
  'party.deactivated', 'party.reactivated',
  'party.leader_appointed', 'party.leader_elected', 'party.leader_removed',
  'inventory.dm_changed', 'inventory.exchanged'
));

/*
 * The owner of a character records an exchange of its coins. p_entry has
 * characterId, dmKeyVersion and the base64 fields dmWrappedKey,
 * ownerWrappedKey, iv, ciphertext, signature. Returns the new entry's id.
 */
create or replace function public.record_own_inventory_exchange(p_campaign_id uuid, p_entry jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_character uuid := (p_entry ->> 'characterId')::uuid;
  v_id uuid;
begin
  if not exists (
    select 1 from public.characters ch
     where ch.id = v_character and ch.campaign_id = p_campaign_id and ch.owner_id = v_uid
  ) or not private.is_campaign_member(p_campaign_id) then
    raise exception 'Only the owner exchanges the coins of a character' using errcode = '42501';
  end if;

  insert into public.campaign_inventory_entries
    (campaign_id, author_id, author_role, status, dm_key_version, dm_wrapped_key, iv, ciphertext, signature, decided_at)
  values (
    p_campaign_id, v_uid, 'owner', 'applied',
    (p_entry ->> 'dmKeyVersion')::integer,
    decode(p_entry ->> 'dmWrappedKey', 'base64'),
    decode(p_entry ->> 'iv', 'base64'),
    decode(p_entry ->> 'ciphertext', 'base64'),
    decode(p_entry ->> 'signature', 'base64'),
    now()
  )
  returning id into v_id;

  insert into public.campaign_inventory_parties (entry_id, campaign_id, character_id, recipient_id, wrapped_key)
  values (v_id, p_campaign_id, v_character, v_uid, decode(p_entry ->> 'ownerWrappedKey', 'base64'));

  perform private.write_campaign_log(p_campaign_id, 'inventory', 'inventory.exchanged', v_character);
  return v_id;
end;
$$;

revoke all on function public.record_own_inventory_exchange(uuid, jsonb) from public, anon;
grant execute on function public.record_own_inventory_exchange(uuid, jsonb) to authenticated;
