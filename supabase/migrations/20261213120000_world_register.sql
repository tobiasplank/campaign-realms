-- Phase W0: world register (plan 20261212_plan_alpha_launch, section 8,
-- decision of 12.12.: own register entries, each optionally linked to a
-- wiki article).
--
-- A register entry is campaign content of kind 'world': name, type, the
-- node above it, a short description and the linked wiki entry live in the
-- ciphertext only. Visibility 'party' (all members) or 'gm' (DM roles).
-- DM roles write them, like every other DM content; other modules store
-- references (`world:<id>`) in their own encrypted data.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world'
));
