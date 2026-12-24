-- What DM roles noted about text items (plan documentation/20261221_plan_next_stage/06_text_items.md,
-- phases 4 and 7): the item secretly behind one, and those left as they are.
-- Campaign content of kind 'text_item_notes', one row per campaign. It is
-- never readable for players: the only visibility allowed is 'gm', which the
-- policies give to DM roles, sealed with the DM key.
--
-- Additive for the release before: it never asks for this kind.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world', 'calendar', 'plan_folder', 'plan_entry', 'item_conditions', 'quest', 'quest_secret',
  'shop', 'shop_secret', 'quest_veil', 'text_fragment', 'quest_settings', 'world_secret', 'language', 'encounter_report',
  'quest_board', 'whereabouts', 'encounter_note', 'text_item_notes'
));

alter table public.campaign_content
  add constraint campaign_content_text_item_notes_gm check (kind <> 'text_item_notes' or visibility = 'gm');

-- Two DM roles who write the first note at the same time: the second gets a conflict and adds to the first
create unique index campaign_content_one_text_item_notes on public.campaign_content (campaign_id) where kind = 'text_item_notes';
