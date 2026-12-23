-- Title and note of an open fight (plan documentation/20261221_plan_next_stage/04_audit_speed_and_structure.md,
-- section 11, FB-5): DM roles may name a paused fight anew and leave a note
-- for every member. Campaign content of kind 'encounter_note' (sealed with the
-- campaign key, visibility 'party', DM roles write through the policies that
-- are there); which fight it belongs to lives in the ciphertext. Once the
-- fight has its report, a DM browser moves both into it and removes the row.
--
-- Additive for the release before: it never asks for this kind.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world', 'calendar', 'plan_folder', 'plan_entry', 'item_conditions', 'quest', 'quest_secret',
  'shop', 'shop_secret', 'quest_veil', 'text_fragment', 'quest_settings', 'world_secret', 'language', 'encounter_report',
  'quest_board', 'whereabouts', 'encounter_note'
));

alter table public.campaign_content
  add constraint campaign_content_encounter_note_party check (kind <> 'encounter_note' or visibility = 'party');
