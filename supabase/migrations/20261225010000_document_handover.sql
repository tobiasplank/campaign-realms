-- Passing documents on without a DM role (plan
-- 20261221_plan_next_stage/07, phase 3;
-- documentation/20261224_plan_document_handover.md).
--
-- Whoever holds a document alone can give it to others, put it into a party's
-- storage or burn it; when several hold it, one of them can only take it. The
-- key grants stay the only truth about who holds a document. The server learns
-- who took the last step and when, how often the holders changed, and that a
-- row 'document_place' belongs to the document; never which character or
-- storage is meant, nor anything written on the paper.
--
-- Additive for the release before: it never asks for the new kind, and its
-- saves go on through save_campaign_content. The list of kinds names the maps
-- of plan 09 too, so the order of the migrations does not matter.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world', 'calendar', 'plan_folder', 'plan_entry', 'item_conditions', 'quest', 'quest_secret',
  'shop', 'shop_secret', 'quest_veil', 'text_fragment', 'quest_settings', 'world_secret', 'language', 'encounter_report',
  'quest_board', 'whereabouts', 'encounter_note', 'text_item_notes',
  'document', 'document_text', 'document_secret', 'document_place',
  'map', 'map_secret'
));

alter table public.campaign_content
  add constraint campaign_content_document_place_scope check (kind <> 'document_place' or visibility <> 'party');

-- ============================================================
-- How often the holders of a document changed
-- ============================================================

-- In a table of its own, so that only DM roles can read it. No row: never passed on.
create table public.campaign_document_handovers (
  content_id uuid primary key,
  campaign_id uuid not null,
  handovers integer not null default 1 check (handovers > 0),
  foreign key (content_id, campaign_id) references public.campaign_content (id, campaign_id) on delete cascade
);
create index campaign_document_handovers_campaign_idx on public.campaign_document_handovers (campaign_id);

comment on table public.campaign_document_handovers is
  'How often the holders of a document (outside and inside each) changed. DM pages name the number they loaded, so an outdated page can''t hand a new key to a former holder.';

alter table public.campaign_document_handovers enable row level security;
revoke all on public.campaign_document_handovers from public, anon, authenticated;
grant select on public.campaign_document_handovers to authenticated;

create policy campaign_document_handovers_select_dm on public.campaign_document_handovers
  for select to authenticated
  using (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));

create function private.raise_document_handovers(p_content_id uuid, p_campaign_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.campaign_document_handovers as h (content_id, campaign_id)
  values (p_content_id, p_campaign_id)
  on conflict (content_id) do update set handovers = h.handovers + 1;
$$;

-- A letter is fixed for good from its first receiver on, also when that
-- member leaves the campaign and the grant is gone again
create function private.mark_document_received()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.campaign_document_handovers (content_id, campaign_id)
  select c.id, c.campaign_id
    from public.campaign_content c
   where c.id = new.content_id
     and c.kind in ('document', 'document_text')
     and c.creator_id is distinct from new.recipient_id
  on conflict (content_id) do nothing;
  return null;
end;
$$;

create trigger mark_document_received
  after insert on public.campaign_content_key_grants
  for each row when (new.recipient_kind = 'user')
  execute function private.mark_document_received();

-- Documents somebody besides their writer holds today
insert into public.campaign_document_handovers (content_id, campaign_id)
select c.id, c.campaign_id
  from public.campaign_content c
 where c.kind in ('document', 'document_text')
   and exists (
     select 1 from public.campaign_content_key_grants g
      where g.content_id = c.id
        and g.recipient_kind = 'user'
        and g.recipient_id is distinct from c.creator_id
   );

-- As in 20261224220000_documents.sql; new: never once it was passed on
create or replace function private.is_own_unshared_document(p_content_id uuid)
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
       and not exists (select 1 from public.campaign_document_handovers h where h.content_id = c.id)
       and not exists (
         select 1 from public.campaign_content_key_grants g
          where g.content_id = c.id
            and g.key_version = c.key_version
            and g.recipient_kind = 'user'
            and g.recipient_id <> c.creator_id
       )
  );
$$;

-- The writer can't take the document from the DM roles: their grant of the
-- current key stays. Leftovers of an interrupted re-key may go.
create function private.is_later_content_key(p_content_id uuid, p_key_version integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.campaign_content c where c.id = p_content_id and p_key_version > c.key_version);
$$;

drop policy campaign_content_key_grants_delete_document on public.campaign_content_key_grants;
create policy campaign_content_key_grants_delete_document on public.campaign_content_key_grants
  for delete to authenticated
  using (
    private.is_own_unshared_document(content_id)
    and (recipient_kind = 'user' or private.is_later_content_key(content_id, key_version))
  );

-- ============================================================
-- Who took the last step
-- ============================================================

create table public.campaign_document_steps (
  document_id uuid primary key,
  campaign_id uuid not null,
  step_by uuid references public.profiles (id) on delete set null,
  stepped_at timestamptz not null default now(),
  -- Row 'document_place' a member's step stored; the next step replaces it
  place_id uuid references public.campaign_content (id) on delete set null,
  foreign key (document_id, campaign_id) references public.campaign_content (id, campaign_id) on delete cascade
);
create index campaign_document_steps_campaign_idx on public.campaign_document_steps (campaign_id);
create index campaign_document_steps_step_by_idx on public.campaign_document_steps (step_by) where step_by is not null;
create index campaign_document_steps_place_idx on public.campaign_document_steps (place_id) where place_id is not null;

comment on table public.campaign_document_steps is
  'Who last gave, stored, took or burnt a document, and when. One row per document, no history.';

alter table public.campaign_document_steps enable row level security;
revoke all on public.campaign_document_steps from public, anon, authenticated;
grant select on public.campaign_document_steps to authenticated;

create function private.holds_content_key(p_content_id uuid)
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
       and c.visibility = 'selected'
       and g.recipient_kind = 'user'
       and g.recipient_id = (select auth.uid())
       and private.is_campaign_member(c.campaign_id)
  );
$$;

-- Not the writer: where a letter went is not theirs to know
create policy campaign_document_steps_select_holders on public.campaign_document_steps
  for select to authenticated
  using (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']) or private.holds_content_key(document_id));

-- Steps of a member in the running minute. Server only.
create table private.document_step_counts (
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  since timestamptz not null default now(),
  steps integer not null default 1,
  primary key (campaign_id, user_id)
);
create index document_step_counts_user_idx on private.document_step_counts (user_id);
alter table private.document_step_counts enable row level security;
revoke all on private.document_step_counts from public, anon, authenticated;

-- ============================================================
-- Saves that know who holds the document
-- ============================================================

-- save_campaign_content for the outside and the inside of a document. The
-- caller names the number of handovers they loaded: when a member passed the
-- document on in between, nothing is stored. Runs with the caller's rights.
create function private.document_handovers_of(p_content_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select h.handovers from public.campaign_document_handovers h where h.content_id = p_content_id), 0);
$$;

create function private.content_holders(p_content_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(g.recipient_id order by g.recipient_id), '{}')
    from public.campaign_content c
    join public.campaign_content_key_grants g on g.content_id = c.id and g.key_version = c.key_version
   where c.id = p_content_id and g.recipient_kind = 'user';
$$;

-- After a save of a DM role that changed the holders: counts it and notes who did it
create function private.note_document_given(p_content_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_content record;
begin
  select c.id, c.campaign_id, c.kind into v_content from public.campaign_content c where c.id = p_content_id;
  if not found
     or v_content.kind not in ('document', 'document_text')
     or not private.has_campaign_role(v_content.campaign_id, array['owner', 'co_owner', 'dm']) then
    return;
  end if;
  perform private.raise_document_handovers(v_content.id, v_content.campaign_id);
  if v_content.kind = 'document' then
    insert into public.campaign_document_steps as s (document_id, campaign_id, step_by)
    values (v_content.id, v_content.campaign_id, (select auth.uid()))
    on conflict (document_id) do update set step_by = excluded.step_by, stepped_at = now();
  end if;
end;
$$;

create function public.save_campaign_document(
  p_campaign_id uuid,
  p_content_id uuid,
  p_kind text,
  p_visibility text,
  p_key_version integer,
  p_revision integer,
  p_iv bytea,
  p_ciphertext bytea,
  p_signature bytea,
  p_handovers integer,
  p_grants jsonb default '[]'::jsonb
)
returns table (revision integer, handovers integer)
language plpgsql
set search_path = ''
as $$
declare
  v_before uuid[] := '{}';
  v_revision integer;
begin
  if p_kind not in ('document', 'document_text') then
    raise exception 'Only documents' using errcode = '22023';
  end if;
  if p_revision > 1 then
    -- The step of a member takes the same lock
    perform 1 from public.campaign_content c where c.id = p_content_id and c.campaign_id = p_campaign_id for update;
    if not found then
      raise exception 'Content not found' using errcode = '42501';
    end if;
    if private.document_handovers_of(p_content_id) is distinct from p_handovers then
      raise exception 'handover_conflict' using errcode = '40001', detail = 'handover_conflict';
    end if;
    v_before := private.content_holders(p_content_id);
  end if;

  v_revision := public.save_campaign_content(p_campaign_id, p_content_id, p_kind, p_visibility, p_key_version, p_revision, p_iv, p_ciphertext, p_signature, p_grants);

  if v_before is distinct from private.content_holders(p_content_id) then
    perform private.note_document_given(p_content_id);
  end if;
  return query select v_revision,
    case when private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm']) then private.document_handovers_of(p_content_id) else 0 end;
end;
$$;

-- ============================================================
-- The step of a member
-- ============================================================

-- p_receivers: everyone who holds the document afterwards; empty burns it.
-- p_grants: the keys for them, of the outside and the inside ('user' only) and
-- of the new place row (also 'campaign_gm'). Whoever holds it alone may name
-- anyone who plays; when several hold it, one of them can only take it.
create function public.pass_campaign_document(
  p_campaign_id uuid,
  p_document_id uuid,
  p_document_key_version integer,
  p_text_id uuid,
  p_text_key_version integer,
  p_place_id uuid,
  p_place_iv bytea,
  p_place_ciphertext bytea,
  p_place_signature bytea,
  p_receivers uuid[],
  p_grants jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_campaign record;
  v_document public.campaign_content;
  v_text public.campaign_content;
  v_row record;
  v_item jsonb;
  v_content_id uuid;
  v_receivers uuid[];
  v_holders uuid[];
  v_old_place uuid;
  v_steps integer;
begin
  if v_user is null or not private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm', 'player']) then
    raise exception 'Not a player of this campaign' using errcode = '42501';
  end if;
  if p_receivers is null or cardinality(p_receivers) > 60 or array_position(p_receivers, null) is not null
     or jsonb_typeof(p_grants) is distinct from 'array' or jsonb_array_length(p_grants) > 181
     or p_document_id is null or p_text_id is null or p_place_id is null
     or p_document_id = p_text_id or p_place_id in (p_document_id, p_text_id) then
    raise exception 'Malformed step' using errcode = '22023';
  end if;
  if octet_length(p_place_ciphertext) is distinct from 1024 then
    raise exception 'Malformed place' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct r order by r), '{}') into v_receivers from unnest(p_receivers) r;

  select c.is_suspended, c.is_archived into v_campaign from public.campaigns c where c.id = p_campaign_id;
  if v_campaign.is_suspended or v_campaign.is_archived then
    raise exception 'The campaign is not active' using errcode = '23514', detail = 'campaign_inactive';
  end if;
  if not private.documents_enabled(p_campaign_id) then
    raise exception 'The documents are switched off' using errcode = '42501';
  end if;

  -- The row of the count is the lock, so parallel steps count one after the other
  insert into private.document_step_counts as n (campaign_id, user_id)
  values (p_campaign_id, v_user)
  on conflict (campaign_id, user_id) do update
    set steps = case when n.since < now() - interval '1 minute' then 1 else n.steps + 1 end,
        since = case when n.since < now() - interval '1 minute' then now() else n.since end
  returning n.steps into v_steps;
  if v_steps > 20 then
    raise exception 'rate_limited' using errcode = 'PT429', detail = 'document_steps';
  end if;

  -- Always in the order of the ids; whoever comes second finds the new holders
  for v_row in
    select c.id, c.kind from public.campaign_content c
     where c.id in (p_document_id, p_text_id) and c.campaign_id = p_campaign_id
     order by c.id
     for update
  loop
    null;
  end loop;
  select c.* into v_document from public.campaign_content c where c.id = p_document_id and c.campaign_id = p_campaign_id and c.kind = 'document';
  select c.* into v_text from public.campaign_content c where c.id = p_text_id and c.campaign_id = p_campaign_id and c.kind = 'document_text';

  -- One answer for "gone", "never held" and "someone was faster"
  if v_document.id is null or v_text.id is null
     or not private.holds_content_key(p_document_id) or not private.holds_content_key(p_text_id) then
    raise exception 'handover_conflict' using errcode = '40001', detail = 'handover_conflict';
  end if;
  v_holders := private.content_holders(p_document_id);
  if v_document.key_version is distinct from p_document_key_version
     or v_text.key_version is distinct from p_text_key_version
     -- A DM role is just giving it, or that broke off
     or v_holders <> private.content_holders(p_text_id) then
    raise exception 'handover_conflict' using errcode = '40001', detail = 'handover_conflict';
  end if;
  if cardinality(v_holders) > 1 and v_receivers <> array[v_user] then
    raise exception 'Several members hold this document' using errcode = '42501', detail = 'document_shared';
  end if;
  if (
    select count(*) from public.campaign_content_key_grants g
     where g.recipient_kind = 'campaign_gm'
       and ((g.content_id = p_document_id and g.key_version = v_document.key_version)
         or (g.content_id = p_text_id and g.key_version = v_text.key_version))
  ) <> 2 then
    raise exception 'The content key must be granted to the campaign' using errcode = '23514', detail = 'grants_missing';
  end if;

  delete from public.campaign_content_key_grants g
   where g.recipient_kind = 'user'
     and ((g.content_id = p_document_id and (g.key_version <> v_document.key_version or g.recipient_id <> all (v_receivers)))
       or (g.content_id = p_text_id and (g.key_version <> v_text.key_version or g.recipient_id <> all (v_receivers))));

  -- Triggers of campaign_content look at writes of members only; this runs as the owner of the table.
  -- No creator: a later holder would learn from it who passed the document on first.
  insert into public.campaign_content
    (id, campaign_id, creator_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
  values
    (p_place_id, p_campaign_id, null, v_user, 'document_place', 'selected', 1, 1, p_place_iv, p_place_ciphertext, p_place_signature);

  for v_item in select * from jsonb_array_elements(p_grants) loop
    v_content_id := (v_item ->> 'contentId')::uuid;
    if v_content_id is null
       or v_content_id not in (p_document_id, p_text_id, p_place_id)
       or not (
         (v_item ->> 'recipientKind' = 'user' and (v_item ->> 'recipientId')::uuid = any (v_receivers))
         or (v_item ->> 'recipientKind' = 'campaign_gm' and v_content_id = p_place_id)
       ) then
      raise exception 'Malformed grants' using errcode = '22023';
    end if;
    -- Who holds the document already keeps the key they have
    insert into public.campaign_content_key_grants
      (content_id, campaign_id, key_version, recipient_kind, recipient_id, campaign_key_version, wrapped_key)
    values
      (v_content_id, p_campaign_id,
       case v_content_id when p_document_id then v_document.key_version when p_text_id then v_text.key_version else 1 end,
       v_item ->> 'recipientKind', (v_item ->> 'recipientId')::uuid,
       (v_item ->> 'campaignKeyVersion')::integer, decode(v_item ->> 'wrappedKey', 'base64'))
    on conflict (content_id, key_version, recipient_kind, recipient_id) do nothing;
  end loop;

  if private.content_holders(p_document_id) <> v_receivers
     or private.content_holders(p_text_id) <> v_receivers
     or private.content_holders(p_place_id) <> v_receivers
     or not exists (
       select 1 from public.campaign_content_key_grants g
        where g.content_id = p_place_id and g.recipient_kind = 'campaign_gm'
     ) then
    raise exception 'Everyone gets every part' using errcode = '23514', detail = 'grants_missing';
  end if;

  -- Former holders know these keys: the next DM browser renews them
  update public.campaign_content c set rekey_required = true where c.id in (p_document_id, p_text_id);
  perform private.raise_document_handovers(p_document_id, p_campaign_id);
  perform private.raise_document_handovers(p_text_id, p_campaign_id);

  select s.place_id into v_old_place from public.campaign_document_steps s where s.document_id = p_document_id;
  insert into public.campaign_document_steps as s (document_id, campaign_id, step_by, place_id)
  values (p_document_id, p_campaign_id, v_user, p_place_id)
  on conflict (document_id) do update set step_by = excluded.step_by, stepped_at = now(), place_id = excluded.place_id;
  -- A new row for every step instead of a new revision: nothing piles up that tells where the document was
  if v_old_place is not null then
    delete from public.campaign_content c where c.id = v_old_place and c.campaign_id = p_campaign_id and c.kind = 'document_place';
  end if;
end;
$$;

-- After a step: the caller's own keys of secret passages they could read. Not
-- told which document they belong to; never touches anyone else's keys.
create function public.drop_own_passages(p_campaign_id uuid, p_passage_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dropped uuid[];
begin
  if (select auth.uid()) is null or not private.is_campaign_member(p_campaign_id) then
    raise exception 'Not a member' using errcode = '42501';
  end if;
  if p_passage_ids is null or cardinality(p_passage_ids) > 200 then
    raise exception 'Malformed passages' using errcode = '22023';
  end if;
  with gone as (
    delete from public.campaign_content_key_grants g
     using public.campaign_content c
     where c.id = g.content_id
       and c.id = any (p_passage_ids)
       and c.campaign_id = p_campaign_id
       and c.kind = 'text_fragment'
       and g.recipient_kind = 'user'
       and g.recipient_id = (select auth.uid())
    returning g.content_id
  )
  select coalesce(array_agg(distinct content_id), '{}') into v_dropped from gone;
  update public.campaign_content c set rekey_required = true where c.id = any (v_dropped);
  return cardinality(v_dropped);
end;
$$;

-- ============================================================
-- Rights
-- ============================================================

revoke all on function public.save_campaign_document(uuid, uuid, text, text, integer, integer, bytea, bytea, bytea, integer, jsonb) from public, anon;
revoke all on function public.pass_campaign_document(uuid, uuid, integer, uuid, integer, uuid, bytea, bytea, bytea, uuid[], jsonb) from public, anon;
revoke all on function public.drop_own_passages(uuid, uuid[]) from public, anon;
grant execute on function public.save_campaign_document(uuid, uuid, text, text, integer, integer, bytea, bytea, bytea, integer, jsonb) to authenticated;
grant execute on function public.pass_campaign_document(uuid, uuid, integer, uuid, integer, uuid, bytea, bytea, bytea, uuid[], jsonb) to authenticated;
grant execute on function public.drop_own_passages(uuid, uuid[]) to authenticated;

revoke all on function private.raise_document_handovers(uuid, uuid) from public, anon, authenticated;
revoke all on function private.mark_document_received() from public, anon, authenticated;
revoke all on function private.is_later_content_key(uuid, integer) from public, anon;
revoke all on function private.holds_content_key(uuid) from public, anon;
revoke all on function private.document_handovers_of(uuid) from public, anon;
revoke all on function private.content_holders(uuid) from public, anon;
revoke all on function private.note_document_given(uuid) from public, anon;
grant execute on function private.is_later_content_key(uuid, integer) to authenticated;
grant execute on function private.holds_content_key(uuid) to authenticated;
grant execute on function private.document_handovers_of(uuid) to authenticated;
grant execute on function private.content_holders(uuid) to authenticated;
grant execute on function private.note_document_given(uuid) to authenticated;
