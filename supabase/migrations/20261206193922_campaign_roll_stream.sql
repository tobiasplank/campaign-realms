-- Level-up plan, step L4b: dice rolls of a campaign as encrypted messages of
-- type 'roll' (plan 20261206_plan_level_up.md, section 5.3).
--
-- - New messages must use the campaign key version that is current, so every
--   member can read them after a rotation.
-- - Members see new messages live: the change signal ({ table, op, campaign },
--   never row data) goes to the campaign topic. Inserts only: retention and
--   the message cap delete in batches and would flood the topic.

create or replace function private.prepare_campaign_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.created_at := now();
  new.session_id := (
    select s.id from public.campaign_sessions s
    where s.campaign_id = new.campaign_id and s.ended_at is null
  );

  if new.key_version is distinct from (select c.campaign_key_version from public.campaigns c where c.id = new.campaign_id) then
    raise exception 'key_version_conflict' using errcode = '40001', detail = 'key_version_conflict';
  end if;

  if (
    select count(*) from public.campaign_messages m
    where m.sender_id = new.sender_id
      and m.campaign_id = new.campaign_id
      and m.created_at > now() - interval '1 minute'
  ) >= 30 then
    raise exception 'rate_limited' using errcode = 'PT429', detail = 'campaign_messages';
  end if;

  return new;
end;
$$;

revoke all on function private.prepare_campaign_message() from public;

drop trigger if exists broadcast_change on public.campaign_messages;
create trigger broadcast_change
  after insert on public.campaign_messages
  for each row execute function private.broadcast_change();
