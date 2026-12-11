-- Phase P4c: comments on wiki entries and write rights for players (plan
-- 20261211_plan_campaign_dashboard_modules, section 4).
--
-- Comments are campaign_content rows of kind 'wiki_comment' that any member
-- may write. The entry they belong to and their text live in the ciphertext
-- only. Their key always goes to the DM key: 'party' comments go to the
-- campaign key, 'selected' comments to the DM key and the players chosen by
-- the author (the author included). Authors edit and delete their own
-- comments; DM roles may delete any.
--
-- wiki_editors lets DM roles hand write rights for single entries to
-- characters or parties. Their players update the entry's ciphertext with
-- the key they already hold; visibility and key version stay as the DM set
-- them, so editors never hand out keys.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check
  check (kind in ('commoner', 'creature', 'spell', 'item', 'class', 'subclass',
                  'species', 'background', 'feat', 'note', 'ruleset', 'party', 'advancements', 'currencies', 'wiki',
                  'wiki_fragment', 'wiki_comment'));

-- ---------------------------------------------------------------------------
-- Editors
-- ---------------------------------------------------------------------------

create table public.wiki_editors (
  id uuid primary key default private.uuid_v7(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  content_id uuid not null references public.campaign_content (id) on delete cascade,
  character_id uuid references public.characters (id) on delete cascade,
  party_id uuid references public.campaign_content (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint wiki_editors_one_target check (num_nonnulls(character_id, party_id) = 1)
);

create unique index wiki_editors_character_key on public.wiki_editors (content_id, character_id) where character_id is not null;
create unique index wiki_editors_party_key on public.wiki_editors (content_id, party_id) where party_id is not null;
create index wiki_editors_campaign_idx on public.wiki_editors (campaign_id);
create index wiki_editors_character_idx on public.wiki_editors (character_id) where character_id is not null;
create index wiki_editors_party_idx on public.wiki_editors (party_id) where party_id is not null;

alter table public.wiki_editors enable row level security;

create policy wiki_editors_select_members on public.wiki_editors
  for select to authenticated
  using (private.is_campaign_member(campaign_id));

create policy wiki_editors_insert_dm on public.wiki_editors
  for insert to authenticated
  with check (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));

create policy wiki_editors_delete_dm on public.wiki_editors
  for delete to authenticated
  using (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));

grant select, insert, delete on public.wiki_editors to authenticated;

create or replace function private.prepare_wiki_editor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.campaign_content c
     where c.id = new.content_id and c.campaign_id = new.campaign_id and c.kind = 'wiki'
  ) then
    raise exception 'Editors belong to a wiki entry of the campaign' using errcode = '23503';
  end if;
  if new.character_id is not null and not exists (
    select 1 from public.characters ch
     where ch.id = new.character_id and ch.campaign_id = new.campaign_id and ch.kind = 'pc'
  ) then
    raise exception 'Editors are characters of the campaign' using errcode = '23503';
  end if;
  if new.party_id is not null and not exists (
    select 1 from public.campaign_content c
     where c.id = new.party_id and c.campaign_id = new.campaign_id and c.kind = 'party'
  ) then
    raise exception 'Editors are parties of the campaign' using errcode = '23503';
  end if;
  if (select count(*) from public.wiki_editors e where e.content_id = new.content_id) >= 50 then
    raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'wiki_editors';
  end if;
  new.created_at := now();
  return new;
end;
$$;

create trigger prepare_wiki_editor
  before insert on public.wiki_editors
  for each row execute function private.prepare_wiki_editor();

create trigger broadcast_change
  after insert or delete on public.wiki_editors
  for each row execute function private.broadcast_change();

-- A player edits an entry through one of their characters in the campaign,
-- named directly or as an active member of a named party.
create or replace function private.is_wiki_editor(p_content_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.wiki_editors e
      join public.characters ch on ch.id = e.character_id
     where e.content_id = p_content_id
       and ch.campaign_id = e.campaign_id
       and ch.kind = 'pc'
       and ch.owner_id = p_user_id
  ) or exists (
    select 1
      from public.wiki_editors e
     where e.content_id = p_content_id
       and e.party_id is not null
       and private.is_party_member(e.party_id, p_user_id)
  );
$$;

-- ---------------------------------------------------------------------------
-- Rows players write
-- ---------------------------------------------------------------------------

create or replace function private.is_content_creator(p_content_id uuid, p_kind text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.campaign_content c
     where c.id = p_content_id and c.kind = p_kind and c.creator_id = (select auth.uid())
  );
$$;

create policy campaign_content_insert_comment on public.campaign_content
  for insert to authenticated
  with check (
    kind = 'wiki_comment'
    and visibility in ('party', 'selected')
    and creator_id = (select auth.uid())
    and private.is_campaign_member(campaign_id)
  );

create policy campaign_content_update_member on public.campaign_content
  for update to authenticated
  using (
    private.is_campaign_member(campaign_id)
    and (
      (kind = 'wiki_comment' and creator_id = (select auth.uid()))
      or (kind = 'wiki' and private.is_wiki_editor(id, (select auth.uid())))
    )
  )
  with check (
    (kind = 'wiki_comment' and visibility in ('party', 'selected'))
    or kind = 'wiki'
  );

create policy campaign_content_delete_comment on public.campaign_content
  for delete to authenticated
  using (kind = 'wiki_comment' and creator_id = (select auth.uid()) and private.is_campaign_member(campaign_id));

create policy campaign_content_key_grants_select_comment on public.campaign_content_key_grants
  for select to authenticated
  using (private.is_content_creator(content_id, 'wiki_comment'));

create policy campaign_content_key_grants_insert_comment on public.campaign_content_key_grants
  for insert to authenticated
  with check (private.is_content_creator(content_id, 'wiki_comment'));

create policy campaign_content_key_grants_delete_comment on public.campaign_content_key_grants
  for delete to authenticated
  using (private.is_content_creator(content_id, 'wiki_comment'));

-- Players keep what DM roles decide: an editor changes the text only, and
-- comments are rate limited per author.
create or replace function private.protect_member_content()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon')
     or private.has_campaign_role(new.campaign_id, array['owner', 'co_owner', 'dm']) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if (
      select count(*) from public.campaign_content c
       where c.campaign_id = new.campaign_id
         and c.kind = 'wiki_comment'
         and c.creator_id = (select auth.uid())
         and c.created_at > now() - interval '1 minute'
    ) >= 10 then
      raise exception 'rate_limited' using errcode = 'PT429';
    end if;
    return new;
  end if;

  if new.kind = 'wiki' and (new.visibility is distinct from old.visibility or new.key_version is distinct from old.key_version) then
    raise exception 'Editors keep the entry''s audience' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger protect_member_content
  before insert or update on public.campaign_content
  for each row execute function private.protect_member_content();
