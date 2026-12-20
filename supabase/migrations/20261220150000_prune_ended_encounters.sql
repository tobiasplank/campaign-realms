-- Fight history keeps what the campaign wants, and only that (plan
-- documentation/20261219_plan_ui_feedback_round.md, P8.3 follow-up): until now
-- the module option pruned only the reports, so the ended fights stayed with
-- their encrypted events and the history listed them as empty fights without
-- a title. Now the fights beyond the kept number go too (their events cascade
-- and give their bytes back to the campaign quota; log entries keep their
-- text and lose only the link, on delete set null).
--
-- Fights that ended within the last 12 hours stay whatever the option says:
-- the end screen and the loot distribution of the fight that just ended read
-- them (ENDED_SHOWN_HOURS in src/pages/api/campaigns/[id]/encounters.ts). They
-- go with the next prune, which also runs whenever a fight ends.

create or replace function private.prune_encounter_reports(p_campaign_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_setting jsonb;
  v_keep integer;
begin
  select c.module_settings -> 'encounters' -> 'history' into v_setting
    from public.campaigns c
   where c.id = p_campaign_id;
  if v_setting is null or jsonb_typeof(v_setting) <> 'number' then
    return;
  end if;
  v_keep := greatest(0, least(1000, (v_setting #>> '{}')::numeric::integer));

  delete from public.campaign_content c
   where c.campaign_id = p_campaign_id
     and c.kind = 'encounter_report'
     and c.id not in (
       select r.id from public.campaign_content r
        where r.campaign_id = p_campaign_id
          and r.kind = 'encounter_report'
        order by r.created_at desc, r.id desc
        limit v_keep
     );

  delete from public.campaign_encounters e
   where e.campaign_id = p_campaign_id
     and e.status = 'ended'
     and e.ended_at < now() - interval '12 hours'
     and e.id not in (
       select k.id from public.campaign_encounters k
        where k.campaign_id = p_campaign_id
          and k.status = 'ended'
        order by k.ended_at desc, k.id desc
        limit v_keep
     );
  -- A report whose fight is gone can't be opened any more
  delete from public.campaign_content c
   where c.campaign_id = p_campaign_id
     and c.kind = 'encounter_report'
     and not exists (select 1 from public.campaign_encounters e where e.id = c.id);
end;
$$;
revoke all on function private.prune_encounter_reports(uuid) from public, anon, authenticated;

-- Each ended fight prunes the older ones, also while no reports are written (history 0)
create or replace function private.prune_encounters_after_end()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'ended' and old.status is distinct from 'ended' then
    perform private.prune_encounter_reports(new.campaign_id);
  end if;
  return null;
end;
$$;
revoke all on function private.prune_encounters_after_end() from public, anon, authenticated;

create trigger prune_encounters_after_end
  after update of status on public.campaign_encounters
  for each row
  execute function private.prune_encounters_after_end();

-- Campaigns that already chose a number lose their leftovers now
do $$
declare
  v_campaign uuid;
begin
  for v_campaign in
    select c.id from public.campaigns c
     where jsonb_typeof(c.module_settings -> 'encounters' -> 'history') = 'number'
  loop
    perform private.prune_encounter_reports(v_campaign);
  end loop;
end;
$$;
