-- Level-up plan, step L5: Experience Points and granted levels in a campaign
-- (plan 20261206_plan_level_up.md, section 3, as built).
--
-- - The DM's advancement ledger is campaign content of kind 'advancements':
--   one row per campaign, visibility 'party', encrypted with a content key
--   that the campaign key wraps, signed by the DM who saved it. Key rotation
--   re-wraps it like every other content row, so no XP gets lost. The server
--   sees neither amounts nor recipients.
-- - Players' entries (campaign rule playerAdvancement 'propose' or
--   'trusted') are campaign messages of type 'advancement', encrypted with
--   the campaign key and signed by the player inside the ciphertext. DM
--   clients answer them or fold them into the ledger.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check
  check (kind in ('npc', 'creature', 'spell', 'item', 'class', 'subclass',
                  'species', 'background', 'feat', 'note', 'ruleset', 'party', 'advancements'));
alter table public.campaign_content add constraint campaign_content_advancements_party
  check (kind <> 'advancements' or visibility = 'party');
create unique index uq_campaign_content_advancements on public.campaign_content (campaign_id) where kind = 'advancements';

alter table public.campaign_messages drop constraint campaign_messages_message_type_check;
alter table public.campaign_messages add constraint campaign_messages_message_type_check
  check (message_type in ('chat', 'roll', 'handout', 'advancement'));

-- Players send advancement entries only when the campaign rules allow it;
-- DM roles always may (e.g. a note to the players).
create or replace function private.check_advancement_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rules jsonb;
begin
  if new.message_type <> 'advancement' or current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if private.has_campaign_role(new.campaign_id, array['owner', 'co_owner', 'dm']) then
    return new;
  end if;
  select c.character_rules into v_rules from public.campaigns c where c.id = new.campaign_id;
  if coalesce(v_rules ->> 'playerAdvancement', 'none') not in ('propose', 'trusted')
     or coalesce(v_rules ->> 'advancement', 'milestone') not in ('xp', 'milestone') then
    raise exception 'Players may not enter advancement in this campaign' using errcode = '42501', detail = 'advancement_not_allowed';
  end if;
  return new;
end;
$$;

revoke all on function private.check_advancement_message() from public, anon, authenticated;

create trigger check_advancement_message
  before insert on public.campaign_messages
  for each row execute function private.check_advancement_message();
