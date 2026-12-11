-- Phase P3: campaign wiki (plan 20261211_plan_campaign_dashboard_modules, section 4).
--
-- A wiki entry is end-to-end encrypted campaign content of kind 'wiki':
-- title, type, status, connections and text live in the ciphertext only.
-- Visibility 'party' (all members) or 'gm' (DM roles) per entry; 'selected'
-- carries the audiences of phase P4. Keys, revisions, history, quotas and
-- realtime signals are those of campaign_content.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check
  check (kind in ('commoner', 'creature', 'spell', 'item', 'class', 'subclass',
                  'species', 'background', 'feat', 'note', 'ruleset', 'party', 'advancements', 'currencies', 'wiki'));
