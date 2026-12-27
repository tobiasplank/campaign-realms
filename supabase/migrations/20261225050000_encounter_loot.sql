-- The loot of a fight is handed out once (documentation/rules/inventory.md and
-- encounters.md): whether that happened stood only in the browser that did it,
-- so a second device could hand it out again without knowing.
--
-- - campaign_encounter_loot: the latest distribution of an ended fight and its
--   time. Only DM roles read it; it goes with its fight. Who did it is not
--   stored here.
-- - distribute_encounter_loot records the entries and that row in one step. The
--   caller names the distribution it knew of when it began: when another one
--   came in between, nothing is recorded (loot_distributed). Handing out more
--   on purpose stays possible, knowing the latest one. The same distribution
--   sent twice, after a lost answer, counts once.
--
-- Additive for the release before: it goes on with record_inventory_changes.

create table public.campaign_encounter_loot (
  encounter_id    uuid primary key references public.campaign_encounters(id) on delete cascade,
  campaign_id     uuid not null references public.campaigns(id) on delete cascade,
  distribution_id uuid not null,
  distributed_at  timestamptz not null default now()
);

comment on table public.campaign_encounter_loot is
  'The latest distribution of the loot and Experience Points of an ended fight; written only by distribute_encounter_loot, read only by DM roles.';

create index idx_campaign_encounter_loot_campaign on public.campaign_encounter_loot (campaign_id);

alter table public.campaign_encounter_loot enable row level security;
revoke all on public.campaign_encounter_loot from anon, authenticated;
grant select on public.campaign_encounter_loot to authenticated;

create policy "DM roles read whether the loot of a fight was handed out"
  on public.campaign_encounter_loot
  for select
  to authenticated
  using (private.is_campaign_dm(campaign_id));

create trigger broadcast_change
  after insert or update on public.campaign_encounter_loot
  for each row execute function private.broadcast_change();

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

  select l.distribution_id into v_last from public.campaign_encounter_loot l where l.encounter_id = p_encounter_id;
  if v_last = p_distribution_id then
    return false;
  end if;
  if v_last is distinct from p_known then
    raise exception 'The loot of this fight was handed out meanwhile' using errcode = '40001', detail = 'loot_distributed';
  end if;

  if jsonb_array_length(p_entries) > 0 then
    perform public.record_inventory_changes(p_campaign_id, p_entries, p_distribution_id);
  end if;
  insert into public.campaign_encounter_loot (encounter_id, campaign_id, distribution_id)
  values (p_encounter_id, p_campaign_id, p_distribution_id)
  on conflict (encounter_id) do update set distribution_id = excluded.distribution_id, distributed_at = now();
  return true;
end;
$$;
revoke all on function public.distribute_encounter_loot(uuid, uuid, uuid, uuid, jsonb) from public, anon;
grant execute on function public.distribute_encounter_loot(uuid, uuid, uuid, uuid, jsonb) to authenticated;
