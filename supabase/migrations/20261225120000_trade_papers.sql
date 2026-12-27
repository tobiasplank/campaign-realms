-- Papers on the table of a trade (plan documentation/20261221_plan_next_stage/07,
-- phase 3). Nobody gets a key before the goods change hands: the page of a
-- Dungeon Master that checks the trade hands the paper over in the same
-- transaction as the coins and items.
--
-- Order of locks, as in 20261225110000_storage_counts.sql: campaign, characters,
-- trade, chests, documents, entries, storage usage, log.
--
-- Additive for the release before: its calls name no papers.

-- ============================================================
-- 1. Papers on the table
-- ============================================================

-- Never readable by members: they ask campaign_trade_papers(), which names the
-- document only to the side that laid it down and to DM roles. The words on
-- the envelope are sealed for both sides and the DM roles. Charged to nobody's
-- storage ([DB-2]): every row has a fixed size, there are at most five a side,
-- and they go with the trade.
create table private.trade_papers (
  id uuid primary key,
  trade_id uuid not null references public.campaign_trades (id) on delete cascade,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  side text not null check (side in ('from', 'to')),
  -- Null once the document is deleted: the trade then fails, it never goes on without the paper
  document_id uuid unique references public.campaign_content (id) on delete set null,
  text_id uuid references public.campaign_content (id) on delete set null,
  label_iv bytea not null check (octet_length(label_iv) = 12),
  label bytea not null check (octet_length(label) = 1024),
  label_signature bytea not null check (octet_length(label_signature) <= 8192),
  label_author uuid references public.profiles (id) on delete set null,
  from_wrapped_key bytea not null check (octet_length(from_wrapped_key) <= 2048),
  to_wrapped_key bytea not null check (octet_length(to_wrapped_key) <= 2048),
  dm_wrapped_key bytea not null check (octet_length(dm_wrapped_key) <= 2048),
  dm_key_version integer not null,
  created_at timestamptz not null default now()
);
create index trade_papers_trade_idx on private.trade_papers (trade_id);
create index trade_papers_campaign_idx on private.trade_papers (campaign_id);
create index trade_papers_text_idx on private.trade_papers (text_id) where text_id is not null;
create index trade_papers_label_author_idx on private.trade_papers (label_author) where label_author is not null;
alter table private.trade_papers enable row level security;
revoke all on private.trade_papers from public, anon, authenticated;

-- Holds the rows of documents until the transaction ends. A statement of its
-- own: what the caller reads next is what the one before left. The rows of
-- their places follow: a step deletes them after it has charged the storage,
-- and whoever writes a key for one holds them the other way round.
create function private.hold_documents(p_campaign_id uuid, p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.campaign_content c
    where c.campaign_id = p_campaign_id and c.id = any (p_ids) and c.kind in ('document', 'document_text')
    order by c.id
      for update;
  perform 1 from public.campaign_content c
    where c.campaign_id = p_campaign_id and c.kind = 'document_place'
      and c.id in (select s.place_id from public.campaign_document_steps s where s.document_id = any (p_ids))
    order by c.id
      for update;
end;
$$;

-- The rows named by papers a page lays down, at most five papers
create function private.paper_ids(p_papers jsonb)
returns uuid[]
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_papers is null then
    return '{}';
  end if;
  if jsonb_typeof(p_papers) is distinct from 'array' or jsonb_array_length(p_papers) > 5 then
    raise exception 'Malformed papers' using errcode = '22023';
  end if;
  return array(
    select i.id from jsonb_array_elements(p_papers) p
      cross join lateral (values ((p ->> 'documentId')::uuid), ((p ->> 'textId')::uuid)) i (id)
     where i.id is not null);
end;
$$;

-- All papers of the caller's side; replaces what that side had on the table
create function private.lay_trade_papers(p_trade public.campaign_trades, p_side text, p_papers jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_paper jsonb;
  v_document uuid;
  v_text uuid;
  v_holders uuid[];
begin
  -- The callers held these rows, paper_ids() checked the shape
  if jsonb_array_length(p_papers) > 0 and not private.documents_enabled(p_trade.campaign_id) then
    raise exception 'The documents are switched off' using errcode = '42501';
  end if;
  -- What a person of the DM roles carries has no key of its own: they give and take papers by hand
  if jsonb_array_length(p_papers) > 0 and (
    select count(*) from public.characters c where c.id in (p_trade.from_character_id, p_trade.to_character_id) and c.kind = 'pc'
  ) <> 2 then
    raise exception 'Papers are traded between player characters' using errcode = '22023', detail = 'papers';
  end if;
  delete from private.trade_papers p where p.trade_id = p_trade.id and p.side = p_side;
  for v_paper in select * from jsonb_array_elements(p_papers) loop
    v_document := (v_paper ->> 'documentId')::uuid;
    v_text := (v_paper ->> 'textId')::uuid;
    v_holders := private.content_holders(v_document);
    -- Whoever lays it down plays the character and holds it, alone: the same rule as when it is
    -- handed over. 'selected', because nobody else could read the row afterwards. One answer for all else.
    if not exists (select 1 from public.campaign_content c where c.id = v_document and c.campaign_id = p_trade.campaign_id and c.kind = 'document' and c.visibility = 'selected')
       or not exists (select 1 from public.campaign_content c where c.id = v_text and c.campaign_id = p_trade.campaign_id and c.kind = 'document_text' and c.visibility = 'selected')
       or v_user is distinct from private.character_reader(case p_side when 'from' then p_trade.from_character_id else p_trade.to_character_id end)
       or v_holders <> array[v_user]
       or private.content_holders(v_text) <> v_holders
       or not private.pair_document(v_document, v_text) then
      raise exception 'handover_conflict' using errcode = '40001', detail = 'handover_conflict';
    end if;
    insert into private.trade_papers
      (id, trade_id, campaign_id, side, document_id, text_id, label_iv, label, label_signature, label_author,
       from_wrapped_key, to_wrapped_key, dm_wrapped_key, dm_key_version)
    values
      ((v_paper ->> 'id')::uuid, p_trade.id, p_trade.campaign_id, p_side, v_document, v_text,
       decode(v_paper ->> 'iv', 'base64'), decode(v_paper ->> 'ciphertext', 'base64'), decode(v_paper ->> 'signature', 'base64'), v_user,
       decode(v_paper ->> 'fromWrappedKey', 'base64'), decode(v_paper ->> 'toWrappedKey', 'base64'),
       decode(v_paper ->> 'dmWrappedKey', 'base64'), (v_paper ->> 'dmKeyVersion')::integer);
  end loop;
exception
  -- Already on another table
  when unique_violation then
    raise exception 'paper_on_table' using errcode = '23505', detail = 'paper_on_table';
end;
$$;

-- What lies on the tables of a character. The other side never gets an id of the document.
create function public.campaign_trade_papers(p_campaign_id uuid, p_character_id uuid)
returns table (id uuid, trade_id uuid, distribution_id uuid, side text, document_id uuid, gone boolean, label_iv bytea, label bytea, label_signature bytea, label_author uuid, wrapped_key bytea, dm_key_version integer)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.trade_id, t.distribution_id, p.side,
         case when mine.dm or mine.side = p.side then p.document_id end,
         p.document_id is null,
         p.label_iv, p.label, p.label_signature, p.label_author,
         case when mine.dm then p.dm_wrapped_key when mine.side = 'from' then p.from_wrapped_key else p.to_wrapped_key end,
         case when mine.dm then p.dm_key_version end
    from private.trade_papers p
    join public.campaign_trades t on t.id = p.trade_id
    cross join lateral (
      select private.has_campaign_role(t.campaign_id, array['owner', 'co_owner', 'dm']) as dm, private.trade_side(t) as side
    ) mine
   where t.campaign_id = p_campaign_id
     and p_character_id in (t.from_character_id, t.to_character_id)
     and private.is_campaign_member(t.campaign_id)
     and (mine.dm or mine.side is not null)
   order by p.created_at, p.id;
$$;

-- ============================================================
-- 2. One way for a document to move
-- ============================================================

/*
 * The body of pass_campaign_document from its locks on, for a named giver.
 * p_by: whoever gives it.
 * The caller has checked the caller's right. Fails as a whole, so whoever
 * moves goods beside it moves nothing either.
 */
create function private.move_document(
  p_campaign_id uuid, p_by uuid,
  p_document_id uuid, p_document_key_version integer,
  p_text_id uuid, p_text_key_version integer,
  p_place_id uuid, p_place_iv bytea, p_place_ciphertext bytea, p_place_signature bytea,
  p_receivers uuid[], p_grants jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_document public.campaign_content;
  v_text public.campaign_content;
  v_item jsonb;
  v_content_id uuid;
  v_receivers uuid[];
  v_holders uuid[];
  v_old_place uuid;
begin
  if p_receivers is null or cardinality(p_receivers) > 60 or array_position(p_receivers, null) is not null
     or jsonb_typeof(p_grants) is distinct from 'array' or jsonb_array_length(p_grants) > 181
     or p_document_id is null or p_text_id is null or p_place_id is null
     or p_document_id = p_text_id or p_place_id in (p_document_id, p_text_id)
     or octet_length(p_place_ciphertext) is distinct from 1024 then
    raise exception 'Malformed step' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct r order by r), '{}') into v_receivers from unnest(p_receivers) r;

  -- Always in the order of the ids; whoever comes second finds the new holders
  perform 1 from public.campaign_content c
    where c.id in (p_document_id, p_text_id) and c.campaign_id = p_campaign_id
    order by c.id for update;
  select c.* into v_document from public.campaign_content c where c.id = p_document_id and c.campaign_id = p_campaign_id and c.kind = 'document';
  select c.* into v_text from public.campaign_content c where c.id = p_text_id and c.campaign_id = p_campaign_id and c.kind = 'document_text';
  v_holders := private.content_holders(p_document_id);
  -- One answer for "gone", "never held" and "someone was faster"
  if v_document.id is null or v_text.id is null
     or v_document.key_version is distinct from p_document_key_version
     or v_text.key_version is distinct from p_text_key_version
     -- Otherwise the receivers could never read the rows
     or v_document.visibility <> 'selected' or v_text.visibility <> 'selected'
     or v_holders <> private.content_holders(p_text_id)
     or p_by is null or p_by <> all (v_holders) then
    raise exception 'handover_conflict' using errcode = '40001', detail = 'handover_conflict';
  end if;
  if not private.pair_document(p_document_id, p_text_id) then
    raise exception 'The parts of two documents' using errcode = '42501';
  end if;
  if cardinality(v_holders) > 1 and v_receivers <> array[p_by] then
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

  insert into public.campaign_content
    (id, campaign_id, creator_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
  values
    (p_place_id, p_campaign_id, null, (select auth.uid()), 'document_place', 'selected', 1, 1, p_place_iv, p_place_ciphertext, p_place_signature);

  for v_item in select * from jsonb_array_elements(p_grants) loop
    v_content_id := (v_item ->> 'contentId')::uuid;
    if v_content_id is null
       or v_content_id not in (p_document_id, p_text_id, p_place_id)
       or not coalesce(
         (v_item ->> 'recipientKind' = 'user' and (v_item ->> 'recipientId')::uuid = any (v_receivers))
         or (v_item ->> 'recipientKind' = 'campaign_gm' and v_content_id = p_place_id), false) then
      raise exception 'Malformed grants' using errcode = '22023';
    end if;
    insert into public.campaign_content_key_grants
      (content_id, campaign_id, key_version, recipient_kind, recipient_id, campaign_key_version, wrapped_key)
    values
      (v_content_id, p_campaign_id,
       case v_content_id when p_document_id then v_document.key_version when p_text_id then v_text.key_version else 1 end,
       v_item ->> 'recipientKind', (v_item ->> 'recipientId')::uuid,
       (v_item ->> 'campaignKeyVersion')::integer, decode(v_item ->> 'wrappedKey', 'base64'))
    on conflict (content_id, key_version, recipient_kind, recipient_id) do nothing;
  end loop;

  -- While both the former and the new holders have their keys, so that the signal reaches all
  update public.campaign_content c set rekey_required = true where c.id in (p_document_id, p_text_id);
  delete from public.campaign_content_key_grants g
   where g.recipient_kind = 'user'
     and ((g.content_id = p_document_id and (g.key_version <> v_document.key_version or g.recipient_id <> all (v_receivers)))
       or (g.content_id = p_text_id and (g.key_version <> v_text.key_version or g.recipient_id <> all (v_receivers))));

  if private.content_holders(p_document_id) <> v_receivers
     or private.content_holders(p_text_id) <> v_receivers
     or private.content_holders(p_place_id) <> v_receivers
     or not exists (select 1 from public.campaign_content_key_grants g where g.content_id = p_place_id and g.recipient_kind = 'campaign_gm') then
    raise exception 'Everyone gets every part' using errcode = '23514', detail = 'grants_missing';
  end if;

  insert into private.received_documents (content_id) values (p_document_id), (p_text_id) on conflict do nothing;
  select s.place_id into v_old_place from public.campaign_document_steps s where s.document_id = p_document_id;
  insert into public.campaign_document_steps as s (document_id, campaign_id, step_by, place_id)
  values (p_document_id, p_campaign_id, p_by, p_place_id)
  on conflict (document_id) do update set step_by = excluded.step_by, stepped_at = now(), place_id = excluded.place_id;
  if v_old_place is not null then
    delete from public.campaign_content c where c.id = v_old_place and c.campaign_id = p_campaign_id and c.kind = 'document_place';
  end if;
end;
$$;

/* The same as one jsonb step, as DM pages send it with a trade */
create function private.move_document_step(p_campaign_id uuid, p_by uuid, p_step jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.move_document(
    p_campaign_id, p_by,
    (p_step ->> 'documentId')::uuid, (p_step ->> 'documentKeyVersion')::integer,
    (p_step ->> 'textId')::uuid, (p_step ->> 'textKeyVersion')::integer,
    (p_step ->> 'placeId')::uuid, decode(p_step ->> 'iv', 'base64'), decode(p_step ->> 'ciphertext', 'base64'), decode(p_step ->> 'signature', 'base64'),
    array(select r::uuid from jsonb_array_elements_text(p_step -> 'receivers') r), p_step -> 'grants');
$$;

-- As before, and: what lies on a table is taken back there first
create or replace function public.pass_campaign_document(
  p_campaign_id uuid, p_document_id uuid, p_document_key_version integer, p_text_id uuid, p_text_key_version integer,
  p_place_id uuid, p_place_iv bytea, p_place_ciphertext bytea, p_place_signature bytea, p_receivers uuid[], p_grants jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null or not private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm', 'player']) then
    raise exception 'Not a player of this campaign' using errcode = '42501';
  end if;
  if exists (select 1 from public.campaigns c where c.id = p_campaign_id and (c.is_suspended or c.is_archived)) then
    raise exception 'The campaign is not active' using errcode = '23514', detail = 'campaign_inactive';
  end if;
  if not private.documents_enabled(p_campaign_id) then
    raise exception 'The documents are switched off' using errcode = '42501';
  end if;
  perform private.count_document_step(p_campaign_id, 'step');
  -- Held before the look at the tables: a paper laid down meanwhile is seen
  perform private.hold_documents(p_campaign_id, array[p_document_id, p_text_id]);
  -- Said only to whoever holds it; everyone else gets the one answer of move_document
  if private.holds_content_key(p_document_id) and exists (select 1 from private.trade_papers p where p.document_id = p_document_id) then
    raise exception 'paper_on_table' using errcode = '23505', detail = 'paper_on_table';
  end if;
  perform private.move_document(p_campaign_id, v_user, p_document_id, p_document_key_version, p_text_id, p_text_key_version,
    p_place_id, p_place_iv, p_place_ciphertext, p_place_signature, p_receivers, p_grants);
end;
$$;

-- What lies on a table stays as it is: whoever wrote the paper can't change its
-- words once the other side has agreed. A trigger, so that it holds for every
-- way a row is saved. DM roles may, and handing over changes no words. The same
-- once somebody else has received it, for a save that waited for the step.
create function private.keep_paper_on_table()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or private.has_campaign_role(new.campaign_id, array['owner', 'co_owner', 'dm']) then
    return new;
  end if;
  if exists (select 1 from private.trade_papers p where p.document_id = new.id or p.text_id = new.id) then
    raise exception 'paper_on_table' using errcode = '23505', detail = 'paper_on_table';
  end if;
  if exists (select 1 from private.received_documents r where r.content_id = new.id) then
    raise exception 'handover_conflict' using errcode = '40001', detail = 'handover_conflict';
  end if;
  return new;
end;
$$;
create trigger keep_paper_on_table
  before update on public.campaign_content
  for each row
  when (new.kind in ('document', 'document_text') and new.ciphertext is distinct from old.ciphertext)
  execute function private.keep_paper_on_table();

-- The policy that keeps a writer from deleting what was handed on reads the state
-- from before a wait. This looks again once the row is held, so that a paper
-- given away at the same moment stays whole. Like the policy, it says nothing.
create function private.keep_received_document()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and exists (select 1 from private.received_documents r where r.content_id = old.id)
     and exists (select 1 from public.campaigns c where c.id = old.campaign_id)
     and not private.has_campaign_role(old.campaign_id, array['owner', 'co_owner', 'dm']) then
    return null;
  end if;
  return old;
end;
$$;
-- Named to run before announce_document_removal: nobody hears of a removal that doesn't happen
create trigger a_keep_received_document
  before delete on public.campaign_content
  for each row
  when (old.kind in ('document', 'document_text'))
  execute function private.keep_received_document();

-- ============================================================
-- 3. The trade
-- ============================================================

-- The new parameter has a default, so the release before calls them as it does today
drop function public.open_character_trade(uuid, uuid, uuid, jsonb);
create function public.open_character_trade(p_campaign_id uuid, p_from uuid, p_to uuid, p_entries jsonb, p_papers jsonb default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_trade public.campaign_trades;
  v_distribution uuid;
begin
  perform 1 from public.campaigns c where c.id = p_campaign_id for key share;
  perform private.hold_characters(array[p_from, p_to]);
  if not private.is_campaign_member(p_campaign_id) then
    raise exception 'Members only' using errcode = '42501';
  end if;
  if p_from = p_to then
    raise exception 'A trade needs two characters' using errcode = '22023', detail = 'characters';
  end if;
  if (select count(*) from public.characters ch where ch.id in (p_from, p_to) and ch.campaign_id = p_campaign_id) <> 2 then
    raise exception 'Both characters belong to this campaign' using errcode = '23514', detail = 'character_not_in_campaign';
  end if;
  if not private.acts_for_character(p_from) then
    raise exception 'Members trade for characters they play' using errcode = '42501';
  end if;
  if private.acts_for_character(p_to) then
    raise exception 'A trade needs another side' using errcode = '22023', detail = 'same_side';
  end if;
  if (select count(*) from public.campaign_trades t where t.status = 'open' and p_from in (t.from_character_id, t.to_character_id)) >= 20 then
    raise exception 'Too many open trades' using errcode = '23514', detail = 'too_many_trades';
  end if;

  perform private.hold_documents(p_campaign_id, private.paper_ids(p_papers));
  v_distribution := private.insert_trade_pair(p_campaign_id, p_from, p_to, p_entries);
  insert into public.campaign_trades (campaign_id, from_character_id, to_character_id, created_by, distribution_id, changed_by_side)
  values (p_campaign_id, p_from, p_to, v_uid, v_distribution, 'from')
  returning * into v_trade;
  if p_papers is not null then
    perform private.lay_trade_papers(v_trade, 'from', p_papers);
  end if;

  perform private.write_campaign_log(p_campaign_id, 'inventory', 'inventory.trade_offered', p_to);
  return v_trade.id;
end;
$$;

drop function public.revise_character_trade(uuid, uuid, jsonb);
-- p_papers: every paper of the caller's side, null leaves them. The other side's never change here.
create function public.revise_character_trade(p_trade_id uuid, p_distribution_id uuid, p_entries jsonb, p_papers jsonb default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trade public.campaign_trades;
  v_side text;
  v_distribution uuid;
begin
  perform 1 from public.campaigns c where c.id = (select t.campaign_id from public.campaign_trades t where t.id = p_trade_id) for key share;
  perform private.hold_characters(array(select unnest(array[t.from_character_id, t.to_character_id]) from public.campaign_trades t where t.id = p_trade_id));
  select * into v_trade from public.campaign_trades t where t.id = p_trade_id for update;
  if v_trade.id is null or v_trade.status <> 'open' then
    raise exception 'No open trade' using errcode = 'P0002', detail = 'trade_not_found';
  end if;
  v_side := private.trade_side(v_trade);
  if v_side is null then
    raise exception 'Only the two sides change a trade' using errcode = '42501';
  end if;
  if v_trade.distribution_id <> p_distribution_id then
    raise exception 'The trade changed meanwhile' using errcode = '40001', detail = 'trade_changed';
  end if;
  perform private.hold_documents(v_trade.campaign_id, private.paper_ids(p_papers));

  update public.campaign_inventory_entries
     set status = 'withdrawn', decided_at = now(), decided_by = (select auth.uid())
   where distribution_id = v_trade.distribution_id and status = 'pending' and campaign_id = v_trade.campaign_id;
  v_distribution := private.insert_trade_pair(v_trade.campaign_id, v_trade.from_character_id, v_trade.to_character_id, p_entries);
  if p_papers is not null then
    perform private.lay_trade_papers(v_trade, v_side, p_papers);
  end if;
  update public.campaign_trades
     set distribution_id = v_distribution, changed_by_side = v_side,
         from_confirmed = false, to_confirmed = false, updated_at = now()
   where id = p_trade_id;
  return v_distribution;
end;
$$;

-- Trades with papers always wait for a DM page, also between characters of DM roles: it hands the keys over
create or replace function private.await_transfer_check(p_distribution_id uuid, p_campaign_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
      from public.campaign_inventory_entries e
      join public.campaign_inventory_parties p on p.entry_id = e.id and p.character_id is not null
     where e.distribution_id = p_distribution_id and e.campaign_id = p_campaign_id
       and not private.user_has_campaign_role(p_campaign_id, private.character_reader(p.character_id), array['owner', 'co_owner', 'dm'])
  ) or exists (
    select 1 from private.trade_papers p join public.campaign_trades t on t.id = p.trade_id where t.distribution_id = p_distribution_id and t.campaign_id = p_campaign_id
  ) then
    perform set_config('app.inventory_check', 'on', true);
    update public.campaign_inventory_entries
       set check_state = 'waiting'
     where distribution_id = p_distribution_id and campaign_id = p_campaign_id and status = 'applied';
    perform set_config('app.inventory_check', 'off', true);
  end if;
end;
$$;

-- confirm_character_trade and cancel_character_trade stay as they are.

-- However a trade ends without its goods, also when a character leaves: its papers are free again
create function private.clear_trade_papers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.trade_papers p where p.trade_id = new.id;
  return null;
end;
$$;
create trigger clear_trade_papers
  after update of status on public.campaign_trades
  for each row
  when (new.status = 'cancelled' and old.status is distinct from new.status)
  execute function private.clear_trade_papers();

-- As in 20261224220000_documents.sql, and: the inside is held first, so whoever
-- hands the document over at the same moment does it before or after. The right
-- is asked again then: only who still has it breaks its seal.
create or replace function public.break_campaign_document_seal(p_campaign_id uuid, p_text_id uuid)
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
  perform private.hold_documents(p_campaign_id, array[p_text_id]);
  if not private.holds_document_text(p_text_id) then
    raise exception 'Not your document' using errcode = '42501';
  end if;

  update public.campaign_document_seals s
     set broken_by = (select auth.uid()), broken_at = now()
   where s.text_id = p_text_id and s.broken_at is null;

  return query
    select s.sealed_at, s.broken_by, s.broken_at from public.campaign_document_seals s where s.text_id = p_text_id;
end;
$$;

drop function public.check_inventory_transfer(uuid, boolean);
/*
 * As in 20261225110000_storage_counts.sql; a confirmed trade with papers also names one step for each of
 * them (p_papers: [{ paperId, documentRevision, sealed, step }]). Without them,
 * when one paper no longer lies with its giver, or when its outside or its
 * seal is no longer what the page compared, nothing is booked and the page
 * looks again.
 */
create function public.check_inventory_transfer(p_distribution_id uuid, p_confirmed boolean, p_papers jsonb default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_campaign uuid;
  v_character uuid;
  v_trade public.campaign_trades;
  v_paper private.trade_papers;
  v_item jsonb;
  v_step jsonb;
  v_giver uuid;
  v_receiver uuid;
  v_dms constant text[] := array['owner', 'co_owner', 'dm'];
begin
  select e.campaign_id into v_campaign
    from public.campaign_inventory_entries e
   where e.distribution_id = p_distribution_id and e.check_state = 'waiting'
   limit 1;
  if v_campaign is null then
    return false;
  end if;
  if not private.has_campaign_role(v_campaign, v_dms) then
    raise exception 'Only DM roles check transfers' using errcode = '42501';
  end if;
  perform private.lock_storages(
    v_campaign,
    array(
      select distinct p.character_id from public.campaign_inventory_parties p
        join public.campaign_inventory_entries e on e.id = p.entry_id
       where e.distribution_id = p_distribution_id and e.campaign_id = v_campaign and p.character_id is not null),
    array(
      select distinct e.party_id from public.campaign_inventory_entries e
       where e.distribution_id = p_distribution_id and e.campaign_id = v_campaign and e.party_id is not null)
  );
  perform private.hold_documents(v_campaign, array(
    select i.id from private.trade_papers p
      join public.campaign_trades t on t.id = p.trade_id
      cross join lateral (values (p.document_id), (p.text_id)) i (id)
     where t.distribution_id = p_distribution_id and t.campaign_id = v_campaign and i.id is not null));
  perform private.hold_inventory_entries(p_distribution_id);
  -- Another browser may have checked it while this one waited
  if not exists (
    select 1 from public.campaign_inventory_entries e
     where e.distribution_id = p_distribution_id and e.campaign_id = v_campaign and e.check_state = 'waiting'
  ) then
    return false;
  end if;
  select p.character_id into v_character
    from public.campaign_inventory_parties p
    join public.campaign_inventory_entries e on e.id = p.entry_id
   where e.distribution_id = p_distribution_id and e.campaign_id = v_campaign and p.character_id is not null
   order by e.created_at
   limit 1;

  -- A trade of another campaign with the same id is none of this one's
  select t.* into v_trade from public.campaign_trades t where t.distribution_id = p_distribution_id and t.campaign_id = v_campaign;
  -- A character deleted meanwhile takes its trade, its papers and its side of
  -- the goods along: the entry stays without a holder. A page that loaded the
  -- entries before and the papers after can't see that, so it is refused here.
  if p_confirmed and exists (
    select 1 from public.campaign_inventory_entries e
     where e.distribution_id = p_distribution_id and e.campaign_id = v_campaign and e.party_id is null
       and not exists (select 1 from public.campaign_inventory_parties p where p.entry_id = e.id)
  ) then
    raise exception 'A side of the transfer is gone' using errcode = '40001', detail = 'transfer_side_gone';
  end if;
  -- Every paper the page names still lies there, and none else: a trade that
  -- vanished with one of its characters never books its goods without them
  if p_confirmed and coalesce(jsonb_array_length(p_papers), 0) <> (select count(*) from private.trade_papers p where p.trade_id = v_trade.id) then
    raise exception 'handover_conflict' using errcode = '40001', detail = 'trade_papers';
  end if;
  if v_trade.id is not null then
    if p_confirmed then
      for v_paper in select * from private.trade_papers p where p.trade_id = v_trade.id order by p.document_id loop
        select s into v_item from jsonb_array_elements(coalesce(p_papers, '[]')) s where (s ->> 'paperId')::uuid = v_paper.id limit 1;
        v_step := v_item -> 'step';
        if v_step is null or v_paper.document_id is null
           or (v_step ->> 'documentId')::uuid is distinct from v_paper.document_id
           or (v_step ->> 'textId')::uuid is distinct from v_paper.text_id then
          raise exception 'handover_conflict' using errcode = '40001', detail = 'trade_papers';
        end if;
        -- Both rows are held: whoever changes the outside or breaks the seal comes before or after
        if not exists (
             select 1 from public.campaign_content c
              where c.id = v_paper.document_id and c.revision = (v_item ->> 'documentRevision')::integer)
           or exists (
             select 1 from public.campaign_document_seals s where s.text_id = v_paper.text_id and s.broken_at is null
           ) is distinct from (v_item ->> 'sealed')::boolean then
          raise exception 'handover_conflict' using errcode = '40001', detail = 'trade_papers';
        end if;
        v_giver := private.character_reader(case v_paper.side when 'from' then v_trade.from_character_id else v_trade.to_character_id end);
        v_receiver := private.character_reader(case v_paper.side when 'from' then v_trade.to_character_id else v_trade.from_character_id end);
        -- Whoever left meanwhile gives and gets nothing
        if (select count(*) from public.characters c where c.id in (v_trade.from_character_id, v_trade.to_character_id) and c.campaign_id = v_campaign) <> 2
           or not private.user_has_campaign_role(v_campaign, v_giver, v_dms || array['player'])
           or not private.user_has_campaign_role(v_campaign, v_receiver, v_dms || array['player']) then
          raise exception 'handover_conflict' using errcode = '40001', detail = 'trade_papers';
        end if;
        if array(select r::uuid from jsonb_array_elements_text(v_step -> 'receivers') r)
           <> array[v_receiver] then
          raise exception 'handover_conflict' using errcode = '40001', detail = 'trade_papers';
        end if;
        perform private.move_document_step(v_campaign, v_giver, v_step);
      end loop;
    end if;
    delete from private.trade_papers p where p.trade_id = v_trade.id;
  end if;

  perform set_config('app.inventory_check', 'on', true);
  update public.campaign_inventory_entries
     set check_state = case when p_confirmed then 'confirmed' else 'declined' end,
         checked_by = v_uid,
         checked_at = now(),
         status = case when p_confirmed then status else 'declined' end
   where distribution_id = p_distribution_id and check_state = 'waiting' and campaign_id = v_campaign;
  perform set_config('app.inventory_check', 'off', true);

  perform private.write_campaign_log(
    v_campaign, 'inventory',
    case when p_confirmed then 'inventory.transfer_confirmed' else 'inventory.transfer_declined' end,
    v_character
  );
  return true;
end;
$$;

-- ============================================================
-- 4. Rights
-- ============================================================
revoke all on function private.hold_documents(uuid, uuid[]) from public, anon, authenticated;
revoke all on function private.paper_ids(jsonb) from public, anon, authenticated;
revoke all on function private.keep_paper_on_table() from public, anon, authenticated;
revoke all on function private.keep_received_document() from public, anon, authenticated;
revoke all on function private.clear_trade_papers() from public, anon, authenticated;
revoke all on function private.lay_trade_papers(public.campaign_trades, text, jsonb) from public, anon, authenticated;
revoke all on function private.move_document(uuid, uuid, uuid, integer, uuid, integer, uuid, bytea, bytea, bytea, uuid[], jsonb) from public, anon, authenticated;
revoke all on function private.move_document_step(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function private.await_transfer_check(uuid, uuid) from public, anon, authenticated;
revoke all on function public.campaign_trade_papers(uuid, uuid) from public, anon;
revoke all on function public.open_character_trade(uuid, uuid, uuid, jsonb, jsonb) from public, anon;
revoke all on function public.revise_character_trade(uuid, uuid, jsonb, jsonb) from public, anon;
revoke all on function public.check_inventory_transfer(uuid, boolean, jsonb) from public, anon;
grant execute on function public.campaign_trade_papers(uuid, uuid) to authenticated;
grant execute on function public.open_character_trade(uuid, uuid, uuid, jsonb, jsonb) to authenticated;
grant execute on function public.revise_character_trade(uuid, uuid, jsonb, jsonb) to authenticated;
grant execute on function public.check_inventory_transfer(uuid, boolean, jsonb) to authenticated;
