-- Phase P4a: secret passages of wiki entries (plan
-- 20261211_plan_campaign_dashboard_modules, section 4).
--
-- Every passage of an entry with its own audience is a campaign_content row
-- of kind 'wiki_fragment'. Its key goes to the DM key and, as 'selected'
-- content, to the players of the characters in the audience; players
-- outside the audience never receive the row (can_read_campaign_content).
-- The entry id, audience, place in the text and the passage itself live in
-- the ciphertext only.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check
  check (kind in ('commoner', 'creature', 'spell', 'item', 'class', 'subclass',
                  'species', 'background', 'feat', 'note', 'ruleset', 'party', 'advancements', 'currencies', 'wiki',
                  'wiki_fragment'));
