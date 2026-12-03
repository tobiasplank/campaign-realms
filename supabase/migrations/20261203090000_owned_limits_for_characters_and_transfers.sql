-- ==============================================================================
-- Migration: 20261203090000_owned_limits_for_characters_and_transfers.sql
--   A user owns at most plan_limits.max_owned_campaigns campaigns and
--   plan_limits.max_owned_characters characters. The limit applies when
--   something is created and when ownership is transferred to the user
--   (campaign handover, phase 8). One generic trigger serves both tables;
--   the characters table (phase 7) attaches it when it is created:
--
--     create trigger enforce_owned_limit
--       before insert or update of owner_id on public.characters
--       for each row execute function
--       private.enforce_owned_limit('owner_id', 'max_owned_characters', 'owned_characters');
-- ==============================================================================

begin;

alter table public.plan_limits
  add column max_owned_characters integer not null default 10 check (max_owned_characters > 0);

/*
 * TG_ARGV[0]  owner column of the table
 * TG_ARGV[1]  limit column in plan_limits
 * TG_ARGV[2]  quota name reported in the error detail
 * Raises quota_exceeded (PT413) with detail `<name>` on insert and
 * `<name>_transfer` when an update hands the row to a new owner, so the API
 * can say whose limit was hit.
 */
create or replace function private.enforce_owned_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner_column text := tg_argv[0];
  v_limit_column text := tg_argv[1];
  v_quota text := tg_argv[2];
  v_owner uuid := (to_jsonb(new) ->> v_owner_column)::uuid;
  v_limit integer;
  v_count integer;
begin
  if v_owner is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and v_owner is not distinct from (to_jsonb(old) ->> v_owner_column)::uuid then
    return new;
  end if;

  v_limit := (to_jsonb(private.current_plan_limits()) ->> v_limit_column)::integer;

  -- Serializes concurrent creates and transfers for the same owner.
  perform pg_advisory_xact_lock(hashtextextended(tg_table_name || ':' || v_owner::text, 0));

  execute format('select count(*) from %I.%I where %I = $1 and id <> $2', tg_table_schema, tg_table_name, v_owner_column)
    into v_count
    using v_owner, new.id;

  if v_count >= v_limit then
    raise exception 'quota_exceeded'
      using errcode = 'PT413',
            detail = case when tg_op = 'UPDATE' then v_quota || '_transfer' else v_quota end;
  end if;

  return new;
end;
$$;

revoke all on function private.enforce_owned_limit() from public;

-- Campaigns: replaces the campaign-specific trigger from 20261203080000
drop trigger if exists enforce_owned_campaign_limit on public.campaigns;
drop function if exists private.enforce_owned_campaign_limit();

create trigger enforce_owned_limit
  before insert or update of owner_id on public.campaigns
  for each row
  execute function private.enforce_owned_limit('owner_id', 'max_owned_campaigns', 'owned_campaigns');

commit;
