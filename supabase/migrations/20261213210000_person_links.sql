-- Question 7/17 (plan 20261212_plan_alpha_launch, section 17): a person of
-- the world register may point at an NPC sheet and/or a stat block, so
-- merchants and other figures can fight. The links are DM-only:
--   'world_secret'  one row per world node (newest wins), visibility 'gm',
--                   payload { worldId, npcId, statBlock } in the ciphertext.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world', 'calendar', 'plan_folder', 'plan_entry', 'item_conditions', 'quest', 'quest_secret',
  'shop', 'shop_secret', 'quest_veil', 'text_fragment', 'quest_settings', 'world_secret'
));

alter table public.campaign_content
  add constraint campaign_content_world_secret_gm check (kind <> 'world_secret' or visibility = 'gm');
