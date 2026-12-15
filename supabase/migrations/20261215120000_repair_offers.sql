-- =============================================================================
-- Repair offers: a character casts a repair spell on another character's item
-- (plan documentation/20261215_plan_play_streams_and_casting.md, phase R)
--
-- Members can't read other characters' inventories, so the caster offers the
-- repair and the target's owner chooses the item in their own browser, which
-- books the stage change through the inventory ledger as usual. The offer is
-- sealed with the campaign key (spell reference, level and the caster's
-- character name); the owner's browser reads the spell's repair power from
-- its own rules content and never trusts the offer for it. The server sees
-- only character, sender, sizes and timestamps.
-- =============================================================================

create table public.character_repair_offers (
  id uuid primary key default private.uuid_v7(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  character_id uuid not null references public.characters(id) on delete cascade,
  sender_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  key_version integer not null check (key_version >= 1),
  iv bytea not null check (octet_length(iv) = 12),
  ciphertext bytea not null check (octet_length(ciphertext) between 17 and 2048),
  created_at timestamptz not null default now()
);

comment on table public.character_repair_offers is
  'Repair spells cast by a member on another player character''s item; sealed with the campaign key, answered and deleted by the owner''s browser.';

create index idx_character_repair_offers_character on public.character_repair_offers (character_id, created_at);
create index idx_character_repair_offers_campaign on public.character_repair_offers (campaign_id);
create index idx_character_repair_offers_sender on public.character_repair_offers (sender_id, created_at);

alter table public.character_repair_offers enable row level security;

/* Members offer repairs to complete player characters of their campaign, sealed with its current campaign key */
create policy character_repair_offers_insert on public.character_repair_offers
  for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and private.is_campaign_member(campaign_id)
    and exists (
      select 1 from public.characters ch
       where ch.id = character_id and ch.campaign_id = character_repair_offers.campaign_id
         and ch.kind = 'pc' and ch.status = 'complete'
    )
    and exists (
      select 1 from public.campaigns c
       where c.id = character_repair_offers.campaign_id and c.campaign_key_version = character_repair_offers.key_version
    )
  );

/* The owner reads and removes what waits for the character; the sender sees and withdraws their own */
create policy character_repair_offers_select on public.character_repair_offers
  for select to authenticated
  using (
    private.is_campaign_member(campaign_id)
    and (private.character_reader(character_id) = (select auth.uid()) or sender_id = (select auth.uid()))
  );

create policy character_repair_offers_delete on public.character_repair_offers
  for delete to authenticated
  using (
    private.character_reader(character_id) = (select auth.uid()) or sender_id = (select auth.uid())
  );

revoke all on public.character_repair_offers from anon;
grant select, insert, delete on public.character_repair_offers to authenticated;

/* At most 20 waiting offers per character and 20 offers per sender and minute */
create or replace function private.limit_repair_offers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.character_repair_offers o where o.character_id = new.character_id) >= 20 then
    raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'repair_offers';
  end if;
  if (
    select count(*) from public.character_repair_offers o
     where o.sender_id = new.sender_id and o.created_at > now() - interval '1 minute'
  ) >= 20 then
    raise exception 'rate_limited' using errcode = 'PT429', detail = 'character_repair_offers';
  end if;
  return new;
end;
$$;

revoke all on function private.limit_repair_offers() from public, anon;

create trigger limit_repair_offers
  before insert on public.character_repair_offers
  for each row execute function private.limit_repair_offers();

create trigger enforce_storage_quota
  after insert or update or delete on public.character_repair_offers
  for each row
  execute function private.enforce_storage_quota('campaign', 'campaign_id', 'iv', 'ciphertext');

create trigger broadcast_change
  after insert or update or delete on public.character_repair_offers
  for each row execute function private.broadcast_change();
