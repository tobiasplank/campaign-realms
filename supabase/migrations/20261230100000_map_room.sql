-- ==============================================================================
-- Room for maps: 100 MB per campaign instead of 200 (decision of 2026-12-29).
--
-- * A campaign that already holds more keeps everything. Only new files are
--   refused (PT413, detail campaign_maps); looking, deleting and all edits
--   that store no file go on.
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

-- Files: up to the limit
create or replace function private.charge_maps(p_campaign_id uuid, p_delta bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.charge_map_room(p_campaign_id, p_delta, (private.current_plan_limits()).campaign_map_bytes);
$$;
revoke all on function private.charge_maps(uuid, bigint) from public;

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
