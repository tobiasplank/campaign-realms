-- Papers in shops (plan documentation/20261221_plan_next_stage/07): the paper
-- changes hands in the same transaction as the rows of the shop, the order and
-- its coins, or nothing happens. The page of a Dungeon Master seals its three
-- rows (outside, inside, who carries it) for the new holder; before that the
-- customer has no key. The server learns that this document went with this
-- order, never what it says or what it cost.
--
-- Order of locks, as in 20261225110000_storage_counts.sql: campaign,
-- characters, rows of shop and documents by id, places, order, entries,
-- storage usage, log. The characters come first now for every call.
--
-- Not to be rolled back to a release that can't read shops with papers; the
-- call itself stays as it was for those that name none.

-- The campaign and the customers of an order and of an entry, held until the end of the transaction
create function private.hold_shop_customers(p_campaign_id uuid, p_distribution_id uuid, p_character_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm']) then
    raise exception 'Only DM roles keep shops' using errcode = '42501';
  end if;
  perform 1 from public.campaigns c where c.id = p_campaign_id for key share;
  perform private.hold_characters(array(
    select ch.id from public.characters ch
     where ch.campaign_id = p_campaign_id
       and (ch.id = p_character_id
         or ch.id in (
           select p.character_id from public.campaign_inventory_parties p
             join public.campaign_inventory_entries e on e.id = p.entry_id
            where e.distribution_id = p_distribution_id and e.campaign_id = p_campaign_id))));
end;
$$;

-- Who plays the character of an order now; null once it or its player left the campaign
create function private.shop_customer(p_campaign_id uuid, p_distribution_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select private.character_reader(ch.id)
    from public.campaign_inventory_entries e
    join public.campaign_inventory_parties p on p.entry_id = e.id
    join public.characters ch on ch.id = p.character_id and ch.campaign_id = e.campaign_id
   where e.distribution_id = p_distribution_id
     and e.campaign_id = p_campaign_id
     and private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm'])
     and private.user_has_campaign_role(p_campaign_id, private.character_reader(ch.id), array['owner', 'co_owner', 'dm', 'player'])
   limit 1;
$$;

revoke all on function private.hold_shop_customers(uuid, uuid, uuid) from public, anon;
revoke all on function private.shop_customer(uuid, uuid) from public, anon;
grant execute on function private.hold_shop_customers(uuid, uuid, uuid) to authenticated;
grant execute on function private.shop_customer(uuid, uuid) to authenticated;

-- One sealed row, as save_campaign_content takes it
create function private.save_sealed_row(p_campaign_id uuid, p_row jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_row ->> 'kind' in ('document', 'document_text') then
    perform public.save_campaign_document(
      p_campaign_id, (p_row ->> 'id')::uuid, p_row ->> 'kind', p_row ->> 'visibility',
      (p_row ->> 'keyVersion')::integer, (p_row ->> 'revision')::integer,
      decode(p_row ->> 'iv', 'base64'), decode(p_row ->> 'ciphertext', 'base64'), decode(p_row ->> 'signature', 'base64'),
      array(select h::uuid from jsonb_array_elements_text(p_row -> 'holders') h),
      coalesce(p_row -> 'grants', '[]'::jsonb), (p_row ->> 'textId')::uuid);
  else
    perform public.save_campaign_content(
      p_campaign_id, (p_row ->> 'id')::uuid, p_row ->> 'kind', p_row ->> 'visibility',
      (p_row ->> 'keyVersion')::integer, (p_row ->> 'revision')::integer,
      decode(p_row ->> 'iv', 'base64'), decode(p_row ->> 'ciphertext', 'base64'), decode(p_row ->> 'signature', 'base64'),
      coalesce(p_row -> 'grants', '[]'::jsonb));
  end if;
end;
$$;
revoke all on function private.save_sealed_row(uuid, jsonb) from public, anon;
grant execute on function private.save_sealed_row(uuid, jsonb) to authenticated;

-- The new parameter has a default, so calls without papers go on as they do today.
-- p_papers: [{ outside, inside, place?, drop: [<rows that said who carried it>] }, ...]
drop function public.save_shop_rows(uuid, jsonb, uuid, text, jsonb);
create function public.save_shop_rows(
  p_campaign_id uuid,
  p_rows jsonb,
  p_distribution_id uuid default null,
  p_decision text default null,
  p_entry jsonb default null,
  p_papers jsonb default null
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_row jsonb;
  v_paper jsonb;
  v_holders uuid[];
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 2
     or exists (select 1 from jsonb_array_elements(p_rows) r where coalesce(r ->> 'kind', '') not in ('shop', 'shop_secret'))
     or (select count(distinct r ->> 'kind') from jsonb_array_elements(p_rows) r) <> jsonb_array_length(p_rows)
     or (p_distribution_id is null) <> (p_decision is null)
     or p_decision not in ('applied', 'declined')
     -- What is recorded stands in the journal, or it could be recorded twice
     or (p_entry is not null and not exists (select 1 from jsonb_array_elements(p_rows) r where r ->> 'kind' = 'shop_secret')) then
    raise exception 'Malformed shop rows' using errcode = '22023';
  end if;
  if p_papers is not null then
    if jsonb_typeof(p_papers) is distinct from 'array' or jsonb_array_length(p_papers) not between 1 and 20
       or p_decision is not distinct from 'declined'
       -- Which document lies on the shelf, and where it went, stands in the secret row
       or not exists (select 1 from jsonb_array_elements(p_rows) r where r ->> 'kind' = 'shop_secret') then
      raise exception 'Malformed papers' using errcode = '22023';
    end if;
    if exists (
      select 1 from jsonb_array_elements(p_papers) p
       where p -> 'outside' ->> 'kind' is distinct from 'document'
          or p -> 'inside' ->> 'kind' is distinct from 'document_text'
          or p -> 'outside' ->> 'textId' is distinct from p -> 'inside' ->> 'id'
          or p -> 'outside' ->> 'visibility' is distinct from p -> 'inside' ->> 'visibility'
          or p -> 'outside' -> 'holders' is distinct from p -> 'inside' -> 'holders'
          or jsonb_typeof(p -> 'outside' -> 'holders') is distinct from 'array'
          -- Nobody has it before somebody gets it
          or (p -> 'outside' ->> 'visibility' <> 'gm' and jsonb_array_length(p -> 'outside' -> 'holders') > 0)
          or (p -> 'place' is not null and p -> 'place' ->> 'kind' is distinct from 'document_place')
          or jsonb_typeof(p -> 'drop') is distinct from 'array'
    ) then
      raise exception 'Malformed papers' using errcode = '22023';
    end if;
  end if;

  perform private.hold_shop_customers(p_campaign_id, p_distribution_id, (p_entry ->> 'characterId')::uuid);

  -- The rows of the shop and the documents, then the order, then the storage counters.
  -- The order's shop is among them also when only the secret row is stored:
  -- its decision needs it, and taking it later could cross another device's save
  perform 1 from public.campaign_content c
    where c.campaign_id = p_campaign_id
      and (c.id in (select (r ->> 'id')::uuid from jsonb_array_elements(p_rows) r)
        or c.id in (select e.shop_id from public.campaign_inventory_entries e where e.distribution_id = p_distribution_id and e.campaign_id = p_campaign_id)
        or c.id in (
          select i.id from jsonb_array_elements(p_papers) p
            cross join lateral (values ((p -> 'outside' ->> 'id')::uuid), ((p -> 'inside' ->> 'id')::uuid)) i (id)))
    order by c.id
      for update;
  if p_papers is not null then
    perform 1 from public.campaign_content c
      where c.campaign_id = p_campaign_id and c.kind = 'document_place'
        and c.id in (select d::uuid from jsonb_array_elements(p_papers) p cross join lateral jsonb_array_elements_text(p -> 'drop') d)
      order by c.id
        for update;
  end if;

  if p_distribution_id is not null then
    perform public.decide_shop_trade(p_distribution_id, p_decision);
    -- The order belongs to this campaign and to this shop
    if not exists (
      select 1 from public.campaign_inventory_entries e
       where e.distribution_id = p_distribution_id and e.campaign_id = p_campaign_id
         and not exists (select 1 from jsonb_array_elements(p_rows) r where r ->> 'kind' = 'shop' and (r ->> 'id')::uuid is distinct from e.shop_id)
    ) then
      raise exception 'The order belongs to another shop' using errcode = '22023';
    end if;
  end if;

  -- Before the rows: they charge the storage, and an entry holds its character first
  if p_entry is not null then
    perform public.record_inventory_changes(p_campaign_id, jsonb_build_array(p_entry), null);
  end if;

  for v_row in select r from jsonb_array_elements(p_rows) r order by r ->> 'kind' loop
    perform private.save_sealed_row(p_campaign_id, v_row);
  end loop;

  for v_paper in select p from jsonb_array_elements(p_papers) p order by p -> 'outside' ->> 'id' loop
    if v_paper -> 'place' is not null then
      perform private.save_sealed_row(p_campaign_id, v_paper -> 'place');
    end if;
    perform private.save_sealed_row(p_campaign_id, v_paper -> 'inside');
    perform private.save_sealed_row(p_campaign_id, v_paper -> 'outside');
    delete from public.campaign_content c
     where c.campaign_id = p_campaign_id and c.kind = 'document_place'
       and c.id in (select d::uuid from jsonb_array_elements_text(v_paper -> 'drop') d);
    -- Both parts to the same people, and an ordered paper to whoever plays the character now
    v_holders := private.content_holders((v_paper -> 'outside' ->> 'id')::uuid);
    if v_holders is distinct from private.content_holders((v_paper -> 'inside' ->> 'id')::uuid)
       or (p_distribution_id is not null and v_holders is distinct from array[private.shop_customer(p_campaign_id, p_distribution_id)]) then
      raise exception 'handover_conflict' using errcode = '40001', detail = 'handover_conflict';
    end if;
  end loop;
end;
$$;
revoke all on function public.save_shop_rows(uuid, jsonb, uuid, text, jsonb, jsonb) from public, anon;
grant execute on function public.save_shop_rows(uuid, jsonb, uuid, text, jsonb, jsonb) to authenticated;
