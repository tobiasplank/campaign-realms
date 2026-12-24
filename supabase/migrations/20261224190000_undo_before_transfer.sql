-- An own entry is no longer undone once goods or coins of the character
-- moved to or from someone else (plan
-- documentation/20261221_plan_next_stage/06_text_items.md, phase 3). Undoing
-- changes what came before that transfer: a text item a DM role exchanged
-- and the player passed on would come back while the other side keeps the
-- real one. Entries of DM roles (distributions) don't count here, only
-- transfers, trades and requests of members (they carry a distribution id).
-- Same signature and errors: the release before shows its usual message.
create or replace function public.undo_own_inventory_entry(p_campaign_id uuid, p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_character uuid;
  v_created timestamptz;
begin
  select p.character_id, e.created_at into v_character, v_created
    from public.campaign_inventory_entries e
    join public.campaign_inventory_parties p on p.entry_id = e.id
   where e.id = p_entry_id
     and e.campaign_id = p_campaign_id
     and e.author_id = v_uid
     and e.author_role = 'owner'
     and e.distribution_id is null
     and e.status = 'applied'
     and e.created_at > now() - interval '15 minutes'
   limit 1;
  if v_character is null or not private.is_campaign_member(p_campaign_id) then
    raise exception 'Only a recent own entry can be undone' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.campaign_inventory_parties p
      join public.campaign_inventory_entries e on e.id = p.entry_id
     where p.character_id = v_character and e.campaign_id = p_campaign_id
       and e.distribution_id is not null and e.author_role <> 'dm'
       and e.status = 'applied' and e.check_state is distinct from 'declined'
       and e.created_at >= v_created
  ) then
    raise exception 'Something was passed on since' using errcode = '42501', detail = 'passed_on';
  end if;

  update public.campaign_inventory_entries
     set status = 'withdrawn', decided_at = now(), decided_by = v_uid
   where id = p_entry_id;

  perform private.write_campaign_log(p_campaign_id, 'inventory', 'inventory.undone', v_character);
end;
$$;

revoke all on function public.undo_own_inventory_entry(uuid, uuid) from public, anon;
grant execute on function public.undo_own_inventory_entry(uuid, uuid) to authenticated;
