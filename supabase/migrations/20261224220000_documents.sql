-- Documents (plan 20261221_plan_next_stage/07, phase 2): letters, deeds and
-- other papers. One document is up to three rows of campaign content:
-- 'document' (the outside), 'document_text' (the inside) and
-- 'document_secret' (DM notes, always 'gm').
--
-- Whoever holds a sealed document has the key of its inside and can pass it
-- on unopened. The ciphertext of the inside is therefore held back here until
-- the seal is broken (`campaign_document_seals`). The server learns that a
-- document has a seal, who broke it and when, never what is written on it.
--
-- Additive for the release before: it never asks for these kinds. The only
-- thing replaced is the list of kinds, by a longer one.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world', 'calendar', 'plan_folder', 'plan_entry', 'item_conditions', 'quest', 'quest_secret',
  'shop', 'shop_secret', 'quest_veil', 'text_fragment', 'quest_settings', 'world_secret', 'language', 'encounter_report',
  'quest_board', 'whereabouts', 'encounter_note', 'text_item_notes',
  'document', 'document_text', 'document_secret',
  -- Plan 09 adds maps; listed here too, so the order of the migrations does not matter
  'map', 'map_secret'
));

alter table public.campaign_content
  add constraint campaign_content_document_secret_gm check (kind <> 'document_secret' or visibility = 'gm');

-- ============================================================
-- Seals
-- ============================================================

create table public.campaign_document_seals (
  text_id uuid primary key,
  campaign_id uuid not null,
  sealed_at timestamptz not null default now(),
  broken_by uuid references public.profiles (id) on delete set null,
  broken_at timestamptz,
  foreign key (text_id, campaign_id) references public.campaign_content (id, campaign_id) on delete cascade,
  check (broken_by is null or broken_at is not null)
);
create index campaign_document_seals_campaign_idx on public.campaign_document_seals (campaign_id);
create index campaign_document_seals_broken_by_idx on public.campaign_document_seals (broken_by) where broken_by is not null;

comment on table public.campaign_document_seals is
  'Seals of documents. While one is whole, only DM roles and the author receive the ciphertext of the inside.';

alter table public.campaign_document_seals enable row level security;
revoke all on public.campaign_document_seals from public, anon, authenticated;
grant select on public.campaign_document_seals to authenticated;

-- Whether the caller holds the key of a document's inside, sealed or not
create function private.holds_document_text(p_text_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.campaign_content c
     where c.id = p_text_id
       and c.kind = 'document_text'
       and private.can_read_campaign_content(c.id, c.campaign_id, c.visibility, c.key_version)
  );
$$;

create policy campaign_document_seals_select_holders on public.campaign_document_seals
  for select to authenticated
  using (private.holds_document_text(text_id));

-- Whether the inside may leave the server for the caller
create function private.document_text_open(p_text_id uuid, p_campaign_id uuid, p_creator_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_creator_id = (select auth.uid())
    or not exists (
      select 1 from public.campaign_document_seals s
       where s.text_id = p_text_id and s.broken_at is null
    )
    or private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm']);
$$;

-- Restrictive: it only takes away from what the other policies allow
create policy campaign_content_select_sealed on public.campaign_content
  as restrictive
  for select to authenticated
  using (case when kind = 'document_text' then private.document_text_open(id, campaign_id, creator_id) else true end);

create trigger broadcast_change
  after insert or update or delete on public.campaign_document_seals
  for each row execute function private.broadcast_change();

-- ============================================================
-- Documents written by players
-- ============================================================

create function private.documents_enabled(p_campaign_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case when jsonb_typeof(c.modules -> 'handouts') = 'boolean' then (c.modules ->> 'handouts')::boolean else true end
      from public.campaigns c
     where c.id = p_campaign_id
  ), false);
$$;

-- A document the caller wrote and still has. Who gave it away, or whose
-- document a DM role took back, is no longer its holder.
create function private.holds_own_document(p_content_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.campaign_content c
      join public.campaign_content_key_grants g on g.content_id = c.id and g.key_version = c.key_version
     where c.id = p_content_id
       and c.kind in ('document', 'document_text')
       and c.creator_id = (select auth.uid())
       and g.recipient_kind = 'user'
       and g.recipient_id = c.creator_id
  );
$$;

-- An own document nobody else has received. Once it is given away or taken
-- back its writer can't change it any more, as with a real letter.
create function private.is_own_unshared_document(p_content_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.campaign_content c
     where c.id = p_content_id
       and c.kind in ('document', 'document_text')
       and c.creator_id = (select auth.uid())
       and private.has_campaign_role(c.campaign_id, array['owner', 'co_owner', 'dm', 'player'])
       and private.documents_enabled(c.campaign_id)
       and private.holds_own_document(c.id)
       and not exists (
         select 1 from public.campaign_content_key_grants g
          where g.content_id = c.id
            and g.key_version = c.key_version
            and g.recipient_kind = 'user'
            and g.recipient_id <> c.creator_id
       )
  );
$$;

-- A document may also be handed to several members while it is written: all
-- grants of its first save arrive in the transaction that created the row
create function private.may_grant_own_document(p_content_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_own_unshared_document(p_content_id)
    or exists (
      select 1 from public.campaign_content c
       where c.id = p_content_id
         and c.kind in ('document', 'document_text')
         and c.creator_id = (select auth.uid())
         and c.created_at = now()
    );
$$;

create policy campaign_content_insert_document on public.campaign_content
  for insert to authenticated
  with check (
    kind in ('document', 'document_text')
    and visibility = 'selected'
    and creator_id = (select auth.uid())
    and private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm', 'player'])
    and private.documents_enabled(campaign_id)
  );

create policy campaign_content_update_document on public.campaign_content
  for update to authenticated
  using (kind in ('document', 'document_text') and creator_id = (select auth.uid()) and private.is_own_unshared_document(id))
  with check (kind in ('document', 'document_text') and visibility = 'selected' and creator_id = (select auth.uid()));

create policy campaign_content_delete_document on public.campaign_content
  for delete to authenticated
  using (kind in ('document', 'document_text') and creator_id = (select auth.uid()) and private.is_own_unshared_document(id));

create policy campaign_content_key_grants_insert_document on public.campaign_content_key_grants
  for insert to authenticated
  with check (recipient_kind in ('campaign_gm', 'user') and private.may_grant_own_document(content_id));

-- Saving clears the leftovers of an interrupted re-key first
create policy campaign_content_key_grants_delete_document on public.campaign_content_key_grants
  for delete to authenticated
  using (private.is_own_unshared_document(content_id));

-- The writer sees who else has the document, but only while holding it: who gets
-- a letter later is not the writer's to know
create policy campaign_content_key_grants_select_document on public.campaign_content_key_grants
  for select to authenticated
  using (
    private.holds_own_document(content_id)
    and private.is_campaign_member(campaign_id)
  );

create function private.limit_member_documents()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon')
     or private.has_campaign_role(new.campaign_id, array['owner', 'co_owner', 'dm']) then
    return new;
  end if;
  if (
    select count(*) from public.campaign_content c
     where c.campaign_id = new.campaign_id
       and c.kind = new.kind
       and c.creator_id = (select auth.uid())
       and c.created_at > now() - interval '1 minute'
  ) >= 10 then
    raise exception 'rate_limited' using errcode = 'PT429', detail = 'member_documents';
  end if;
  return new;
end;
$$;

create trigger limit_member_documents
  before insert on public.campaign_content
  for each row when (new.kind in ('document', 'document_text'))
  execute function private.limit_member_documents();

-- ============================================================
-- Sealing and breaking
-- ============================================================

-- Puts a seal on the inside of a document. DM roles may do so at any time,
-- also again; a player only on an own document nobody else has received.
-- Callers seal before they give the document to anyone.
create function public.seal_campaign_document(p_campaign_id uuid, p_text_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sealed_at timestamptz;
begin
  -- The grant trigger takes the same lock, so nobody receives the text in between
  perform 1 from public.campaign_content c
    where c.id = p_text_id and c.campaign_id = p_campaign_id and c.kind = 'document_text'
    for update;
  if not found or not (
    private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm'])
    or private.is_own_unshared_document(p_text_id)
  ) then
    raise exception 'Not your document' using errcode = '42501';
  end if;
  if exists (select 1 from public.campaigns c where c.id = p_campaign_id and (c.is_suspended or c.is_archived)) then
    raise exception 'The campaign is not active' using errcode = '23514', detail = 'campaign_inactive';
  end if;

  -- A whole seal stays as it is, so a repeated call changes nothing
  insert into public.campaign_document_seals as s (text_id, campaign_id)
  values (p_text_id, p_campaign_id)
  on conflict (text_id) do update
    set sealed_at = now(), broken_by = null, broken_at = null
    where s.broken_at is not null;

  select s.sealed_at into v_sealed_at from public.campaign_document_seals s where s.text_id = p_text_id;
  return v_sealed_at;
end;
$$;

-- Breaks the seal for everyone who holds the document. The first one counts:
-- a second device or a repeated request gets the stored answer. A document
-- without a seal answers with no row.
create function public.break_campaign_document_seal(p_campaign_id uuid, p_text_id uuid)
returns table (sealed_at timestamptz, broken_by uuid, broken_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.campaign_content c where c.id = p_text_id and c.campaign_id = p_campaign_id)
     or not private.holds_document_text(p_text_id) then
    raise exception 'Not your document' using errcode = '42501';
  end if;
  if exists (select 1 from public.campaigns c where c.id = p_campaign_id and (c.is_suspended or c.is_archived)) then
    raise exception 'The campaign is not active' using errcode = '23514', detail = 'campaign_inactive';
  end if;

  update public.campaign_document_seals s
     set broken_by = (select auth.uid()), broken_at = now()
   where s.text_id = p_text_id and s.broken_at is null;

  return query
    select s.sealed_at, s.broken_by, s.broken_at from public.campaign_document_seals s where s.text_id = p_text_id;
end;
$$;

revoke all on function public.seal_campaign_document(uuid, uuid) from public, anon;
revoke all on function public.break_campaign_document_seal(uuid, uuid) from public, anon;
grant execute on function public.seal_campaign_document(uuid, uuid) to authenticated;
grant execute on function public.break_campaign_document_seal(uuid, uuid) to authenticated;
revoke all on function private.holds_document_text(uuid) from public, anon;
revoke all on function private.document_text_open(uuid, uuid, uuid) from public, anon;
revoke all on function private.documents_enabled(uuid) from public, anon;
revoke all on function private.holds_own_document(uuid) from public, anon;
revoke all on function private.is_own_unshared_document(uuid) from public, anon;
revoke all on function private.may_grant_own_document(uuid) from public, anon;
grant execute on function private.holds_document_text(uuid) to authenticated;
grant execute on function private.document_text_open(uuid, uuid, uuid) to authenticated;
grant execute on function private.documents_enabled(uuid) to authenticated;
grant execute on function private.holds_own_document(uuid) to authenticated;
grant execute on function private.is_own_unshared_document(uuid) to authenticated;
grant execute on function private.may_grant_own_document(uuid) to authenticated;
