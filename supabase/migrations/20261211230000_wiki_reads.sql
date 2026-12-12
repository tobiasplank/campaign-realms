-- Phase D2: read state of wiki entries, per member (plan
-- 20261211_plan_campaign_dashboard_modules, section 4).
--
-- An entry is new for a member when something they can open (the entry,
-- one of its secret passages, a comment) changed after read_at and was not
-- changed by them. The browser decides that from the rows it can decrypt;
-- the server only keeps when a member last opened which entry. Ids and
-- times only, no content.

create table public.wiki_reads (
  user_id uuid not null references auth.users (id) on delete cascade,
  content_id uuid not null references public.campaign_content (id) on delete cascade,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (user_id, content_id)
);

create index wiki_reads_campaign_user_idx on public.wiki_reads (campaign_id, user_id);
create index wiki_reads_content_idx on public.wiki_reads (content_id);

alter table public.wiki_reads enable row level security;

create policy wiki_reads_select_own on public.wiki_reads
  for select to authenticated
  using (user_id = (select auth.uid()) and private.is_campaign_member(campaign_id));

grant select on public.wiki_reads to authenticated;

-- Writing goes through this function only: it checks the membership and that
-- the id names a wiki entry of the campaign the caller can read.
create or replace function public.mark_wiki_read(p_campaign_id uuid, p_content_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry public.campaign_content;
  v_now timestamptz := now();
begin
  if (select auth.uid()) is null or not private.is_campaign_member(p_campaign_id) then
    raise exception 'Not a member of the campaign' using errcode = '42501';
  end if;
  select c.* into v_entry
    from public.campaign_content c
   where c.id = p_content_id and c.campaign_id = p_campaign_id and c.kind = 'wiki';
  if not found or not private.can_read_campaign_content(v_entry.id, v_entry.campaign_id, v_entry.visibility, v_entry.key_version) then
    raise exception 'Entry not found' using errcode = '42501';
  end if;

  insert into public.wiki_reads (user_id, content_id, campaign_id, read_at)
  values ((select auth.uid()), p_content_id, p_campaign_id, v_now)
  on conflict (user_id, content_id) do update set read_at = excluded.read_at;
  return v_now;
end;
$$;

revoke all on function public.mark_wiki_read(uuid, uuid) from public, anon;
grant execute on function public.mark_wiki_read(uuid, uuid) to authenticated;
