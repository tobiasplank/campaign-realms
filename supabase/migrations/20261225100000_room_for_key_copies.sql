-- ==============================================================================
-- Key copies don't depend on a campaign's storage
--
-- A campaign key costs one small row per member. These rows counted towards the text
-- storage of the campaign, so in a full one members could not be given theirs.
--   1. Copies no longer count towards the storage. They have a limit of their own:
--      a fixed size (check constraint), for members of the campaign only (policy), one
--      per member, key and version, and at most a fixed number per campaign.
--   2. A key is replaced only when that number leaves room for the copies of everyone
--      who may hold it. Otherwise nothing changes: the replacement stays due and all
--      members keep the key they have.
-- The release before runs on: it writes the same rows.
-- ==============================================================================

begin;

-- 1. A limit of their own ----------------------------------------------------------
create function private.max_campaign_key_copies()
returns integer
language sql
immutable
set search_path = ''
as $$ select 1000 $$;
revoke all on function private.max_campaign_key_copies() from public, anon, authenticated;

create function private.limit_campaign_key_copies()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.campaign_keys k where k.campaign_id = new.campaign_id) > private.max_campaign_key_copies() then
    raise exception 'Too many key copies in this campaign' using errcode = '54000', detail = 'key_copies';
  end if;
  return null;
end;
$$;
revoke all on function private.limit_campaign_key_copies() from public, anon, authenticated;

-- No copy comes or goes between giving back what is counted and the end of the counting
lock table public.campaign_keys in share row exclusive mode;

drop trigger enforce_storage_quota on public.campaign_keys;

create trigger limit_campaign_key_copies
  after insert on public.campaign_keys
  for each row execute function private.limit_campaign_key_copies();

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

-- 2. A new key only with room for everyone ------------------------------------------
create function private.leave_room_for_key_copies()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_missing integer;
begin
  if new.campaign_key_version = old.campaign_key_version and new.dm_key_version = old.dm_key_version then
    return null;
  end if;
  -- Every copy of the current keys that is still to be written, the caller's own included
  select count(*) into v_missing
    from public.campaign_members m
    cross join (values ('campaign', new.campaign_key_version), ('dm', new.dm_key_version)) as k(kind, version)
   where m.campaign_id = new.id
     and k.version > 0
     and (k.kind = 'campaign' or m.role = 'dm')
     and not exists (
       select 1 from public.campaign_keys c
        where c.campaign_id = new.id and c.user_id = m.user_id and c.key_kind = k.kind and c.key_version = k.version
     );
  if (select count(*) from public.campaign_keys c where c.campaign_id = new.id) + v_missing > private.max_campaign_key_copies() then
    raise exception 'No room for the key copies of all members' using errcode = '54000', detail = 'key_copies';
  end if;
  return null;
end;
$$;
revoke all on function private.leave_room_for_key_copies() from public, anon, authenticated;

create trigger leave_room_for_key_copies
  after update of campaign_key_version, dm_key_version on public.campaigns
  for each row execute function private.leave_room_for_key_copies();

commit;
