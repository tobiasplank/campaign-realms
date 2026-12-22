-- Security mails (plan documentation/20261221_plan_next_stage/03_roles.md,
-- "Added on the user's wish"): which devices an account signed in from, and
-- the address a pending change replaces.
--
-- A device is a random value in a cookie; only its SHA-256 digest is stored,
-- no address and no browser. Read and written only with the service role.

create table public.account_devices (
  id uuid primary key default private.uuid_v7(),
  user_id uuid not null references auth.users (id) on delete cascade,
  device_hash text not null check (device_hash ~ '^[0-9a-f]{64}$'),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (user_id, device_hash)
);

create index idx_account_devices_last_seen on public.account_devices (last_seen_at);

alter table public.account_devices enable row level security;
revoke all on public.account_devices from public, anon, authenticated;
grant select, insert, update, delete on public.account_devices to service_role;

-- Remembers a sign-in: 'known', 'new', or 'first' when the account had no
-- device yet. Two sign-ins at once report a new device only once.
create or replace function public.note_account_device(p_user_id uuid, p_device_hash text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_had_device boolean;
  v_inserted boolean;
begin
  v_had_device := exists (select 1 from public.account_devices d where d.user_id = p_user_id);
  insert into public.account_devices as d (user_id, device_hash)
  values (p_user_id, p_device_hash)
  on conflict (user_id, device_hash) do update set last_seen_at = now()
  returning (d.xmax = 0) into v_inserted;
  return case when not v_inserted then 'known' when v_had_device then 'new' else 'first' end;
end;
$$;

revoke all on function public.note_account_device(uuid, text) from public, anon, authenticated;
grant execute on function public.note_account_device(uuid, text) to service_role;

-- The account and its current address behind a link of an email change; the
-- route reads it before the link is redeemed, so the old address can be told
create or replace function public.pending_email_change(p_token_hash text)
returns table (user_id uuid, old_email text)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.email::text
  from auth.users u
  where char_length(p_token_hash) >= 20
    and coalesce(u.email_change, '') <> ''
    and (u.email_change_token_current = p_token_hash or u.email_change_token_new = p_token_hash)
  limit 1;
$$;

revoke all on function public.pending_email_change(text) from public, anon, authenticated;
grant execute on function public.pending_email_change(text) to service_role;

-- Browsers keep a cookie for at most 400 days
create or replace function private.purge_account_devices()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.account_devices where last_seen_at < now() - interval '400 days';
$$;

revoke all on function private.purge_account_devices() from public, anon, authenticated;

select cron.schedule('purge-account-devices', '37 4 * * *', 'select private.purge_account_devices()');
