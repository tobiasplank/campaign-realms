-- An account others still need can't be deleted directly.
--
-- What an account wrote for others goes with it or can't be verified any more:
-- entries in their inventories and chests, content it saved last, approvals,
-- a character it handed over, the only copy of a key. Until an account can be closed without that
-- (documentation/20261225_plan_account_deletion.md, which keeps the row in
-- auth.users and so never comes here), such an account is suspended instead.
-- Accounts nobody loses anything with are deleted as before; so are characters.

-- For whoever is asked to delete an account: select * from private.losses_with_account('<id>');
create function private.losses_with_account(p_user_id uuid)
returns table (campaign text, loss text, amount bigint)
language sql
stable
security definer
set search_path = ''
as $$
  -- Without a silver crown the campaign goes; with one it has a new owner, but not what the old one wrote
  select c.public_id, 'owner of a campaign with other members', count(*)
    from public.campaigns c join public.campaign_members m on m.campaign_id = c.id and m.user_id <> p_user_id
   where c.owner_id = p_user_id group by c.public_id
  union all
  select c.public_id, 'Dungeon Master of the campaign', count(*)
    from public.campaigns c join public.campaign_members m on m.campaign_id = c.id and m.user_id = p_user_id and m.role = 'dm'
   where c.owner_id <> p_user_id group by c.public_id
  union all
  -- The rest also holds for campaigns they left or lead no more
  select c.public_id, 'inventory entries of others', count(*)
    from public.campaigns c join public.campaign_inventory_entries e on e.campaign_id = c.id
   where c.owner_id <> p_user_id and e.author_id = p_user_id and e.status = 'applied' and e.check_state is distinct from 'declined'
     and exists (
       select 1 from public.campaign_inventory_parties p left join public.characters h on h.id = p.character_id
        where p.entry_id = e.id and (p.party_id is not null or h.kind = 'npc' or h.owner_id <> p_user_id))
   group by c.public_id
  union all
  -- Wrapped for this account alone: an NPC they play, a party with nobody else in it
  select c.public_id, 'inventory only they can reach', count(*)
    from public.campaigns c join public.campaign_inventory_entries e on e.campaign_id = c.id
   where c.owner_id <> p_user_id and e.status = 'applied' and e.check_state is distinct from 'declined'
     and exists (
       select 1 from public.campaign_inventory_parties p left join public.characters h on h.id = p.character_id
        where p.entry_id = e.id and p.recipient_id = p_user_id and (p.party_id is not null or h.kind = 'npc' or h.owner_id <> p_user_id))
     and not exists (select 1 from public.campaign_inventory_parties p where p.entry_id = e.id and p.recipient_id <> p_user_id)
   group by c.public_id
  union all
  select c.public_id, 'content of others they saved last', count(*)
    from public.campaigns c join public.campaign_content cc on cc.campaign_id = c.id
   where c.owner_id <> p_user_id and cc.author_id = p_user_id and cc.creator_id is distinct from p_user_id
   group by c.public_id
  union all
  -- Only DM roles write the other kinds, so this was for the campaign; of a document it was once others hold it.
  -- What members wrote for themselves goes with them: comments, journal entries, documents nobody else has
  select c.public_id, 'content they wrote for the campaign', count(*)
    from public.campaigns c join public.campaign_content cc on cc.campaign_id = c.id
   where c.owner_id <> p_user_id and cc.author_id = p_user_id and cc.creator_id = p_user_id
     and case
       when cc.kind in ('wiki_comment', 'journal', 'journal_comment') then false
       -- The DM roles have a key of every document: it is only theirs while they hold it and no other member does
       when cc.kind in ('document', 'document_text') then (
         select bool_or(g.recipient_kind = 'campaign' or (g.recipient_kind = 'user' and g.recipient_id <> p_user_id))
                or not bool_or(g.recipient_kind = 'user' and g.recipient_id = p_user_id)
           from public.campaign_content_key_grants g where g.content_id = cc.id)
       else true
     end
   group by c.public_id
  union all
  select c.public_id, 'NPC sheets they saved last', count(distinct s.character_id)
    from public.campaigns c join public.characters h on h.campaign_id = c.id and h.kind = 'npc'
    join public.character_sections s on s.character_id = h.id
   where c.owner_id <> p_user_id and s.signed_by = p_user_id
   group by c.public_id
  union all
  -- Until the new owner has opened it, every part carries the signature of whoever gave it
  select c.public_id, 'characters they handed over and nobody took over yet', count(*)
    from public.campaigns c join public.characters h on h.campaign_id = c.id
   where c.owner_id <> p_user_id and h.handover_from = p_user_id and h.owner_id <> p_user_id
   group by c.public_id
  union all
  select c.public_id, 'approvals of characters of others', count(*)
    from public.campaigns c join public.characters h on h.campaign_id = c.id and h.owner_id <> p_user_id
    join public.character_approvals a on a.character_id = h.id
   where c.owner_id <> p_user_id and a.approver_id = p_user_id
   group by c.public_id
  union all
  select c.public_id, 'quests accepted for others', count(*)
    from public.campaigns c join public.campaign_quest_acceptances a on a.campaign_id = c.id
    left join public.characters h on h.id = a.character_id
   where c.owner_id <> p_user_id and a.accepted_by = p_user_id and (a.party_id is not null or h.owner_id <> p_user_id)
   group by c.public_id
  union all
  select c.public_id, 'fights that are not over', count(distinct f.id)
    from public.campaigns c join public.campaign_encounters f on f.campaign_id = c.id and f.status <> 'ended'
   where c.owner_id <> p_user_id
     and exists (select 1 from public.campaign_encounter_events v where v.encounter_id = f.id and v.author_id = p_user_id)
   group by c.public_id
  union all
  select c.public_id, 'the only copy of a key', cardinality(private.sole_campaign_keys(c.id, p_user_id))
    from public.campaigns c
   where c.owner_id <> p_user_id and cardinality(private.sole_campaign_keys(c.id, p_user_id)) > 0
$$;

revoke all on function private.losses_with_account(uuid) from public, anon, authenticated;

create function private.keep_what_others_need()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_losses text;
begin
  -- For one account and one transaction only, when what others lose was looked at and accepted
  if current_setting('realm.losses_accepted_for', true) = old.id::text then
    return old;
  end if;
  select string_agg(format('campaign %s: %s (%s)', l.campaign, l.loss, l.amount), '; ' order by l.campaign, l.loss)
    into v_losses from private.losses_with_account(old.id) l;
  if v_losses is not null then
    raise exception 'This account can''t be deleted yet, others would lose something'
      using errcode = '55000', detail = v_losses,
            hint = 'Suspend the account on the admin page instead; it is closed once accounts can go without a loss for others.';
  end if;
  return old;
end;
$$;

revoke all on function private.keep_what_others_need() from public, anon, authenticated;

-- Before pass_crowns_before_deletion and pass_crowns_then_leave (triggers run by name): nothing has moved yet
create trigger keep_what_others_need
  before delete on auth.users
  for each row execute function private.keep_what_others_need();
