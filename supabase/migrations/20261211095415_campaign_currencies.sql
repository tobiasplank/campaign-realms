-- Phase P2c: currencies and coins of a campaign (plan 20261211, section 3).
-- The currency book is campaign content of kind 'currencies': one row per
-- campaign, visibility 'party', encrypted like every other content row, so
-- names of own coins and currencies stay secret. Only DM roles write it
-- (RLS on campaign_content). Every campaign starts with the SRD coins; the
-- book only exists once a DM changes them.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check
  check (kind in ('npc', 'creature', 'spell', 'item', 'class', 'subclass',
                  'species', 'background', 'feat', 'note', 'ruleset', 'party', 'advancements', 'currencies'));
alter table public.campaign_content add constraint campaign_content_currencies_party
  check (kind <> 'currencies' or visibility = 'party');
create unique index uq_campaign_content_currencies on public.campaign_content (campaign_id) where kind = 'currencies';
