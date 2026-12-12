-- Cascaded deletes (a character leaving its parties, a campaign dropping its
-- NPCs) fire log triggers after the referenced row is already gone. Writing
-- that id would violate the foreign key and abort the whole delete, so the
-- log keeps the event and drops references to rows that no longer exist.
create or replace function private.write_campaign_log(
  p_campaign_id uuid,
  p_category text,
  p_event text,
  p_character_id uuid default null,
  p_subject_user_id uuid default null,
  p_content_id uuid default null,
  p_encounter_id uuid default null
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_floor text := private.log_severity_floor(p_event);
  v_id uuid;
begin
  -- A campaign that is being deleted gets no new entries
  if p_campaign_id is null or not exists (select 1 from public.campaigns c where c.id = p_campaign_id) then
    return;
  end if;

  if p_character_id is not null and not exists (select 1 from public.characters c where c.id = p_character_id) then
    p_character_id := null;
  end if;
  if p_content_id is not null and not exists (select 1 from public.campaign_content c where c.id = p_content_id) then
    p_content_id := null;
  end if;
  if p_encounter_id is not null and not exists (select 1 from public.campaign_encounters e where e.id = p_encounter_id) then
    p_encounter_id := null;
  end if;
  if v_actor is not null and not exists (select 1 from public.profiles p where p.id = v_actor) then
    v_actor := null;
  end if;
  if p_subject_user_id is not null and not exists (select 1 from public.profiles p where p.id = p_subject_user_id) then
    p_subject_user_id := null;
  end if;

  select l.id into v_id
  from public.campaign_logs l
  where l.campaign_id = p_campaign_id
    and l.event = p_event
    and l.actor_id is not distinct from v_actor
    and l.character_id is not distinct from p_character_id
    and l.subject_user_id is not distinct from p_subject_user_id
    and l.content_id is not distinct from p_content_id
    and l.encounter_id is not distinct from p_encounter_id
    and l.created_at > now() - interval '2 minutes'
  order by l.created_at desc
  limit 1
  for update;

  if v_id is not null then
    update public.campaign_logs
       set created_at = now(), severity = v_floor, key_version = null, iv = null, encrypted_details = null
     where id = v_id;
  else
    insert into public.campaign_logs (campaign_id, actor_id, subject_user_id, character_id, content_id, encounter_id, category, severity, event)
    values (p_campaign_id, v_actor, p_subject_user_id, p_character_id, p_content_id, p_encounter_id, p_category, v_floor, p_event);
  end if;
end;
$function$;
