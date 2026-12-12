-- ==============================================================================
-- Migration: 20261204090000_campaign_character_list.sql
-- Plan 006, phase 8e: every member of a campaign sees the approval status of
-- its characters. Approvals hold no plaintext (hash, signature, encrypted
-- snapshot); members who can read a sheet verify the status themselves.
-- Approvals of characters that leave are deleted with their grants (8b).
-- ==============================================================================

begin;

drop policy if exists "character_approvals_select_owner_or_dm" on public.character_approvals;

create policy "character_approvals_select_owner_or_member"
  on public.character_approvals for select to authenticated
  using (
    exists (select 1 from public.characters c where c.id = character_id and c.owner_id = (select auth.uid()))
    or private.is_campaign_member(campaign_id)
  );

commit;
