-- The table everyone looks at and the pictures of scenes (plan
-- 20261221_plan_next_stage/07b_presentation_area.md, step 1). All of it is
-- campaign content: sealed in the browser, written by DM roles, with the
-- quota, size tiers, rate limits, change signals and RLS that apply there.
--
--   'scene_picture' a picture with its line and the DM's note, DM roles only
--   'stage'         what lies on the table and what was shown today, everyone
--   'stage_queue'   the order pictures are to be shown in, DM roles only
--
-- The server learns that somebody shows something and when, never what.

-- The list as in 20261226160000_shop_papers.sql; new: the last line
alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world', 'calendar', 'plan_folder', 'plan_entry', 'item_conditions', 'quest', 'quest_secret',
  'shop', 'shop_secret', 'quest_veil', 'text_fragment', 'quest_settings', 'world_secret', 'language', 'encounter_report',
  'quest_board', 'whereabouts', 'encounter_note', 'text_item_notes',
  'document', 'document_text', 'document_secret', 'document_place',
  'map', 'map_secret', 'map_drawing', 'map_view',
  'shop_paper',
  'scene_picture', 'stage', 'stage_queue'
));

-- Pictures and queue never leave the DM roles, the table is the same for all
alter table public.campaign_content
  add constraint campaign_content_presentation_scope check (
    case kind when 'stage' then visibility = 'party' when 'scene_picture' then visibility = 'gm' when 'stage_queue' then visibility = 'gm' else true end
  );

-- One table and one queue per campaign: of two DMs who create it at the same moment the second reads the first's
create unique index campaign_content_one_stage on public.campaign_content (campaign_id, kind) where kind in ('stage', 'stage_queue');
