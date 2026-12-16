-- ==============================================================================
-- Readiness overview: DM roles see when members were last online
-- (plan documentation/20261215_plan_session_one_feedback.md, phase S7)
--
-- The presence heartbeat of every campaign page (public.mark_campaign_visit,
-- every five minutes while a tab is visible) already writes seen_at. DM roles
-- of the campaign may now read those rows to see who is online before a
-- session starts. Plaintext timestamps only; players keep reading only their
-- own row.
-- ==============================================================================

begin;

create policy "DM roles read the visits of their campaign"
  on public.campaign_member_visits for select
  to authenticated
  using (private.is_campaign_dm(campaign_id));

commit;
