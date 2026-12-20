-- Journal follow-up (plan 20261219_plan_ui_feedback_round.md):
-- - DM roles delete ended play sessions from the journal's session list.
--   Chat messages keep their text and lose the link (FK set null); the
--   session report is party content the DM's browser deletes with it. A
--   running session is ended first.
-- - DM roles no longer see how many private journal entries each member
--   keeps: the count function goes.

create policy "DM roles delete ended play sessions"
  on public.campaign_sessions
  for delete
  to authenticated
  using (
    ended_at is not null
    and private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm'])
  );

drop function if exists public.journal_private_counts(uuid);
