/*
 * Assistant (MCP server for Claude, plan 20261215_plan_claude_mcp_server.md,
 * phase M0): owners and co-owners switch it on per campaign
 * (campaigns.module_settings.assistant), every member agrees on their own.
 * The local MCP server serves a campaign only while it is switched on and
 * every current member agreed to the current consent text version.
 *
 * Plaintext only: who agreed to which text version and when. No content.
 */

create table public.campaign_assistant_consents (
  id uuid primary key default private.uuid_v7(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  version smallint not null check (version between 1 and 1000),
  created_at timestamptz not null default now(),
  constraint campaign_assistant_consents_once unique (campaign_id, user_id)
);

comment on table public.campaign_assistant_consents is
  'Consent of a member to the assistant of a campaign (MCP server for Claude), per consent text version. Withdrawing deletes the row.';

create index idx_campaign_assistant_consents_user on public.campaign_assistant_consents (user_id);

/* Whether the campaign's owner or a co-owner switched the assistant on */
create or replace function private.assistant_enabled(p_campaign_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select (c.module_settings -> 'assistant' ->> 'enabled')::boolean
      from public.campaigns c
     where c.id = p_campaign_id
       and jsonb_typeof(c.module_settings -> 'assistant' -> 'enabled') = 'boolean'
  ), false)
$$;

revoke all on function private.assistant_enabled(uuid) from public, anon;
grant execute on function private.assistant_enabled(uuid) to authenticated;

alter table public.campaign_assistant_consents enable row level security;

/* Every member sees who agreed */
create policy campaign_assistant_consents_select on public.campaign_assistant_consents
  for select to authenticated
  using (private.is_campaign_member(campaign_id));

/* A member agrees for themselves, only while the assistant is switched on */
create policy campaign_assistant_consents_insert on public.campaign_assistant_consents
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and private.is_campaign_member(campaign_id)
    and private.assistant_enabled(campaign_id)
  );

/* A member agrees to a newer text version */
create policy campaign_assistant_consents_update on public.campaign_assistant_consents
  for update to authenticated
  using (user_id = (select auth.uid()) and private.is_campaign_member(campaign_id))
  with check (user_id = (select auth.uid()) and private.is_campaign_member(campaign_id) and private.assistant_enabled(campaign_id));

/* A member withdraws at any time */
create policy campaign_assistant_consents_delete on public.campaign_assistant_consents
  for delete to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.campaign_assistant_consents from anon;
grant select, insert, delete on public.campaign_assistant_consents to authenticated;
grant update (version) on public.campaign_assistant_consents to authenticated;

/* The time of an agreement comes from the server */
create or replace function private.stamp_assistant_consent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.created_at := now();
  return new;
end;
$$;

revoke all on function private.stamp_assistant_consent() from public, anon;

create trigger stamp_assistant_consent
  before insert or update on public.campaign_assistant_consents
  for each row execute function private.stamp_assistant_consent();

/* Agreeing and withdrawing show in the campaign log */
create or replace function private.log_assistant_consent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform private.write_campaign_log(old.campaign_id, 'membership', 'assistant.withdrawn', null, old.user_id);
    return old;
  end if;
  perform private.write_campaign_log(new.campaign_id, 'membership', 'assistant.consented', null, new.user_id);
  return new;
end;
$$;

revoke all on function private.log_assistant_consent() from public, anon;

create trigger log_assistant_consent
  after insert or update or delete on public.campaign_assistant_consents
  for each row execute function private.log_assistant_consent();

create trigger broadcast_change
  after insert or update or delete on public.campaign_assistant_consents
  for each row execute function private.broadcast_change();

/* A member who leaves takes their agreement along; joining again asks anew */
create or replace function private.drop_assistant_consent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.campaign_assistant_consents a
   where a.campaign_id = old.campaign_id and a.user_id = old.user_id;
  return old;
end;
$$;

revoke all on function private.drop_assistant_consent() from public, anon;

create trigger drop_assistant_consent
  after delete on public.campaign_members
  for each row execute function private.drop_assistant_consent();

/*
 * Owners and co-owners switch the assistant on or off. Switching it off
 * removes every agreement, so switching it on again asks everyone anew.
 */
create or replace function public.set_campaign_assistant(p_campaign_id uuid, p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_was boolean;
begin
  if not private.has_campaign_role(p_campaign_id, array['owner', 'co_owner']) then
    raise exception 'Only owners and co-owners switch the assistant' using errcode = '42501';
  end if;
  v_was := private.assistant_enabled(p_campaign_id);
  if v_was = p_enabled then
    return p_enabled;
  end if;
  update public.campaigns c
     set module_settings = coalesce(c.module_settings, '{}'::jsonb) || jsonb_build_object('assistant', jsonb_build_object('enabled', p_enabled))
   where c.id = p_campaign_id;
  if not p_enabled then
    delete from public.campaign_assistant_consents a where a.campaign_id = p_campaign_id;
  end if;
  perform private.write_campaign_log(p_campaign_id, 'membership', case when p_enabled then 'assistant.enabled' else 'assistant.disabled' end);
  return p_enabled;
end;
$$;

revoke all on function public.set_campaign_assistant(uuid, boolean) from public, anon;
grant execute on function public.set_campaign_assistant(uuid, boolean) to authenticated;

alter table public.campaign_logs drop constraint campaign_logs_event_check;
alter table public.campaign_logs add constraint campaign_logs_event_check check (event in (
  'character.submitted', 'character.left', 'character.sheet_changed', 'character.story_changed', 'character.card_changed',
  'character.deactivated', 'character.reactivated', 'character.handed_over',
  'approval.granted',
  'proposal.sent', 'proposal.answered',
  'advancement.requested',
  'member.joined', 'member.role_changed', 'member.left',
  'party.requested', 'party.accepted', 'party.left',
  'party.deactivated', 'party.reactivated',
  'party.leader_appointed', 'party.leader_elected', 'party.leader_removed',
  'party.deputy_appointed', 'party.deputy_removed',
  'inventory.dm_changed', 'inventory.exchanged', 'inventory.used', 'inventory.undone',
  'inventory.party_changed', 'inventory.deposited', 'inventory.withdrawal_requested',
  'inventory.withdrawal_decided', 'inventory.leader_distributed',
  'inventory.trade_offered', 'inventory.trade_accepted', 'inventory.trade_declined',
  'inventory.transfer_confirmed', 'inventory.transfer_declined',
  'npc.created', 'npc.deleted', 'npc.revealed', 'npc.hidden', 'npc.assigned', 'npc.unassigned',
  'wiki.created', 'wiki.changed', 'wiki.deleted', 'wiki.commented',
  'encounter.started', 'encounter.ended',
  'journal.created', 'journal.commented',
  'item.repaired', 'item.repair_requested',
  'quest.offered', 'quest.accepted', 'quest.completed', 'quest.failed', 'quest.abandoned', 'quest.acceptance_withdrawn',
  'shop.requested', 'shop.booked', 'shop.declined', 'shop.undone', 'shop.moved',
  'assistant.enabled', 'assistant.disabled', 'assistant.consented', 'assistant.withdrawn'
));
