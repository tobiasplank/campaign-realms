-- Bounds in the database for what members write directly (audit report
-- documentation/20261222_audit_2a_report.md, repair package R1: A2-A2-1,
-- A2-A2-2, A2-A2-5). The routes checked all of this already; a direct write
-- through the database API did not.
--
-- For the release before: it writes these tables with the service role and
-- within the same limits, so it keeps working.

-- Rows from before these limits never stop the deploy. Pictures of sign-in
-- providers (filled at registration until 20261220090000) can't be shown
-- since the Content Security Policy allows only our own origin, so they go;
-- covers stored with their storage address get the address views turn it
-- into anyway, and what is no cover of ours falls back to the painted banner.
update public.profiles set avatar_url = null
 where avatar_url !~ ('^/api/assets/user-avatars/' || id::text || '/[A-Za-z0-9._-]{1,100}$');
update public.profiles set display_name = left(display_name, 32) where char_length(display_name) > 32;
update public.campaigns
   set thumbnail_url = regexp_replace(thumbnail_url, '^.*storage/v1/object/(?:public|authenticated|sign)/campaign-thumbnails/([^?]+).*$', '/api/assets/campaign-thumbnails/\1')
 where thumbnail_url ~ 'storage/v1/object/(public|authenticated|sign)/campaign-thumbnails/';
update public.campaigns set thumbnail_url = null
 where thumbnail_url !~ '^(/api/assets/campaign-thumbnails/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}|/art/banner-[a-z]{1,40}\.webp)$';

-- Names are shown to fellow members and go into mails; the picture is only
-- ever one of the member's own uploads. The empty display name of a sign-in
-- provider stays allowed (views fall back to the user name), otherwise the
-- registration would fail on it.
alter table public.profiles
  add constraint profiles_username_format check (username ~ '^[A-Za-z0-9_-]{3,24}$') not valid,
  add constraint profiles_display_name_length check (char_length(display_name) <= 32),
  add constraint profiles_avatar_url_own check (
    avatar_url ~ ('^/api/assets/user-avatars/' || id::text || '/[A-Za-z0-9._-]{1,100}$')
  );

-- Languages and cover are shown to people who only hold an invite.
alter table public.campaigns
  add constraint campaigns_languages_valid check (
    array_position(languages, null) is null and array_to_string(languages, ',') ~ '^[a-z]{2}(,[a-z]{2}){0,9}$'
  ) not valid,
  add constraint campaigns_modules_object check (jsonb_typeof(modules) = 'object' and octet_length(modules::text) <= 2048) not valid,
  add constraint campaigns_thumbnail_url_valid check (
    thumbnail_url ~ '^(/api/assets/campaign-thumbnails/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}|/art/banner-[a-z]{1,40}\.webp)$'
  );

-- User names, languages and modules are never repaired by guessing: the limits
-- hold for every write from now on, and for the stored rows as well unless
-- one of them breaks them.
do $$
declare
  v_check record;
begin
  for v_check in
    select c.conrelid::regclass as tbl, c.conname
      from pg_catalog.pg_constraint c
     where c.conname in ('profiles_username_format', 'campaigns_languages_valid', 'campaigns_modules_object')
  loop
    begin
      execute format('alter table %s validate constraint %I', v_check.tbl, v_check.conname);
    exception when check_violation then
      raise warning 'Stored rows break %; it holds for new writes only', v_check.conname;
    end;
  end loop;
end;
$$;

-- DM roles change the settings of a campaign and nothing else: not its
-- address (public_id), its age or the banner the database picked. The trigger
-- protect_campaign_platform_columns stays for owner, crowns, suspension and keys.
revoke insert, update on public.campaigns from authenticated;
grant insert (
  owner_id, title, description, languages, thumbnail_url, thumbnail_crops, modules, module_settings, character_rules,
  message_retention_mode, message_retention_days, message_retention_sessions,
  log_retention_mode, log_retention_days, log_retention_sessions, is_suspended, is_archived
) on public.campaigns to authenticated;
grant update (
  title, description, languages, thumbnail_url, thumbnail_crops, modules, module_settings, character_rules,
  message_retention_mode, message_retention_days, message_retention_sessions,
  log_retention_mode, log_retention_days, log_retention_sessions, updated_at
) on public.campaigns to authenticated;

-- A sender who left the campaign no longer reads or withdraws play requests ([DB-1]).
drop policy character_play_requests_select on public.character_play_requests;
create policy character_play_requests_select on public.character_play_requests
  for select to authenticated
  using (
    (private.character_reader(character_id) = (select auth.uid()) or sender_id = (select auth.uid()))
    and private.is_campaign_member(campaign_id)
  );

drop policy character_play_requests_delete on public.character_play_requests;
create policy character_play_requests_delete on public.character_play_requests
  for delete to authenticated
  using (
    (private.character_reader(character_id) = (select auth.uid()) or sender_id = (select auth.uid()))
    and private.is_campaign_member(campaign_id)
  );

-- The same gap for repair offers, found by the new check in scripts/db-invariants.sql
drop policy character_repair_offers_delete on public.character_repair_offers;
create policy character_repair_offers_delete on public.character_repair_offers
  for delete to authenticated
  using (
    private.is_campaign_member(campaign_id)
    and (private.character_reader(character_id) = (select auth.uid()) or sender_id = (select auth.uid()))
  );
