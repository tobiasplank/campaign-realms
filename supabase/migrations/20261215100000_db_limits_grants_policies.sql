-- Audit fix plan WP-13: database limits, grants and policies.
-- F-A4-3 recovery codes, F-A4-4 members only through invites, F-A4-5 / F-A2-2
-- campaign texts and covers, F-A4-6 inventory rate limit, F-A4-7 function
-- grants, F-A4-8 / F-A9a-4 table grants, F-A4-9 pending party requests,
-- F-A4-10 own-row policies of former members.

-- 1. Recovery codes (F-A4-3): written and read only by the server with the
--    service role; the stored value is a SHA-256 hex digest.
drop policy if exists "Users can only manage their own recovery codes" on public.user_recovery_codes;
revoke all on public.user_recovery_codes from anon, authenticated;
alter table public.user_recovery_codes
  add constraint user_recovery_codes_hash_format check (code_hash ~ '^[0-9a-f]{64}$');

-- 2. Members (F-A4-4): joins go through public.redeem_campaign_invite, the
--    owner row through the service role at creation. Owners and co-owners
--    change only the role; members change only their own log notifications
--    (the existing policies decide who may change which row).
drop policy if exists "Owners and co-owners can add members" on public.campaign_members;
revoke insert, update on public.campaign_members from anon, authenticated;
grant update (role, log_notify_level) on public.campaign_members to authenticated;

-- 3. Campaign texts (F-A2-2): plaintext by design (invite previews, the
--    dashboard, admin moderation); the database holds the same bounds as the API.
alter table public.campaigns
  add constraint campaigns_title_length check (char_length(title) between 3 and 60),
  add constraint campaigns_description_length check (description is null or char_length(description) <= 2000),
  add constraint campaigns_suspension_reason_length check (suspension_reason is null or char_length(suspension_reason) <= 500);

-- 4. Covers and SRD images (F-A4-5): files are read only through
--    /api/assets with the service role after public.can_read_media, so no
--    signed-in user can list or download a bucket directly.
drop policy if exists "Authenticated users can view campaign thumbnails" on storage.objects;
drop policy if exists "Authenticated users can view SRD images" on storage.objects;

-- 5. Inventory rate limit (F-A4-6): entries players and party leaders write
--    themselves (uses, exchanges, conditions, transfers, shop and trade
--    requests); DM entries and distributions are not limited.
create or replace function private.limit_inventory_entries()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.author_role in ('owner', 'leader') and (
    select count(*) from public.campaign_inventory_entries e
     where e.author_id = new.author_id
       and e.campaign_id = new.campaign_id
       and e.created_at > now() - interval '1 minute'
  ) >= 60 then
    raise exception 'rate_limited' using errcode = 'PT429', detail = 'campaign_inventory_entries';
  end if;
  return new;
end;
$$;
revoke execute on function private.limit_inventory_entries() from public;

create trigger limit_inventory_entries
  before insert on public.campaign_inventory_entries
  for each row execute function private.limit_inventory_entries();

create index if not exists idx_campaign_inventory_entries_author_time
  on public.campaign_inventory_entries (author_id, created_at);
drop index if exists public.idx_campaign_inventory_entries_author;

-- 6. Function grants (F-A4-7): private helpers run for policies of signed-in
--    users only; trigger functions need no grant at all.
revoke execute on function
  private.is_npc_dm(uuid),
  private.is_npc_controller(uuid, boolean),
  private.can_see_npc(uuid),
  private.acts_for_character(uuid, uuid),
  private.can_write_npc_section(uuid, text),
  private.reassign_npcs(uuid, uuid),
  private.character_reader(uuid),
  private.is_wiki_editor(uuid, uuid),
  private.is_content_creator(uuid, text),
  private.notify_member_joined(),
  private.notify_character_submitted(),
  private.notify_character_approved(),
  private.notify_party_member(),
  private.notify_character_proposal(),
  private.drop_campaign_npcs(),
  private.reassign_npcs_on_role_change(),
  private.drop_npc_controller_grants(),
  private.prepare_wiki_editor(),
  private.protect_member_content(),
  private.check_session_plan_folder(),
  private.checkpoint_character_moments(),
  private.block_rekey_during_handover(),
  private.protect_inventory_check()
from public;
grant execute on function
  private.is_npc_dm(uuid),
  private.is_npc_controller(uuid, boolean),
  private.can_see_npc(uuid),
  private.acts_for_character(uuid, uuid),
  private.can_write_npc_section(uuid, text),
  private.character_reader(uuid),
  private.is_wiki_editor(uuid, uuid),
  private.is_content_creator(uuid, text)
to authenticated;
revoke execute on function public.log_quest_status from anon;
alter default privileges for role postgres in schema private revoke execute on functions from public;

-- 7. Table grants (F-A4-8, F-A9a-4): anon reads only the public columns of
--    the system settings; signed-in users never truncate, reference or
--    trigger. Policies keep deciding the rows.
revoke all on all tables in schema public from anon;
grant select (id, auth_enabled, password_auth_allowed, mfa_enforced_globally, registration_open, maintenance_mode, maintenance_message, updated_at)
  on public.system_settings to anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;
revoke all on public.srd_overrides from authenticated;
grant select on public.srd_overrides to authenticated;
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke truncate, references, trigger on tables from authenticated;

-- 8. Pending party requests unlock nothing (F-A4-9).
create or replace function private.can_see_npc(p_character_id uuid)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select private.is_npc_dm(p_character_id)
      or exists (
        select 1 from public.campaign_npcs n
         where n.character_id = p_character_id
           and private.is_campaign_member(n.campaign_id)
           and (n.revealed or n.controller_id = (select auth.uid()))
      )
      or exists (
        select 1
          from public.campaign_party_members npc_m
          join public.campaign_party_members own_m on own_m.party_id = npc_m.party_id
          join public.characters own on own.id = own_m.character_id
         where npc_m.character_id = p_character_id
           and npc_m.status = 'active'
           and own_m.status = 'active'
           and own.owner_id = (select auth.uid())
      );
$$;

-- 9. Key grants of own comments and journal entries need current membership (F-A4-10).
drop policy campaign_content_key_grants_select_comment on public.campaign_content_key_grants;
create policy campaign_content_key_grants_select_comment on public.campaign_content_key_grants
  for select to authenticated
  using (private.is_content_creator(content_id, 'wiki_comment') and private.is_campaign_member(campaign_id));
drop policy campaign_content_key_grants_insert_comment on public.campaign_content_key_grants;
create policy campaign_content_key_grants_insert_comment on public.campaign_content_key_grants
  for insert to authenticated
  with check (private.is_content_creator(content_id, 'wiki_comment') and private.is_campaign_member(campaign_id));
drop policy campaign_content_key_grants_delete_comment on public.campaign_content_key_grants;
create policy campaign_content_key_grants_delete_comment on public.campaign_content_key_grants
  for delete to authenticated
  using (private.is_content_creator(content_id, 'wiki_comment') and private.is_campaign_member(campaign_id));
drop policy campaign_content_key_grants_insert_journal on public.campaign_content_key_grants;
create policy campaign_content_key_grants_insert_journal on public.campaign_content_key_grants
  for insert to authenticated
  with check (recipient_kind = 'campaign' and private.is_journal_creator(content_id) and private.is_campaign_member(campaign_id));
drop policy campaign_content_key_grants_delete_journal on public.campaign_content_key_grants;
create policy campaign_content_key_grants_delete_journal on public.campaign_content_key_grants
  for delete to authenticated
  using (private.is_journal_creator(content_id) and private.is_campaign_member(campaign_id));
