-- Keeps the id of a fight free for its report (plan
-- 20261221_plan_next_stage/05_pursuits_and_factions.md; reports:
-- 20261216120000_encounter_reports.sql).
--
-- A fight report carries the id of its encounter, and members choose the ids
-- of what they write: whoever stored a comment under the id of a fight kept
-- its report from ever being stored. Ids are unique over all campaigns, so
-- the check looks at every campaign's fights, not only at those of the row's.
--
-- Runs after the row passed RLS and answers like an id that is in use, so
-- nobody learns from it that a fight exists (Postgres leaves out the detail of
-- a taken key on tables with RLS). Rows already stored stay as they
-- are and can still be saved. Additive for the release before.

create or replace function private.keep_encounter_ids_free()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.id = old.id and new.kind = old.kind then
    return null;
  end if;
  if exists (select 1 from public.campaign_encounters e where e.id = new.id) then
    raise exception 'duplicate key value violates unique constraint "campaign_content_pkey"'
      using errcode = '23505',
            schema = 'public', table = 'campaign_content', constraint = 'campaign_content_pkey';
  end if;
  return null;
end;
$$;
revoke all on function private.keep_encounter_ids_free() from public, anon, authenticated;

create trigger keep_encounter_ids_free
  after insert or update of id, kind on public.campaign_content
  for each row
  when (new.kind <> 'encounter_report')
  execute function private.keep_encounter_ids_free();
