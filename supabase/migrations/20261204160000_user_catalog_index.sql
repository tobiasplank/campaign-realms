-- Personal catalog index (plan section 7.6, phase 11b).
--
-- One row per user: a small index of the content the user created in their
-- campaigns (campaign, kind, lineage, names, collections, revision), so the
-- catalog does not have to decrypt every campaign on every visit. The index
-- is encrypted in the browser with a key wrapped for the user's own public
-- keys; the server only sees sizes and timestamps. It is a cache and can be
-- rebuilt from the sources at any time.

create table public.user_catalog_index (
  id uuid primary key default private.uuid_v7(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  -- Optimistic concurrency: a save names the revision it replaces
  revision integer not null default 1 check (revision > 0),
  wrapped_key bytea not null,
  iv bytea not null,
  ciphertext bytea not null,
  updated_at timestamptz not null default now(),
  constraint user_catalog_index_wrapped_key_length check (octet_length(wrapped_key) between 32 and 2048),
  constraint user_catalog_index_iv_length check (octet_length(iv) = 12),
  -- Padded to the ciphertext tiers of src/lib/crypto/padding.ts (at most 256 KiB)
  constraint user_catalog_index_ciphertext_length check (octet_length(ciphertext) between 16 and 262144)
);

comment on table public.user_catalog_index is 'Encrypted personal catalog index (plan 7.6); a cache the owner can rebuild.';

alter table public.user_catalog_index enable row level security;

create policy "Users can read their own catalog index"
  on public.user_catalog_index for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can create their own catalog index"
  on public.user_catalog_index for insert to authenticated
  with check ((select auth.uid()) = user_id and revision = 1);

create policy "Users can update their own catalog index"
  on public.user_catalog_index for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can delete their own catalog index"
  on public.user_catalog_index for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Every update moves the revision by exactly one and refreshes the timestamp
create or replace function private.bump_catalog_index()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if new.user_id <> old.user_id then
    raise exception 'The owner of a catalog index cannot change' using errcode = '42501';
  end if;
  if new.revision <> old.revision + 1 then
    raise exception 'Catalog index revision conflict' using errcode = '40001', detail = 'revision_conflict';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger bump_catalog_index
  before update on public.user_catalog_index
  for each row execute function private.bump_catalog_index();

create trigger enforce_storage_quota
  after insert or delete or update on public.user_catalog_index
  for each row execute function private.enforce_storage_quota('user', 'user_id', 'wrapped_key', 'iv', 'ciphertext');

grant select, insert, update, delete on public.user_catalog_index to authenticated;
