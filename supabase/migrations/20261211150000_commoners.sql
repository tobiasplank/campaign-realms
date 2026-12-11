-- Phase P2e-1: library NPCs become "commoners" (plan 20261211_plan_phaseP2e_npcs).
--
-- Commoners are reusable templates (gate guard, a noble's underlings).
-- Unique NPCs become characters of kind 'npc' in the next migration, so the
-- content kind 'npc' is renamed to keep the two apart.
--
-- The encryption AAD and signatures of existing rows contain the label
-- 'npc'. Clients keep using that label for commoners (contentAadKind in
-- src/lib/crypto/campaignContent.ts), so no row needs re-encryption. The
-- kind guard of protect_campaign_content is bypassed for this one update.

alter table public.campaign_content drop constraint campaign_content_kind_check;

alter table public.campaign_content disable trigger protect_campaign_content;
alter table public.campaign_content disable trigger archive_campaign_content;
alter table public.campaign_content disable trigger enforce_storage_quota;
alter table public.campaign_content disable trigger broadcast_change;
update public.campaign_content set kind = 'commoner' where kind = 'npc';
alter table public.campaign_content enable trigger protect_campaign_content;
alter table public.campaign_content enable trigger archive_campaign_content;
alter table public.campaign_content enable trigger enforce_storage_quota;
alter table public.campaign_content enable trigger broadcast_change;

alter table public.campaign_content add constraint campaign_content_kind_check
  check (kind in ('commoner', 'creature', 'spell', 'item', 'class', 'subclass',
                  'species', 'background', 'feat', 'note', 'ruleset', 'party', 'advancements', 'currencies'));
