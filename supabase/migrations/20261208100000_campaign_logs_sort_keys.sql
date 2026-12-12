-- ==============================================================================
-- Sort keys of the campaign log (plan 20261208, phase L2): PostgREST orders by
-- columns only, so severity and category get a stored rank.
-- ==============================================================================

begin;

alter table public.campaign_logs
  add column severity_rank smallint generated always as (
    case severity when 'error' then 3 when 'warning' then 2 else 1 end
  ) stored,
  add column category_rank smallint generated always as (
    case category
      when 'character' then 1 when 'approval' then 2 when 'proposal' then 3
      when 'advancement' then 4 when 'membership' then 5 else 6
    end
  ) stored;

drop index public.idx_campaign_logs_campaign_severity;
drop index public.idx_campaign_logs_campaign_category;
create index idx_campaign_logs_campaign_severity on public.campaign_logs (campaign_id, severity_rank desc, created_at desc, id desc);
create index idx_campaign_logs_campaign_category on public.campaign_logs (campaign_id, category_rank, created_at desc, id desc);

commit;
