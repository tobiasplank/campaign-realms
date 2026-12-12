-- Phase L: item conditions (plan 20261212_plan_alpha_launch, section 13).
--
-- The condition settings of a campaign (off, standard stages or own stages,
-- weapon penalty, wear mode) are campaign content of kind 'item_conditions':
-- own stage names live in the ciphertext only. One row per campaign by
-- convention (the client reads the newest), visibility 'party', written by
-- DM roles. Inventory ledger entries carry the stage id inside their own
-- ciphertext; nothing changes on the server.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world', 'calendar', 'plan_folder', 'plan_entry', 'item_conditions'
));

alter table public.campaign_content
  add constraint campaign_content_item_conditions_party check (kind <> 'item_conditions' or visibility = 'party');
