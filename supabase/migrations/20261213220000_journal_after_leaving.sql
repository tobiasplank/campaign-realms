-- Plan 20261212_plan_alpha_launch, section 4.5 (rest of J2): a member who
-- leaves a campaign (or is removed) keeps read access to their private
-- journal of it for 30 days, to read, export or delete it; afterwards a
-- nightly job deletes it. Rejoining within the 30 days restores it.
--
-- `left_at` is set and cleared only by the membership triggers below
-- (marked by the setting `realm.journal_leave`); members can't change it.

alter table public.campaign_journal_private add column left_at timestamptz null;

create index idx_campaign_journal_private_left on public.campaign_journal_private (left_at) where left_at is not null;

create or replace function private.prepare_journal_private()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.left_at is not null then
      raise exception 'Journal entries start without a leaving date' using errcode = '42501';
    end if;
    if new.revision <> 1 then
      raise exception 'revision_conflict' using errcode = '40001', detail = 'revision_conflict';
    end if;
    if (
      select count(*) from public.campaign_journal_private p
       where p.user_id = new.user_id and p.created_at > now() - interval '1 minute'
    ) >= 20 then
      raise exception 'rate_limited' using errcode = 'PT429';
    end if;
    if (
      select count(*) from public.campaign_journal_private p
       where p.user_id = new.user_id and p.campaign_id = new.campaign_id
    ) >= 2000 then
      raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'journal_private';
    end if;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  if new.left_at is distinct from old.left_at then
    -- Only the membership triggers move the leaving date, and nothing else with it
    if coalesce(current_setting('realm.journal_leave', true), '') <> 'on'
       or row(new.revision, new.iv, new.ciphertext, new.kind, new.campaign_id, new.user_id) is distinct from row(old.revision, old.iv, old.ciphertext, old.kind, old.campaign_id, old.user_id) then
      raise exception 'The leaving date is set by the membership' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.campaign_id is distinct from old.campaign_id or new.user_id is distinct from old.user_id
     or new.kind is distinct from old.kind or new.created_at is distinct from old.created_at then
    raise exception 'Journal entries keep campaign and author' using errcode = '42501';
  end if;
  if new.revision <> old.revision + 1 then
    raise exception 'revision_conflict' using errcode = '40001', detail = 'revision_conflict';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.prepare_journal_private() from public;

-- Leaving starts the 30 days, rejoining ends them
create or replace function private.mark_journal_leave()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A deleted campaign takes its journals along (cascade); nothing to mark
  if tg_op = 'DELETE' and not exists (select 1 from public.campaigns c where c.id = old.campaign_id) then
    return null;
  end if;
  perform set_config('realm.journal_leave', 'on', true);
  if tg_op = 'DELETE' then
    update public.campaign_journal_private
       set left_at = now()
     where campaign_id = old.campaign_id and user_id = old.user_id and left_at is null;
  else
    update public.campaign_journal_private
       set left_at = null
     where campaign_id = new.campaign_id and user_id = new.user_id and left_at is not null;
  end if;
  perform set_config('realm.journal_leave', '', true);
  return null;
end;
$$;

revoke all on function private.mark_journal_leave() from public;

create trigger mark_journal_leave
  after insert or delete on public.campaign_members
  for each row execute function private.mark_journal_leave();

-- Read and delete for 30 days after leaving; writing stays with members
drop policy campaign_journal_private_select_own on public.campaign_journal_private;
create policy campaign_journal_private_select_own on public.campaign_journal_private
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and (private.is_campaign_member(campaign_id) or (left_at is not null and left_at > now() - interval '30 days'))
  );

drop policy campaign_journal_private_delete_own on public.campaign_journal_private;
create policy campaign_journal_private_delete_own on public.campaign_journal_private
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    and (private.is_campaign_member(campaign_id) or left_at is not null)
  );

/*
 * Campaigns the caller left whose private journal is still readable, with
 * the campaign title (the caller can't read the campaign row any more).
 */
create or replace function public.left_private_journals()
returns table (campaign_id uuid, title text, left_at timestamptz, entries integer)
language sql
stable
security definer
set search_path = ''
as $$
  select p.campaign_id, c.title, max(p.left_at), count(*) filter (where p.kind = 'entry')::integer
    from public.campaign_journal_private p
    join public.campaigns c on c.id = p.campaign_id
   where p.user_id = (select auth.uid())
     and p.left_at is not null
     and p.left_at > now() - interval '30 days'
     and not private.is_campaign_member(p.campaign_id)
   group by p.campaign_id, c.title
$$;

revoke all on function public.left_private_journals() from public, anon;
grant execute on function public.left_private_journals() to authenticated;

-- Nightly: delete what stayed 30 days after leaving
create or replace function private.purge_left_journals()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from public.campaign_journal_private p
   where p.left_at is not null
     and p.left_at <= now() - interval '30 days'
     and not exists (select 1 from public.campaign_members m where m.campaign_id = p.campaign_id and m.user_id = p.user_id);
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function private.purge_left_journals() from public;

select cron.schedule('purge-left-journals', '29 4 * * *', 'select private.purge_left_journals()');
