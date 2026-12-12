-- Phase Q2: quests, second stage (plan 20261212_plan_alpha_launch, section 18).
--
-- - New content kinds:
--   'quest_veil'     a placeholder for members outside a quest's audience
--                    (visibility 'party'): only the quest id, its category
--                    and the DM's hint, never the quest itself.
--   'text_fragment'  a secret passage of a text (quest, journal entry) for
--                    an audience of parties and characters or DM roles only
--                    (visibility 'selected' or 'gm'). The text keeps a
--                    `@[veil:<id>]` token where the passage belongs.
--   'quest_settings' quest categories of the campaign (one row, newest
--                    wins, visibility 'party', DM roles write).
-- - Deputy leader of an adventuring party: appointed by DM roles or by the
--   leader; may act for the party when the leader is away (quest acceptance).
-- - Quest acceptance: plaintext ids only (quest, accepting character, party).
--   Single quests are accepted by a character of the caller; party quests by
--   the party's leader or deputy, or by DM roles. Which kind a quest is lives
--   in the ciphertext; the DM browser checks it and withdraws acceptances that
--   don't fit. DM roles may withdraw any acceptance.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world', 'calendar', 'plan_folder', 'plan_entry', 'item_conditions', 'quest', 'quest_secret',
  'shop', 'shop_secret', 'quest_veil', 'text_fragment', 'quest_settings'
));

alter table public.campaign_content
  add constraint campaign_content_quest_veil_party check (kind <> 'quest_veil' or visibility = 'party');
alter table public.campaign_content
  add constraint campaign_content_text_fragment_scope check (kind <> 'text_fragment' or visibility in ('gm', 'selected'));
alter table public.campaign_content
  add constraint campaign_content_quest_settings_party check (kind <> 'quest_settings' or visibility = 'party');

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
  'party.deputy_appointed', 'party.deputy_removed',
  'inventory.dm_changed', 'inventory.exchanged',
  'inventory.party_changed', 'inventory.deposited', 'inventory.withdrawal_requested',
  'inventory.withdrawal_decided', 'inventory.leader_distributed',
  'inventory.trade_offered', 'inventory.trade_accepted', 'inventory.trade_declined',
  'npc.created', 'npc.deleted', 'npc.revealed', 'npc.hidden', 'npc.assigned', 'npc.unassigned',
  'wiki.created', 'wiki.changed', 'wiki.deleted', 'wiki.commented',
  'encounter.started', 'encounter.ended',
  'journal.created', 'journal.commented',
  'item.repaired', 'item.repair_requested',
  'quest.offered', 'quest.accepted', 'quest.completed', 'quest.failed', 'quest.abandoned', 'quest.acceptance_withdrawn',
  'shop.requested', 'shop.booked', 'shop.declined', 'shop.undone', 'shop.moved'
));

-- ---------------------------------------------------------------------------
-- 1. Deputy leader
-- ---------------------------------------------------------------------------

alter table public.campaign_party_settings
  add column deputy_character_id uuid null references public.characters(id) on delete set null;

create index idx_campaign_party_settings_deputy on public.campaign_party_settings (deputy_character_id);

/*
 * DM roles or the party's leader appoint a deputy (or none). The deputy must
 * be an active member and can't be the leader.
 */
create or replace function public.appoint_party_deputy(p_party_id uuid, p_character_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_campaign uuid;
  v_leader uuid;
  v_previous uuid;
begin
  select c.campaign_id into v_campaign from public.campaign_content c where c.id = p_party_id and c.kind = 'party';
  if v_campaign is null then
    raise exception 'Unknown party' using errcode = '23503';
  end if;
  select s.leader_character_id, s.deputy_character_id into v_leader, v_previous from public.campaign_party_settings s where s.party_id = p_party_id;
  if not private.has_campaign_role(v_campaign, array['owner', 'co_owner', 'dm'])
     and not (v_leader is not null and private.character_reader(v_leader) = v_uid) then
    raise exception 'Only DM roles or the leader appoint a deputy' using errcode = '42501';
  end if;
  if p_character_id is not null and (
    p_character_id = v_leader
    or p_character_id not in (select e.character_id from private.party_eligible(p_party_id) e)
  ) then
    raise exception 'The deputy must be an active member other than the leader' using errcode = '23514', detail = 'deputy_not_eligible';
  end if;

  insert into public.campaign_party_settings as s (party_id, campaign_id, deputy_character_id)
  values (p_party_id, v_campaign, p_character_id)
  on conflict (party_id) do update
    set deputy_character_id = excluded.deputy_character_id,
        updated_at = now();

  if p_character_id is not null then
    perform private.write_campaign_log(v_campaign, 'party', 'party.deputy_appointed', p_character_id);
  elsif v_previous is not null then
    perform private.write_campaign_log(v_campaign, 'party', 'party.deputy_removed', v_previous);
  end if;
end;
$$;

revoke all on function public.appoint_party_deputy(uuid, uuid) from public, anon;
grant execute on function public.appoint_party_deputy(uuid, uuid) to authenticated;

-- A deputy who left the party, or became leader, is no deputy any more
create or replace function private.drop_stale_deputy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'campaign_party_settings' then
    if new.deputy_character_id is not null and new.deputy_character_id = new.leader_character_id then
      new.deputy_character_id := null;
    end if;
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if new.status = 'active' then
      return new;
    end if;
  end if;
  update public.campaign_party_settings s
     set deputy_character_id = null, updated_at = now()
   where s.party_id = old.party_id and s.deputy_character_id = old.character_id;
  return null;
end;
$$;

create trigger drop_deputy_who_leads
  before insert or update on public.campaign_party_settings
  for each row execute function private.drop_stale_deputy();

create trigger drop_deputy_who_left
  after update or delete on public.campaign_party_members
  for each row execute function private.drop_stale_deputy();

-- ---------------------------------------------------------------------------
-- 2. Quest acceptance
-- ---------------------------------------------------------------------------

create table public.campaign_quest_acceptances (
  quest_id      uuid primary key,
  campaign_id   uuid not null references public.campaigns(id) on delete cascade,
  character_id  uuid null references public.characters(id) on delete set null,
  party_id      uuid null,
  accepted_by   uuid not null references auth.users(id) on delete cascade,
  created_at    timestamptz not null default now(),
  foreign key (quest_id, campaign_id) references public.campaign_content(id, campaign_id) on delete cascade,
  foreign key (party_id, campaign_id) references public.campaign_content(id, campaign_id) on delete cascade,
  check (character_id is not null or party_id is not null)
);

comment on table public.campaign_quest_acceptances is
  'Who accepted a quest: a character (single quest) or a party (party quest). Written by public.accept_quest.';

create index idx_campaign_quest_acceptances_campaign on public.campaign_quest_acceptances (campaign_id);

alter table public.campaign_quest_acceptances enable row level security;

create policy campaign_quest_acceptances_select on public.campaign_quest_acceptances
  for select to authenticated
  using (private.is_campaign_member(campaign_id));

grant select on public.campaign_quest_acceptances to authenticated;

/*
 * Accepts a quest the caller can open. p_party_id null: a single quest for
 * p_character_id, a character the caller plays. With a party: the caller
 * plays its leader or deputy (p_character_id), or is a DM role
 * (p_character_id may then be null).
 */
create or replace function public.accept_quest(p_quest_id uuid, p_character_id uuid default null, p_party_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_campaign uuid;
  v_dm boolean;
  v_settings public.campaign_party_settings;
begin
  select c.campaign_id into v_campaign from public.campaign_content c
   where c.id = p_quest_id and c.kind = 'quest'
     and private.can_read_campaign_content(c.id, c.campaign_id, c.visibility, c.key_version);
  if v_campaign is null or not private.is_campaign_member(v_campaign) then
    raise exception 'Unknown quest' using errcode = '23503';
  end if;
  v_dm := private.has_campaign_role(v_campaign, array['owner', 'co_owner', 'dm']);

  if p_character_id is not null and not exists (
    select 1 from public.characters ch where ch.id = p_character_id and ch.campaign_id = v_campaign and (private.character_reader(ch.id) = v_uid or v_dm)
  ) then
    raise exception 'Only the player of the character accepts' using errcode = '42501';
  end if;

  if p_party_id is null then
    if p_character_id is null then
      raise exception 'A character accepts a single quest' using errcode = '23514';
    end if;
  else
    if not exists (select 1 from public.campaign_content c where c.id = p_party_id and c.campaign_id = v_campaign and c.kind = 'party') then
      raise exception 'Unknown party' using errcode = '23503';
    end if;
    select * into v_settings from public.campaign_party_settings s where s.party_id = p_party_id;
    if not v_dm and (
      p_character_id is null
      or p_character_id not in (select e.character_id from private.party_eligible(p_party_id) e)
      or p_character_id is distinct from coalesce(
        case when v_settings.leader_character_id = p_character_id then p_character_id end,
        case when v_settings.deputy_character_id = p_character_id then p_character_id end
      )
    ) then
      raise exception 'Only the leader or the deputy accepts for the party' using errcode = '42501', detail = 'not_party_leader';
    end if;
  end if;

  insert into public.campaign_quest_acceptances (quest_id, campaign_id, character_id, party_id, accepted_by)
  values (p_quest_id, v_campaign, p_character_id, p_party_id, v_uid);

  perform private.write_campaign_log(v_campaign, 'quest', 'quest.accepted', p_character_id, null, p_quest_id);
exception
  when unique_violation then
    raise exception 'The quest was accepted already' using errcode = '23505', detail = 'quest_accepted';
end;
$$;

revoke all on function public.accept_quest(uuid, uuid, uuid) from public, anon;
grant execute on function public.accept_quest(uuid, uuid, uuid) to authenticated;

/* DM roles withdraw an acceptance */
create or replace function public.withdraw_quest_acceptance(p_quest_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.campaign_quest_acceptances;
begin
  select * into v_row from public.campaign_quest_acceptances a where a.quest_id = p_quest_id;
  if v_row.quest_id is null then
    return;
  end if;
  if not private.has_campaign_role(v_row.campaign_id, array['owner', 'co_owner', 'dm']) then
    raise exception 'Only DM roles withdraw an acceptance' using errcode = '42501';
  end if;
  delete from public.campaign_quest_acceptances where quest_id = p_quest_id;
  perform private.write_campaign_log(v_row.campaign_id, 'quest', 'quest.acceptance_withdrawn', v_row.character_id, null, p_quest_id);
end;
$$;

revoke all on function public.withdraw_quest_acceptance(uuid) from public, anon;
grant execute on function public.withdraw_quest_acceptance(uuid) to authenticated;

create trigger broadcast_change
  after insert or update or delete on public.campaign_quest_acceptances
  for each row execute function private.broadcast_change();
