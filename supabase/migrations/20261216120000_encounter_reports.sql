-- Reports of ended fights (plan documentation/20261215_plan_session_one_feedback.md,
-- S1b): the ending DM's browser stores what everyone may read about a fight as
-- campaign content of kind 'encounter_report' (sealed with the campaign key,
-- visibility 'party'). The report's id is the encounter's id, so each fight has
-- at most one report and DM browsers that write it at the same time can't
-- duplicate it. The quota, size tiers and RLS of campaign_content apply as
-- they are (DM roles insert).
--
-- How many reports a campaign keeps is a module option
-- (campaigns.module_settings.encounters.history: a number of fights, absent
-- for all). Kind and creation time are plaintext, so the database prunes the
-- oldest reports without reading any of them.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world', 'calendar', 'plan_folder', 'plan_entry', 'item_conditions', 'quest', 'quest_secret',
  'shop', 'shop_secret', 'quest_veil', 'text_fragment', 'quest_settings', 'world_secret', 'language', 'encounter_report'
));

-- A report belongs to an ended fight of its own campaign and is readable by every member
create or replace function private.check_encounter_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.visibility <> 'party' then
    raise exception 'Fight reports are for every member' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.campaign_encounters e
     where e.id = new.id
       and e.campaign_id = new.campaign_id
       and e.status = 'ended'
  ) then
    raise exception 'A fight report needs an ended fight of the campaign' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.check_encounter_report() from public, anon, authenticated;

create trigger check_encounter_report
  before insert or update on public.campaign_content
  for each row
  when (new.kind = 'encounter_report')
  execute function private.check_encounter_report();

-- Keeps the newest reports the campaign wants; the module option names how many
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
end;
$$;
revoke all on function private.prune_encounter_reports(uuid) from public, anon, authenticated;

create or replace function private.prune_encounter_reports_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.prune_encounter_reports(new.campaign_id);
  return null;
end;
$$;
revoke all on function private.prune_encounter_reports_after_insert() from public, anon, authenticated;

create trigger prune_encounter_reports
  after insert on public.campaign_content
  for each row
  when (new.kind = 'encounter_report')
  execute function private.prune_encounter_reports_after_insert();

-- A smaller number takes effect at once, not only with the next report
create or replace function private.prune_encounter_reports_after_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (new.module_settings -> 'encounters' -> 'history') is distinct from (old.module_settings -> 'encounters' -> 'history') then
    perform private.prune_encounter_reports(new.id);
  end if;
  return null;
end;
$$;
revoke all on function private.prune_encounter_reports_after_settings() from public, anon, authenticated;

create trigger prune_encounter_reports_on_settings
  after update of module_settings on public.campaigns
  for each row
  execute function private.prune_encounter_reports_after_settings();
