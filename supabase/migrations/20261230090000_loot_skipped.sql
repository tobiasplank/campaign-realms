-- A DM role may skip handing out the loot of an ended fight: it was given by
-- hand, or there is nothing to give (documentation/rules/encounters.md). The
-- fight then counts as settled and is no longer shown as open.
--
-- - campaign_encounter_loot.skipped: the row says "skipped" instead of naming a
--   distribution; its distribution_id then belongs to no entries.
-- - skip_encounter_loot marks the fight. A distribution always wins: loot that
--   was handed out can't be skipped any more.
-- - distribute_encounter_loot hands out skipped loot as if nothing had happened
--   yet, whatever the caller knew.
--
-- Both functions hold the fight's own row first, so of two devices the second
-- waits and then sees what the first left: a fight is never handed out twice,
-- and never shown as skipped once something was handed out.
--
-- Additive for the release before: it reads the row as before and calls
-- distribute_encounter_loot with the same arguments.

alter table public.campaign_encounter_loot add column skipped boolean not null default false;

comment on table public.campaign_encounter_loot is
  'The latest distribution of the loot and Experience Points of an ended fight, or that a DM role skipped it; written only by distribute_encounter_loot and skip_encounter_loot, read only by DM roles.';
comment on column public.campaign_encounter_loot.skipped is
  'Nothing was handed out and nobody is asked for it any more; distribution_id then names no entries and distributed_at is the time of skipping.';

-- Returns false when it was skipped already.
create function public.skip_encounter_loot(p_campaign_id uuid, p_encounter_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_skipped boolean;
begin
  if not private.is_campaign_dm(p_campaign_id) then
    raise exception 'Only DM roles skip the loot of a fight' using errcode = '42501';
  end if;
  -- Held first, as in distribute_encounter_loot
  perform 1 from public.campaign_encounters e
    where e.id = p_encounter_id and e.campaign_id = p_campaign_id and e.status = 'ended'
      for update;
  if not found then
    raise exception 'No ended fight of this campaign' using errcode = 'P0002', detail = 'encounter_not_found';
  end if;

  select l.skipped into v_skipped from public.campaign_encounter_loot l where l.encounter_id = p_encounter_id;
  if v_skipped then
    return false;
  end if;
  if v_skipped is not null then
    raise exception 'The loot of this fight was handed out meanwhile' using errcode = '40001', detail = 'loot_distributed';
  end if;

  insert into public.campaign_encounter_loot (encounter_id, campaign_id, distribution_id, skipped)
  values (p_encounter_id, p_campaign_id, private.uuid_v7(), true);
  return true;
end;
$$;
revoke all on function public.skip_encounter_loot(uuid, uuid) from public, anon;
grant execute on function public.skip_encounter_loot(uuid, uuid) to authenticated;

-- p_known: the distribution the caller saw last, null when there was none.
-- p_entries may be empty: a fight that gave Experience Points alone.
-- Returns false when this distribution is recorded already.
create or replace function public.distribute_encounter_loot(
  p_campaign_id uuid,
  p_encounter_id uuid,
  p_distribution_id uuid,
  p_known uuid default null,
  p_entries jsonb default '[]'
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last uuid;
  v_skipped boolean;
begin
  if not private.is_campaign_dm(p_campaign_id) then
    raise exception 'Only DM roles hand out the loot of a fight' using errcode = '42501';
  end if;
  if p_distribution_id is null or p_distribution_id = p_known or jsonb_typeof(p_entries) is distinct from 'array' then
    raise exception 'Malformed distribution' using errcode = '22023';
  end if;
  -- Held first: a second device waits here and then sees what the first left
  perform 1 from public.campaign_encounters e
    where e.id = p_encounter_id and e.campaign_id = p_campaign_id and e.status = 'ended'
      for update;
  if not found then
    raise exception 'No ended fight of this campaign' using errcode = 'P0002', detail = 'encounter_not_found';
  end if;

  select l.distribution_id, l.skipped into v_last, v_skipped from public.campaign_encounter_loot l where l.encounter_id = p_encounter_id;
  -- Skipped loot was never handed out: whoever hands it out after all is the first
  if v_skipped is not true then
    if v_last = p_distribution_id then
      return false;
    end if;
    if v_last is distinct from p_known then
      raise exception 'The loot of this fight was handed out meanwhile' using errcode = '40001', detail = 'loot_distributed';
    end if;
  end if;

  if jsonb_array_length(p_entries) > 0 then
    perform public.record_inventory_changes(p_campaign_id, p_entries, p_distribution_id);
  end if;
  insert into public.campaign_encounter_loot (encounter_id, campaign_id, distribution_id)
  values (p_encounter_id, p_campaign_id, p_distribution_id)
  on conflict (encounter_id) do update set distribution_id = excluded.distribution_id, distributed_at = now(), skipped = false;
  return true;
end;
$$;
revoke all on function public.distribute_encounter_loot(uuid, uuid, uuid, uuid, jsonb) from public, anon;
grant execute on function public.distribute_encounter_loot(uuid, uuid, uuid, uuid, jsonb) to authenticated;
