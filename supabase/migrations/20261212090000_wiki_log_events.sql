-- Wiki events in the campaign log (phase D2).
--
-- - New category 'wiki' with the events wiki.created, wiki.changed,
--   wiki.deleted and wiki.commented.
-- - campaign_logs.content_id names the wiki entry (plaintext id, like
--   character_id) so the log links to it; titles stay encrypted and are
--   resolved in the browser. Deleted entries and comments carry no id (a
--   comment's entry is only inside its ciphertext).
-- - Visibility is unchanged: DM roles read every entry, other members only
--   what they did themselves, so DM-only entries never show up for players.
-- - Re-keying (key version rises) is not a change; secret passages
--   (wiki_fragment) are not logged on their own.

alter table public.campaign_logs
  add column content_id uuid null references public.campaign_content(id) on delete set null;

create index idx_campaign_logs_content on public.campaign_logs (content_id) where content_id is not null;

alter table public.campaign_logs drop constraint campaign_logs_category_check;
alter table public.campaign_logs add constraint campaign_logs_category_check
  check (category in ('character', 'approval', 'proposal', 'advancement', 'membership', 'party', 'inventory', 'npc', 'wiki'));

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
  'inventory.dm_changed', 'inventory.exchanged',
  'inventory.party_changed', 'inventory.deposited', 'inventory.withdrawal_requested',
  'inventory.withdrawal_decided', 'inventory.leader_distributed',
  'npc.created', 'npc.deleted', 'npc.revealed', 'npc.hidden', 'npc.assigned', 'npc.unassigned',
  'wiki.created', 'wiki.changed', 'wiki.deleted', 'wiki.commented'
));

-- The writer gains the content id; saves of the same event by the same actor
-- on the same content within two minutes still merge into one entry
drop function private.write_campaign_log(uuid, text, text, uuid, uuid);

create function private.write_campaign_log(
  p_campaign_id uuid,
  p_category text,
  p_event text,
  p_character_id uuid default null,
  p_subject_user_id uuid default null,
  p_content_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_floor text := private.log_severity_floor(p_event);
  v_id uuid;
begin
  -- A campaign that is being deleted gets no new entries
  if p_campaign_id is null or not exists (select 1 from public.campaigns c where c.id = p_campaign_id) then
    return;
  end if;

  select l.id into v_id
  from public.campaign_logs l
  where l.campaign_id = p_campaign_id
    and l.event = p_event
    and l.actor_id is not distinct from v_actor
    and l.character_id is not distinct from p_character_id
    and l.subject_user_id is not distinct from p_subject_user_id
    and l.content_id is not distinct from p_content_id
    and l.created_at > now() - interval '2 minutes'
  order by l.created_at desc
  limit 1
  for update;

  if v_id is not null then
    update public.campaign_logs
       set created_at = now(), severity = v_floor, key_version = null, iv = null, encrypted_details = null
     where id = v_id;
  else
    insert into public.campaign_logs (campaign_id, actor_id, subject_user_id, character_id, content_id, category, severity, event)
    values (p_campaign_id, v_actor, p_subject_user_id, p_character_id, p_content_id, p_category, v_floor, p_event);
  end if;
end;
$$;

revoke all on function private.write_campaign_log(uuid, text, text, uuid, uuid, uuid) from public;

create or replace function private.log_wiki_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.kind = 'wiki' then
      perform private.write_campaign_log(new.campaign_id, 'wiki', 'wiki.created', null, null, new.id);
    elsif new.kind = 'wiki_comment' then
      perform private.write_campaign_log(new.campaign_id, 'wiki', 'wiki.commented');
    end if;
  elsif tg_op = 'UPDATE' then
    if new.kind = 'wiki' and new.key_version = old.key_version and new.ciphertext is distinct from old.ciphertext then
      perform private.write_campaign_log(new.campaign_id, 'wiki', 'wiki.changed', null, null, new.id);
    end if;
  elsif old.kind = 'wiki' then
    perform private.write_campaign_log(old.campaign_id, 'wiki', 'wiki.deleted');
  end if;
  return null;
end;
$$;

revoke all on function private.log_wiki_change() from public;

create trigger log_wiki_change
  after insert or update or delete on public.campaign_content
  for each row execute function private.log_wiki_change();
