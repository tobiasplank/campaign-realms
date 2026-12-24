-- Passing documents on without a DM role (plan
-- 20261221_plan_next_stage/07, phase 3;
-- documentation/20261224_plan_document_handover.md).
--
-- Whoever holds a document alone can give it to others, put it into a party's
-- storage or burn it; when several hold it, one of them can only take it. The
-- key grants stay the only truth about who holds a document. The server learns
-- who took the last step and when, that a document was passed on at all, and
-- that a row 'document_place' belongs to it; never which character or storage
-- is meant, nor anything written on the paper.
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
-- Once passed on, always passed on
-- ============================================================

-- Outsides and insides somebody besides their writer has received. Server only.
create table private.received_documents (
  content_id uuid primary key references public.campaign_content (id) on delete cascade
);
alter table private.received_documents enable row level security;
revoke all on private.received_documents from public, anon, authenticated;

-- A letter is fixed for good from its first receiver on, also when that
-- member leaves the campaign and the grant is gone again
create function private.mark_document_received()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.received_documents (content_id)
  select c.id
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
insert into private.received_documents (content_id)
select c.id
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
       and not exists (select 1 from private.received_documents r where r.content_id = c.id)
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
-- Which outside and inside are one document
-- ============================================================

-- The outside names its inside, but encrypted. Without a note of its own the
-- server would let a member who holds two papers together with others take the
-- inside of one along with the outside of the other, and nobody would see it.
create table private.document_pairs (
  document_id uuid primary key references public.campaign_content (id) on delete cascade,
  text_id uuid not null unique references public.campaign_content (id) on delete cascade
);
alter table private.document_pairs enable row level security;
revoke all on private.document_pairs from public, anon, authenticated;

-- Notes a pair once and for all, when both have the same writer and neither
-- belongs to another part; answers whether the two are a pair. Documents from
-- before this migration are noted with their next save or their first step.
-- With `p_correct` a DM role, who reads the outside and so knows its inside,
-- puts a wrong note right.
create function private.pair_document(p_document_id uuid, p_text_id uuid, p_correct boolean default false)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_correct then
    delete from private.document_pairs p
     using public.campaign_content d, public.campaign_content t
     where (p.document_id = p_document_id or p.text_id = p_text_id)
       and (p.document_id, p.text_id) <> (p_document_id, p_text_id)
       and d.id = p_document_id
       and d.kind = 'document'
       and t.id = p_text_id
       and t.kind = 'document_text'
       and t.campaign_id = d.campaign_id
       and t.creator_id is not distinct from d.creator_id
       and private.has_campaign_role(d.campaign_id, array['owner', 'co_owner', 'dm']);
  end if;
  insert into private.document_pairs (document_id, text_id)
  select d.id, t.id
    from public.campaign_content d
    join public.campaign_content t on t.campaign_id = d.campaign_id and t.creator_id is not distinct from d.creator_id
   where d.id = p_document_id
     and d.kind = 'document'
     and t.id = p_text_id
     and t.kind = 'document_text'
     and (d.creator_id = (select auth.uid())
       or private.has_campaign_role(d.campaign_id, array['owner', 'co_owner', 'dm'])
       or (private.holds_content_key(d.id) and private.holds_content_key(t.id)))
  on conflict do nothing;
  return exists (select 1 from private.document_pairs p where p.document_id = p_document_id and p.text_id = p_text_id);
end;
$$;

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
  action text not null check (action in ('step', 'passages')),
  since timestamptz not null default now(),
  steps integer not null default 1,
  primary key (campaign_id, user_id, action)
);
create index document_step_counts_user_idx on private.document_step_counts (user_id);
alter table private.document_step_counts enable row level security;
revoke all on private.document_step_counts from public, anon, authenticated;

-- Twenty a minute of each action. The row of the count is the lock, so
-- parallel calls count one after the other.
create function private.count_document_step(p_campaign_id uuid, p_action text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_steps integer;
begin
  insert into private.document_step_counts as n (campaign_id, user_id, action)
  values (p_campaign_id, (select auth.uid()), p_action)
  on conflict (campaign_id, user_id, action) do update
    set steps = case when n.since < now() - interval '1 minute' then 1 else n.steps + 1 end,
        since = case when n.since < now() - interval '1 minute' then now() else n.since end
  returning n.steps into v_steps;
  if v_steps > 20 then
    raise exception 'rate_limited' using errcode = 'PT429', detail = 'document_steps';
  end if;
end;
$$;

-- ============================================================
-- Signals only for those it concerns
-- ============================================================

-- A step is one transaction with a pattern of its own (a row more, two
-- changed, one gone). Sent to the whole campaign, everyone could see that a
-- paper of others just changed hands. So signals about documents and their
-- seals go to the DM roles and to whoever holds the document before or after
-- the change, on their own topics. The table 'campaign_document_steps' stands
-- for the outside of a document, so counting the unread ones needs no look
-- after every other save.
create function private.announce_document_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  v_campaign uuid := (v_row ->> 'campaign_id')::uuid;
  v_content uuid := coalesce(v_row ->> 'text_id', v_row ->> 'id')::uuid;
  v_user uuid;
begin
  for v_user in
    -- Every key version: a save removes the older ones only after this trigger
    select g.recipient_id from public.campaign_content_key_grants g where g.content_id = v_content and g.recipient_kind = 'user'
    union
    select c.owner_id from public.campaigns c where c.id = v_campaign
    union
    select m.user_id from public.campaign_members m where m.campaign_id = v_campaign and m.role in ('co_owner', 'dm')
  loop
    continue when v_user is null;
    perform realtime.send(jsonb_build_object('table', tg_table_name, 'op', tg_op, 'campaign', v_campaign), 'change', 'user:' || v_user::text, true);
    if v_row ->> 'kind' = 'document' then
      perform realtime.send(jsonb_build_object('table', 'campaign_document_steps', 'op', tg_op, 'campaign', v_campaign), 'change', 'user:' || v_user::text, true);
    end if;
  end loop;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger broadcast_change on public.campaign_content;
create trigger broadcast_change
  after insert or update on public.campaign_content
  for each row when (new.kind not in ('document', 'document_text', 'document_secret', 'document_place'))
  execute function private.broadcast_change();
create trigger broadcast_removal
  after delete on public.campaign_content
  for each row when (old.kind not in ('document', 'document_text', 'document_secret', 'document_place'))
  execute function private.broadcast_change();
-- Runs before archive_campaign_content (triggers go by name), which removes the grants of older keys
create trigger announce_document_change
  after insert or update on public.campaign_content
  for each row when (new.kind in ('document', 'document_text', 'document_secret', 'document_place'))
  execute function private.announce_document_change();
-- Before: the grants go with the row
create trigger announce_document_removal
  before delete on public.campaign_content
  for each row when (old.kind in ('document', 'document_text', 'document_secret', 'document_place'))
  execute function private.announce_document_change();

drop trigger broadcast_change on public.campaign_document_seals;
create trigger announce_document_change
  after insert or update on public.campaign_document_seals
  for each row execute function private.announce_document_change();

-- ============================================================
-- Saves that know who holds the document
-- ============================================================

-- save_campaign_content for the outside and the inside of a document. The
-- caller names the members who hold it on their page: when one of them passed
-- it on in between, nothing is stored, otherwise a page that is out of date
-- would hand the new key to a former holder. Runs with the caller's rights.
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

-- After a save of a DM role that changed the holders of the outside, which makes a document visible: notes who did it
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
     or v_content.kind <> 'document'
     or not private.has_campaign_role(v_content.campaign_id, array['owner', 'co_owner', 'dm']) then
    return;
  end if;
  insert into public.campaign_document_steps as s (document_id, campaign_id, step_by)
  values (v_content.id, v_content.campaign_id, (select auth.uid()))
  on conflict (document_id) do update set step_by = excluded.step_by, stepped_at = now();
end;
$$;

-- A new row is announced before its keys are there, so its receivers hear of it here
create function private.announce_new_document(p_content_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_content record;
  v_user uuid;
begin
  select c.id, c.campaign_id, c.kind into v_content
    from public.campaign_content c
   where c.id = p_content_id and c.kind in ('document', 'document_text') and c.creator_id = (select auth.uid());
  if not found then
    return;
  end if;
  foreach v_user in array private.content_holders(p_content_id) loop
    continue when v_user = (select auth.uid());
    perform realtime.send(jsonb_build_object('table', 'campaign_content', 'op', 'INSERT', 'campaign', v_content.campaign_id), 'change', 'user:' || v_user::text, true);
    if v_content.kind = 'document' then
      perform realtime.send(jsonb_build_object('table', 'campaign_document_steps', 'op', 'INSERT', 'campaign', v_content.campaign_id), 'change', 'user:' || v_user::text, true);
    end if;
  end loop;
end;
$$;

-- p_text_id: the inside, with every save of an outside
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
  p_holders uuid[],
  p_grants jsonb default '[]'::jsonb,
  p_text_id uuid default null
)
returns integer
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
    v_before := private.content_holders(p_content_id);
    if v_before is distinct from (select coalesce(array_agg(distinct h order by h), '{}') from unnest(p_holders) h) then
      raise exception 'handover_conflict' using errcode = '40001', detail = 'handover_conflict';
    end if;
  end if;

  v_revision := public.save_campaign_content(p_campaign_id, p_content_id, p_kind, p_visibility, p_key_version, p_revision, p_iv, p_ciphertext, p_signature, p_grants);

  if v_before is distinct from private.content_holders(p_content_id) then
    perform private.note_document_given(p_content_id);
  end if;
  if p_kind = 'document' and p_text_id is not null then
    perform private.pair_document(p_content_id, p_text_id, true);
  end if;
  if p_revision = 1 then
    perform private.announce_new_document(p_content_id);
  end if;
  return v_revision;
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

  perform private.count_document_step(p_campaign_id, 'step');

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
  if not private.pair_document(p_document_id, p_text_id) then
    raise exception 'The parts of two documents' using errcode = '42501';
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

  -- Former holders know these keys: the next DM browser renews them. While both
  -- the former and the new ones have theirs, so that the signal reaches all.
  update public.campaign_content c set rekey_required = true where c.id in (p_document_id, p_text_id);

  delete from public.campaign_content_key_grants g
   where g.recipient_kind = 'user'
     and ((g.content_id = p_document_id and (g.key_version <> v_document.key_version or g.recipient_id <> all (v_receivers)))
       or (g.content_id = p_text_id and (g.key_version <> v_text.key_version or g.recipient_id <> all (v_receivers))));

  if private.content_holders(p_document_id) <> v_receivers
     or private.content_holders(p_text_id) <> v_receivers
     or private.content_holders(p_place_id) <> v_receivers
     or not exists (
       select 1 from public.campaign_content_key_grants g
        where g.content_id = p_place_id and g.recipient_kind = 'campaign_gm'
     ) then
    raise exception 'Everyone gets every part' using errcode = '23514', detail = 'grants_missing';
  end if;

  -- Also between two own characters: from the first step on it is a passed on letter
  insert into private.received_documents (content_id) values (p_document_id), (p_text_id) on conflict do nothing;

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
  perform private.count_document_step(p_campaign_id, 'passages');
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

revoke all on function public.save_campaign_document(uuid, uuid, text, text, integer, integer, bytea, bytea, bytea, uuid[], jsonb, uuid) from public, anon;
revoke all on function public.pass_campaign_document(uuid, uuid, integer, uuid, integer, uuid, bytea, bytea, bytea, uuid[], jsonb) from public, anon;
revoke all on function public.drop_own_passages(uuid, uuid[]) from public, anon;
grant execute on function public.save_campaign_document(uuid, uuid, text, text, integer, integer, bytea, bytea, bytea, uuid[], jsonb, uuid) to authenticated;
grant execute on function public.pass_campaign_document(uuid, uuid, integer, uuid, integer, uuid, bytea, bytea, bytea, uuid[], jsonb) to authenticated;
grant execute on function public.drop_own_passages(uuid, uuid[]) to authenticated;

revoke all on function private.announce_document_change() from public, anon, authenticated;
revoke all on function private.mark_document_received() from public, anon, authenticated;
revoke all on function private.is_later_content_key(uuid, integer) from public, anon;
revoke all on function private.holds_content_key(uuid) from public, anon;
revoke all on function private.content_holders(uuid) from public, anon;
revoke all on function private.note_document_given(uuid) from public, anon;
revoke all on function private.pair_document(uuid, uuid, boolean) from public, anon;
revoke all on function private.count_document_step(uuid, text) from public, anon, authenticated;
revoke all on function private.announce_new_document(uuid) from public, anon;
grant execute on function private.pair_document(uuid, uuid, boolean) to authenticated;
grant execute on function private.announce_new_document(uuid) to authenticated;
grant execute on function private.is_later_content_key(uuid, integer) to authenticated;
grant execute on function private.holds_content_key(uuid) to authenticated;
grant execute on function private.content_holders(uuid) to authenticated;
grant execute on function private.note_document_given(uuid) to authenticated;
