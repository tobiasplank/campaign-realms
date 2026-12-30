-- Rows a member can open: what belongs to an entry follows that entry, and
-- what only the settings of a campaign show follows the DM roles. Policies
-- and one check are changed in place, so an older release runs with them too.

-- ------------------------------------------------------------------------------
-- 1. Editors of wiki entries and acceptances of quests: with their entry
-- ------------------------------------------------------------------------------
alter policy wiki_editors_select_members on public.wiki_editors
  using (
    exists (
      select 1 from public.campaign_content c
      where c.id = wiki_editors.content_id
        and private.can_read_campaign_content(c.id, c.campaign_id, c.visibility, c.key_version)
    )
  );

alter policy campaign_quest_acceptances_select on public.campaign_quest_acceptances
  using (
    exists (
      select 1 from public.campaign_content c
      where c.id = campaign_quest_acceptances.quest_id
        and private.can_read_campaign_content(c.id, c.campaign_id, c.visibility, c.key_version)
    )
  );

-- ------------------------------------------------------------------------------
-- 2. Storage of a campaign: for the settings, which only DM roles open
-- ------------------------------------------------------------------------------
alter policy "Users read their own and their campaigns' usage" on public.storage_usage
  using (
    (subject_type = 'user' and subject_id = (select auth.uid()))
    or (subject_type = 'campaign' and private.has_campaign_role(subject_id, array['owner', 'co_owner', 'dm']))
  );

-- As in 20261208090000_campaign_logs_and_storage.sql; new: DM roles
create or replace function public.campaign_storage_breakdown(p_campaign_id uuid)
returns table (module text, text_bytes bigint, row_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm']) then
    raise exception 'Not a DM of the campaign' using errcode = '42501';
  end if;
  return query
    select 'chat'::text, coalesce(sum(private.module_row_bytes('campaign_messages', to_jsonb(m))), 0)::bigint, count(*)
    from public.campaign_messages m where m.campaign_id = p_campaign_id
    union all
    select 'logs'::text, coalesce(sum(private.module_row_bytes('campaign_logs', to_jsonb(l))), 0)::bigint, count(*)
    from public.campaign_logs l where l.campaign_id = p_campaign_id
    union all
    select 'content'::text,
      (select coalesce(sum(private.row_overhead_bytes() + octet_length(c.iv) + octet_length(c.ciphertext) + octet_length(c.signature)), 0) from public.campaign_content c where c.campaign_id = p_campaign_id)::bigint
      + (select coalesce(sum(private.row_overhead_bytes() + octet_length(r.iv) + octet_length(r.ciphertext) + octet_length(r.signature)), 0) from public.campaign_content_revisions r where r.campaign_id = p_campaign_id)::bigint
      + (select coalesce(sum(private.row_overhead_bytes() + octet_length(g.wrapped_key)), 0) from public.campaign_content_key_grants g where g.campaign_id = p_campaign_id)::bigint,
      (select count(*) from public.campaign_content c where c.campaign_id = p_campaign_id)
      + (select count(*) from public.campaign_content_revisions r where r.campaign_id = p_campaign_id);
end;
$$;

-- ------------------------------------------------------------------------------
-- 3. List of files: own ones, and those of a campaign for DM roles. Files
--    themselves are read through can_read_media, which stays as it is.
-- ------------------------------------------------------------------------------
alter policy "Users see media of their own and of their campaigns" on public.media_objects
  using (
    case when bucket_id = 'campaign-maps' then
      private.has_campaign_role(subject_id, array['owner', 'co_owner', 'dm'])
    else
      uploaded_by = (select auth.uid())
      or (subject_type = 'user' and subject_id = (select auth.uid()))
      or (subject_type = 'campaign' and private.has_campaign_role(subject_id, array['owner', 'co_owner', 'dm']))
    end
  );
