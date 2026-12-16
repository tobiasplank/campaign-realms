-- Campaign languages (plan documentation/20261215_plan_homebrew_mechanics_and_reserve.md,
-- phase M7): DM roles add languages of their own world as campaign content
-- of kind 'language', unlocked for characters like other character options.
-- Rows are encrypted like every campaign entry; the quota trigger and RLS
-- policies of campaign_content apply unchanged.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world', 'calendar', 'plan_folder', 'plan_entry', 'item_conditions', 'quest', 'quest_secret',
  'shop', 'shop_secret', 'quest_veil', 'text_fragment', 'quest_settings', 'world_secret', 'language'
));
