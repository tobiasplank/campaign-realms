-- Phase J2: campaign calendar (plan 20261212_plan_alpha_launch, decision 8
-- of 12.12.).
--
-- The calendar is campaign content of kind 'calendar': months, days per
-- month, weekdays, the year label and the current in-game date live in the
-- ciphertext only. One row per campaign by convention (the client reads the
-- newest one), visibility 'party'. DM roles write it like every other DM
-- content and advance the date during play.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world', 'calendar'
));
