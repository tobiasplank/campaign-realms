-- Where an account is signed in and what changed about it, shown only to its
-- member (src/lib/auth/accountDevices.ts, accountEvents.ts). Kept are the name
-- of the browser and of the system, both from fixed lists, and the country as
-- two letters: never an address, a city, a version or a name of the device.

-- Described at the first use after the sign-in; one from before this migration at its next use
alter table public.confirmed_sessions
  add column described boolean not null default false,
  add column browser text check (browser ~ '^[A-Za-z ]{1,24}$'),
  add column system text check (system ~ '^[A-Za-z ]{1,24}$'),
  add column country text check (country ~ '^[A-Z]{2}$');

create table public.account_events (
  id uuid primary key default private.uuid_v7(),
  user_id uuid not null references auth.users (id) on delete cascade,
  event text not null check (event in (
    'newDevice', 'deviceSignedOut', 'signedOutEverywhere', 'passwordChanged', 'emailChanged',
    'appOn', 'appReplaced', 'appOff', 'recoveryCodeUsed', 'recoveryCodesRenewed',
    'seedRenewed', 'vaultPasswordChanged', 'providerConnected'
  )),
  browser text check (browser ~ '^[A-Za-z ]{1,24}$'),
  system text check (system ~ '^[A-Za-z ]{1,24}$'),
  country text check (country ~ '^[A-Z]{2}$'),
  created_at timestamptz not null default now()
);

create index idx_account_events_user on public.account_events (user_id, created_at desc, id desc);
create index idx_account_events_age on public.account_events (created_at);
alter table public.account_events enable row level security;
revoke all on public.account_events from public, anon, authenticated;
grant select, insert, delete on public.account_events to service_role;

-- The sign-ins that count now, the last used first. One that never showed its
-- second factor is none; the guard lets it nowhere.
create function public.list_account_sessions(p_user_id uuid)
returns table (session_id uuid, browser text, system text, country text, signed_in_at timestamptz, used_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, c.browser, c.system, c.country, s.created_at, coalesce(c.used_at, s.refreshed_at at time zone 'utc', s.created_at)
  from auth.sessions s
  left join public.confirmed_sessions c on c.session_id = s.id and c.user_id = s.user_id
  where s.user_id = p_user_id
    and case when c.session_id is null then s.aal::text = 'aal2' else private.sign_in_ends(c.stays, c.used_at) > now() end
  order by 6 desc, s.id
  limit 100;
$$;

-- Ends one sign-in of the account at once; false when there is none. Without
-- its note the pages of that device leave as after any sign-out. An
-- assistant's device is no longer remembered either.
create function public.end_account_session(p_user_id uuid, p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_browser text;
begin
  delete from auth.sessions s where s.id = p_session_id and s.user_id = p_user_id;
  if not found then
    return false;
  end if;
  delete from public.confirmed_sessions c where c.session_id = p_session_id and c.user_id = p_user_id returning c.browser into v_browser;
  if v_browser = 'Assistant' then
    delete from public.trusted_devices d where d.user_id = p_user_id and d.kind = 'assistant';
  end if;
  return true;
end;
$$;

-- New recovery codes in place of the old ones, all of them or none
create function public.replace_recovery_codes(p_user_id uuid, p_hashes text[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if cardinality(p_hashes) is distinct from 8 then
    raise exception 'Eight codes belong together' using errcode = '23514';
  end if;
  perform 1 from public.profiles p where p.id = p_user_id for update;
  delete from public.user_recovery_codes c where c.user_id = p_user_id;
  insert into public.user_recovery_codes (user_id, code_hash, is_used) select p_user_id, h, false from unnest(p_hashes) h;
end;
$$;

create function private.purge_account_events()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.account_events where created_at < now() - interval '180 days';
$$;

revoke all on function public.list_account_sessions(uuid) from public, anon, authenticated;
revoke all on function public.end_account_session(uuid, uuid) from public, anon, authenticated;
revoke all on function public.replace_recovery_codes(uuid, text[]) from public, anon, authenticated;
revoke all on function private.purge_account_events() from public, anon, authenticated;
grant execute on function public.list_account_sessions(uuid) to service_role;
grant execute on function public.end_account_session(uuid, uuid) to service_role;
grant execute on function public.replace_recovery_codes(uuid, text[]) to service_role;

select cron.schedule('purge-account-events', '47 3 * * *', 'select private.purge_account_events()');
