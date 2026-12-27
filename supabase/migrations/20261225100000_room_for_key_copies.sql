-- ==============================================================================
-- Key copies don't depend on a campaign's storage
--
-- A campaign key costs one small row per member. These rows counted towards the text
-- storage of the campaign, so in a full one members could not be given theirs.
--   1. Copies no longer count towards the storage. Each has a fixed size (check
--      constraint), goes to members of the campaign only (policy), and there is one
--      usable copy per member, key and version.
--   2. Each member keeps the newest 200 copies per key, as many as the server hands
--      out. An older one goes when the next arrives, but only while another member
--      still holds that version: the last copy of a version stays (20261225060000), and
--      the current version always does. So a new key always finds room.
-- Needs 20261225060000. The release before runs on: it writes the same rows.
-- ==============================================================================

begin;

-- In the order a key change takes them, so the two wait for each other instead of locking up.
-- No copy comes or goes between giving back what is counted and the end of the counting.
lock table public.campaign_members in share row exclusive mode;
lock table public.campaigns in share row exclusive mode;
lock table public.campaign_keys in share row exclusive mode;

-- 1. No longer counted ---------------------------------------------------------------
drop trigger enforce_storage_quota on public.campaign_keys;

update public.storage_usage u
   set text_bytes = greatest(0, u.text_bytes - k.bytes),
       row_count = greatest(0, u.row_count - k.copies),
       updated_at = now()
  from (
    select c.campaign_id, sum(octet_length(c.wrapped_key) + private.row_overhead_bytes()) as bytes, count(*)::integer as copies
      from public.campaign_keys c
     group by c.campaign_id
  ) k
 where u.subject_type = 'campaign' and u.subject_id = k.campaign_id;

-- 2. The newest copies ------------------------------------------------------------------
-- As many as GET /api/campaigns/<id>/keys hands out per key (OLDER_KEYS_MAX)
create function private.max_campaign_key_copies()
returns integer
language sql
immutable
set search_path = ''
as $$ select 200 $$;
revoke all on function private.max_campaign_key_copies() from public, anon, authenticated;

create function private.drop_old_campaign_key_copies()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.campaign_keys k
       where k.campaign_id = new.campaign_id and k.user_id = new.user_id and k.key_kind = new.key_kind) <= private.max_campaign_key_copies() then
    return null;
  end if;
  -- Two members dropping theirs at once must see each other, or both take the last copy of a
  -- version along. Not "for update": the row this trigger runs for already holds a key share lock.
  perform 1 from public.campaigns c where c.id = new.campaign_id for no key update;
  delete from public.campaign_keys k
   using (
     select o.id, row_number() over (order by o.key_version desc, o.broken_at desc nulls first, o.id desc) as place
       from public.campaign_keys o
      where o.campaign_id = new.campaign_id and o.user_id = new.user_id and o.key_kind = new.key_kind
   ) own, public.campaigns c
   where k.id = own.id
     and own.place > private.max_campaign_key_copies()
     and c.id = k.campaign_id
     and k.key_version < case k.key_kind when 'dm' then c.dm_key_version else c.campaign_key_version end
     and private.campaign_key_version_held(k.campaign_id, k.key_kind, k.key_version, k.user_id);
  return null;
end;
$$;
revoke all on function private.drop_old_campaign_key_copies() from public, anon, authenticated;

create trigger drop_old_campaign_key_copies
  after insert on public.campaign_keys
  for each row execute function private.drop_old_campaign_key_copies();

commit;
