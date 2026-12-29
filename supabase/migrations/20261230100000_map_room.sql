-- ==============================================================================
-- Room for maps: 100 MB per campaign instead of 200 (decision of 2026-12-29).
--
-- * A campaign that already holds more keeps everything. Only the files of new
--   maps are refused (PT413, detail campaign_maps); looking and deleting go on.
-- * Files of a map or a group's view that is stored already have room up to
--   twice the limit: "Done" on a changed drawing stores the new picture before
--   the old one goes, and fog is lifted with new pictures while people play.
-- * Drawings are edited in rows, not in files. Their rows count like before,
--   but are refused only from twice the limit on, so a campaign above the new
--   limit keeps editing what it has and the room still has an end.
-- * A row that is written again counts only with what it gains or loses, so
--   smaller ones always have room.
-- The release before this one runs with it unchanged ([DB-11]).
-- ==============================================================================

alter table public.plan_limits alter column campaign_map_bytes set default 104857600;
update public.plan_limits set campaign_map_bytes = 104857600 where campaign_map_bytes > 104857600;

-- As charge_maps in 20261224230000_maps.sql, with the limit as a parameter
create function private.charge_map_room(p_campaign_id uuid, p_delta bigint, p_limit bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_used bigint;
begin
  if p_campaign_id is null or p_delta = 0 then
    return;
  end if;

  if p_delta < 0 then
    -- No row is created (e.g. while a campaign is deleted)
    update public.campaign_map_usage u
    set bytes = greatest(0, u.bytes + p_delta), updated_at = now()
    where u.campaign_id = p_campaign_id;
    return;
  end if;

  -- The row lock serializes uploads of the same campaign
  insert into public.campaign_map_usage as u (campaign_id, bytes)
  values (p_campaign_id, p_delta)
  on conflict (campaign_id) do update set bytes = u.bytes + excluded.bytes, updated_at = now()
  returning u.bytes into v_used;

  if coalesce(current_setting('campaign_realms.skip_quota_check', true), '') <> 'on' and v_used > p_limit then
    raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'campaign_maps';
  end if;
end;
$$;
revoke all on function private.charge_map_room(uuid, bigint, bigint) from public;

-- What a file may fill: a new map up to the limit, a stored map or view of a group up to twice as much
create function private.map_file_limit(p_campaign_id uuid, p_content_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select (private.current_plan_limits()).campaign_map_bytes * case
    when exists (
      select 1 from public.campaign_content c
      where c.id = p_content_id and c.campaign_id = p_campaign_id and c.kind in ('map', 'map_view')
    ) then 2 else 1 end;
$$;
revoke all on function private.map_file_limit(uuid, uuid) from public;

-- As in 20261224230000_maps.sql, with the limit of each file
create or replace function private.enforce_media_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Give back first, so a file that moves or changes its size never counts twice
  if tg_op <> 'INSERT' then
    if old.bucket_id = 'campaign-maps' then
      perform private.charge_map_room(old.subject_id, -old.byte_size, 0);
    elsif tg_op = 'DELETE' or old.subject_type <> new.subject_type or old.subject_id <> new.subject_id then
      perform private.charge_storage(old.subject_type, old.subject_id, 0, -old.byte_size, 0);
    end if;
  end if;
  if tg_op <> 'DELETE' then
    if new.bucket_id = 'campaign-maps' then
      perform private.charge_map_room(new.subject_id, new.byte_size, private.map_file_limit(new.subject_id, new.content_id));
    elsif tg_op = 'UPDATE' and new.subject_type = old.subject_type and new.subject_id = old.subject_id then
      perform private.charge_storage(new.subject_type, new.subject_id, 0, new.byte_size - old.byte_size, 0);
    else
      perform private.charge_storage(new.subject_type, new.subject_id, 0, new.byte_size, 0);
    end if;
  end if;
  return null;
end;
$$;
revoke all on function private.enforce_media_quota() from public;

-- Rows of drawings, fog and figures: up to twice the limit
create or replace function private.charge_map_rows()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit bigint := 2 * (private.current_plan_limits()).campaign_map_bytes;
  v_old bigint := case when tg_op <> 'INSERT' then octet_length(old.iv) + octet_length(old.ciphertext) else 0 end;
  v_new bigint := case when tg_op <> 'DELETE' then octet_length(new.iv) + octet_length(new.ciphertext) else 0 end;
begin
  if tg_op = 'UPDATE' and new.campaign_id = old.campaign_id then
    perform private.charge_map_room(new.campaign_id, v_new - v_old, v_limit);
    return null;
  end if;
  if tg_op <> 'INSERT' then
    perform private.charge_map_room(old.campaign_id, -v_old, v_limit);
  end if;
  if tg_op <> 'DELETE' then
    perform private.charge_map_room(new.campaign_id, v_new, v_limit);
  end if;
  return null;
end;
$$;
revoke all on function private.charge_map_rows() from public;

-- Only the two triggers above called it
drop function private.charge_maps(uuid, bigint);
