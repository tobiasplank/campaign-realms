-- New campaign content per member and minute (audit
-- documentation/20261215_audit_mcp_server.md, finding F6): changes are
-- limited per row (one per second) and storage by the quota, but new rows
-- were not, so a looping client could add rows until the campaign's quota
-- is full. At most 240 new rows per member and campaign within one minute;
-- bulk work of the app (codex import into the register, material pack,
-- copies) stays well below and retries when it meets the limit.

create or replace function private.limit_campaign_content_inserts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  -- Server work with the service role has no user and is not limited
  if v_user is null then
    return new;
  end if;
  if (
    select count(*) from public.campaign_content c
     where c.campaign_id = new.campaign_id
       and c.creator_id = v_user
       and c.created_at > now() - interval '1 minute'
  ) >= 240 then
    raise exception 'rate_limited' using errcode = 'PT429', detail = 'campaign_content_inserts';
  end if;
  return new;
end;
$$;
revoke execute on function private.limit_campaign_content_inserts() from public;

create trigger limit_campaign_content_inserts
  before insert on public.campaign_content
  for each row execute function private.limit_campaign_content_inserts();

create index if not exists idx_campaign_content_creator_time
  on public.campaign_content (campaign_id, creator_id, created_at);
