-- Phase P: planning module for DM roles (plan 20261212_plan_alpha_launch,
-- section 9b).
--
-- Session folders and their entries are campaign content of kind
-- 'plan_folder' / 'plan_entry', always with visibility 'gm' (DM key):
-- titles, dates, order, folder membership and text live in the ciphertext,
-- so the server does not even see the structure. DM roles write them like
-- every other DM content; co-DMs share the same folders.
--
-- A played session may point at the folder it was planned in
-- (campaign_sessions.plan_folder_id, plaintext id). It is set at the start
-- or while the session runs; an ended session never changes.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world', 'calendar', 'plan_folder', 'plan_entry'
));

alter table public.campaign_content
  add constraint campaign_content_plan_gm check (kind not in ('plan_folder', 'plan_entry') or visibility = 'gm');

alter table public.campaign_sessions
  add column plan_folder_id uuid null references public.campaign_content (id) on delete set null;

create index campaign_sessions_plan_folder_idx on public.campaign_sessions (plan_folder_id) where plan_folder_id is not null;

comment on column public.campaign_sessions.plan_folder_id is
  'Planning folder (campaign_content of kind plan_folder) the session was played from; DM roles only.';

-- The folder must be a planning folder of the same campaign
create or replace function private.check_session_plan_folder()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.plan_folder_id is not null and (tg_op = 'INSERT' or new.plan_folder_id is distinct from old.plan_folder_id) then
    if not exists (
      select 1 from public.campaign_content c
       where c.id = new.plan_folder_id and c.campaign_id = new.campaign_id and c.kind = 'plan_folder'
    ) then
      raise exception 'The planning folder belongs to another campaign' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger campaign_sessions_plan_folder
  before insert or update of plan_folder_id on public.campaign_sessions
  for each row execute function private.check_session_plan_folder();
