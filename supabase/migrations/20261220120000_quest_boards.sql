-- Quest boards and whereabouts (plan documentation/20261219_plan_ui_feedback_round.md, F3).
--
-- - New content kinds (DM roles write, like quests and shops):
--   'quest_board'  a notice board with a name, a place (world node) and when
--                  players see it: by place, always or hidden. Its row is
--                  stored for the characters at that place (visibility
--                  'selected', recipients computed by the DM browser), for
--                  everyone ('party') or for DM roles ('gm').
--   'whereabouts'  where parties and characters are (one row, newest wins,
--                  visibility 'party'): a world node per party, and per
--                  character that split off from its party.
-- - Which board a quest hangs on, its paper and its picture live in the
--   ciphertext of the quest; nothing new is plaintext.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world', 'calendar', 'plan_folder', 'plan_entry', 'item_conditions', 'quest', 'quest_secret',
  'shop', 'shop_secret', 'quest_veil', 'text_fragment', 'quest_settings', 'world_secret', 'language', 'encounter_report',
  'quest_board', 'whereabouts'
));

alter table public.campaign_content
  add constraint campaign_content_whereabouts_party check (kind <> 'whereabouts' or visibility = 'party');
