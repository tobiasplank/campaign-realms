-- A second factor for every account: a code by mail at each sign-in, or the
-- authenticator app. Four tables, read and written only with the service role
-- ([DB-1]), and what the server must do in one step:
--
--   sign_in_attempts    the password was right, the code is still missing
--   trusted_devices     "remember this device for 30 days"
--   confirmed_sessions  sessions whose second factor the server has seen
--   mail_code_pauses    the switch for days on which no mail gets out
--
-- Codes, secrets and sessions are never stored as they are: digests, and the
-- waiting session sealed with a key only the browser's cookie holds.

create table public.sign_in_attempts (
  id uuid primary key default private.uuid_v7(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The session the code will confirm
  session_id uuid not null,
  needs text not null check (needs in ('mail', 'app')),
  -- From a device the account has signed in with before
  known_device boolean not null,
  -- Digest of the secret in the browser's cookie
  secret_hash text not null unique check (secret_hash ~ '^[0-9a-f]{64}$'),
  -- One entry per mail in both; a code counts for ten minutes
  code_hashes text[] not null default '{}' check (cardinality(code_hashes) <= 3 and array_position(code_hashes, null) is null),
  mailed_at timestamptz[] not null default '{}' check (cardinality(mailed_at) = cardinality(code_hashes)),
  -- Null for a signed-in member who confirms once more, and as soon as the attempt is over
  sealed_session text check (octet_length(sealed_session) <= 32768),
  -- Mails that never got out; their codes are taken back and count nowhere else
  unsent smallint not null default 0,
  tries smallint not null default 0 check (tries between 0 and 5),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create index idx_sign_in_attempts_user on public.sign_in_attempts (user_id, created_at);
create index idx_sign_in_attempts_created on public.sign_in_attempts (created_at);

create table public.trusted_devices (
  id uuid primary key default private.uuid_v7(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('browser', 'assistant')),
  -- Which second factor was confirmed; the other one is still asked for
  factor text not null check (factor in ('mail', 'app')),
  secret_hash text not null check (secret_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  unique (user_id, secret_hash),
  check (expires_at <= created_at + interval '30 days')
);

create index idx_trusted_devices_expires on public.trusted_devices (expires_at);

create table public.confirmed_sessions (
  session_id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- How: a code (mail, app, recovery), a link from a mail, the recovery seed,
  -- a remembered device, while codes were paused, or signed in before all this
  method text not null check (method in ('mail', 'app', 'recovery', 'link', 'seed', 'mail-device', 'app-device', 'pause', 'before')),
  confirmed_at timestamptz not null default now()
);

create index idx_confirmed_sessions_user on public.confirmed_sessions (user_id);

create table public.mail_code_pauses (
  id uuid primary key default private.uuid_v7(),
  started_by uuid not null references auth.users (id) on delete cascade,
  started_at timestamptz not null default now(),
  ends_at timestamptz not null default now() + interval '24 hours',
  ended_at timestamptz,
  check (ends_at <= started_at + interval '24 hours')
);

-- One at a time
create unique index idx_mail_code_pauses_open on public.mail_code_pauses ((true)) where ended_at is null;

alter table public.sign_in_attempts enable row level security;
alter table public.trusted_devices enable row level security;
alter table public.confirmed_sessions enable row level security;
alter table public.mail_code_pauses enable row level security;
revoke all on public.sign_in_attempts, public.trusted_devices, public.confirmed_sessions, public.mail_code_pauses from public, anon, authenticated;
grant select, insert, update, delete on public.sign_in_attempts, public.trusted_devices, public.confirmed_sessions, public.mail_code_pauses to service_role;

-- Members who are signed in stay signed in. An account with an app needs the
-- code its session already has (aal2), so one without it is left out.
insert into public.confirmed_sessions (session_id, user_id, method)
select s.id, s.user_id, 'before'
from auth.sessions s
where s.aal = 'aal2'
   or not exists (select 1 from auth.mfa_factors f where f.user_id = s.user_id and f.status = 'verified');

-- What keeps the account from one more mail, null when nothing does. 'too_many':
-- 6 an hour and 20 a day got out, known devices apart from the others, so a
-- stranger never uses up the owner's. 'unsent': 30 an hour failed; we stop
-- trying, because a mail without an answer may have got out after all.
create or replace function private.mail_code_refusal(p_user_id uuid, p_known boolean)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (
      select count(*) filter (where m.at > now() - interval '1 hour') >= 6 or count(*) >= 20
      from public.sign_in_attempts a
      cross join lateral unnest(a.mailed_at) as m (at)
      where a.user_id = p_user_id and a.known_device = p_known and m.at > now() - interval '23 hours'
    ) then 'too_many'
    when (
      select coalesce(sum(a.unsent), 0)
      from public.sign_in_attempts a
      where a.user_id = p_user_id and a.known_device = p_known and a.created_at > now() - interval '1 hour'
    ) >= 30 then 'unsent'
  end;
$$;

-- Starts an attempt: 'opened', or what mail_code_refusal says
create or replace function public.open_sign_in_attempt(p_user_id uuid, p_session_id uuid, p_known boolean, p_secret_hash text, p_code_hash text default null, p_sealed_session text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_refusal text;
begin
  perform pg_advisory_xact_lock(hashtextextended('sign_in:' || p_user_id::text, 0));
  if p_code_hash is not null then
    v_refusal := private.mail_code_refusal(p_user_id, p_known);
    if v_refusal is not null then
      return v_refusal;
    end if;
  end if;
  insert into public.sign_in_attempts (user_id, session_id, needs, known_device, secret_hash, code_hashes, mailed_at, sealed_session)
  values (
    p_user_id, p_session_id, case when p_code_hash is null then 'app' else 'mail' end, p_known, p_secret_hash,
    case when p_code_hash is null then '{}'::text[] else array[p_code_hash] end,
    case when p_code_hash is null then '{}'::timestamptz[] else array[now()] end,
    p_sealed_session
  );
  return 'opened';
end;
$$;

-- When an attempt ends by itself: ten minutes after its last mail, or its start
create or replace function private.sign_in_attempt_ends(p_attempt public.sign_in_attempts)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select greatest(p_attempt.created_at, p_attempt.mailed_at[cardinality(p_attempt.mailed_at)]) + interval '10 minutes';
$$;

-- Adds a code to an attempt: 'added', 'wait' (a minute between two), 'enough'
-- (three an attempt, none after 15 minutes), 'gone', or what mail_code_refusal says
create or replace function public.add_sign_in_code(p_secret_hash text, p_code_hash text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_attempt public.sign_in_attempts;
  v_refusal text;
begin
  -- The same order as open_sign_in_attempt: first the account, then the row
  select a.user_id into v_user_id from public.sign_in_attempts a where a.secret_hash = p_secret_hash;
  if v_user_id is null then
    return 'gone';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sign_in:' || v_user_id::text, 0));
  select * into v_attempt from public.sign_in_attempts a where a.secret_hash = p_secret_hash for update;
  if not found or v_attempt.needs <> 'mail' or v_attempt.finished_at is not null or private.sign_in_attempt_ends(v_attempt) <= now() then
    return 'gone';
  end if;
  if cardinality(v_attempt.code_hashes) >= 3 or v_attempt.created_at <= now() - interval '15 minutes' then
    return 'enough';
  end if;
  if v_attempt.mailed_at[cardinality(v_attempt.mailed_at)] > now() - interval '1 minute' then
    return 'wait';
  end if;
  v_refusal := private.mail_code_refusal(v_user_id, v_attempt.known_device);
  if v_refusal is not null then
    return v_refusal;
  end if;
  update public.sign_in_attempts a
  set code_hashes = a.code_hashes || p_code_hash, mailed_at = a.mailed_at || now()
  where a.id = v_attempt.id;
  return 'added';
end;
$$;

-- Takes back a code whose mail never got out
create or replace function public.take_back_sign_in_code(p_secret_hash text, p_code_hash text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.sign_in_attempts a
  set code_hashes = a.code_hashes[:cardinality(a.code_hashes) - 1],
      mailed_at = a.mailed_at[:cardinality(a.mailed_at) - 1],
      unsent = a.unsent + 1
  where a.secret_hash = p_secret_hash and a.code_hashes[cardinality(a.code_hashes)] = p_code_hash;
$$;

-- One try. It counts before anything is compared, also with many at once.
-- 'right': the mailed code fits, and the attempt is over. 'taken': an app's
-- code, which the sign-in service checks. 'wrong', 'spent' (the fifth wrong
-- one ends the attempt), 'too_many' (unknown devices, 30 a day) or 'gone'.
create or replace function public.take_sign_in_try(p_secret_hash text, p_code_hash text)
returns table (state text, user_id uuid, session_id uuid, sealed_session text, tries_left integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt public.sign_in_attempts;
  v_state text;
begin
  select * into v_attempt from public.sign_in_attempts a where a.secret_hash = p_secret_hash for update;
  if not found or v_attempt.finished_at is not null or v_attempt.tries >= 5 or private.sign_in_attempt_ends(v_attempt) <= now() then
    return query select 'gone'::text, null::uuid, null::uuid, null::text, 0;
    return;
  end if;

  if v_attempt.needs = 'app' then
    perform pg_advisory_xact_lock(hashtextextended('sign_in_tries:' || v_attempt.user_id::text, 0));
    if not v_attempt.known_device and (
      select coalesce(sum(a.tries), 0) from public.sign_in_attempts a
      where a.user_id = v_attempt.user_id and a.needs = 'app' and not a.known_device and a.created_at > now() - interval '23 hours'
    ) >= 30 then
      return query select 'too_many'::text, v_attempt.user_id, null::uuid, null::text, 0;
      return;
    end if;
    v_state := 'taken';
  elsif exists (
    select 1 from unnest(v_attempt.code_hashes, v_attempt.mailed_at) as c (hash, at)
    where c.hash = p_code_hash and c.at > now() - interval '10 minutes'
  ) then
    v_state := 'right';
  elsif v_attempt.tries >= 4 then
    v_state := 'spent';
  else
    v_state := 'wrong';
  end if;

  update public.sign_in_attempts a
  set tries = case when v_state = 'right' then a.tries else a.tries + 1 end,
      finished_at = case when v_state in ('right', 'spent') then now() end,
      sealed_session = case when v_state in ('right', 'spent') then null else a.sealed_session end
  where a.id = v_attempt.id;
  return query select v_state, v_attempt.user_id, v_attempt.session_id, v_attempt.sealed_session, 4 - v_attempt.tries;
end;
$$;

-- Without a pause, a sign-in that had no code because of one has to show it now
create or replace function private.end_paused_sign_ins()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.confirmed_sessions c
  where c.method = 'pause' and not exists (select 1 from public.mail_code_pauses p where p.ended_at is null and p.ends_at > now());
$$;

-- The switch: 'on' for 24 hours at most, or off again. Log entry and switch go
-- together, so it never happens unseen. Also called on the server itself,
-- when nobody gets into the admin area (scripts/pause-mail-codes.sh).
create or replace function public.pause_mail_codes(p_admin_id uuid, p_on boolean, p_ip_address text default null)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pause public.mail_code_pauses;
begin
  if not exists (select 1 from public.profiles p where p.id = p_admin_id and p.is_admin and not p.is_banned) then
    raise exception 'not_an_admin' using errcode = '42501';
  end if;
  perform private.purge_sign_ins();
  if p_on then
    insert into public.mail_code_pauses (started_by) values (p_admin_id) on conflict do nothing returning * into v_pause;
  else
    update public.mail_code_pauses p set ended_at = now() where p.ended_at is null returning * into v_pause;
  end if;
  perform private.end_paused_sign_ins();
  if v_pause.id is not null then
    insert into public.admin_audit_logs (admin_id, action, target_type, target_id, metadata, ip_address)
    values (p_admin_id, case when p_on then 'mail_code_pause_started' else 'mail_code_pause_ended' end, 'system', v_pause.id::text, jsonb_build_object('ends_at', v_pause.ends_at), p_ip_address);
  end if;
  return (select p.ends_at from public.mail_code_pauses p where p.ended_at is null);
end;
$$;

-- An app's code makes the sign-in service end every session of the account that
-- has shown no app, in the same step. One on a remembered device has shown it
-- before, so it stays; every other end (signing out, a new password, a ban)
-- ends it as before. The tables belong to the sign-in service and may change
-- with it: whatever goes wrong here, the session ends as the service wants it,
-- and the device asks for a code again. So no error keeps anyone from signing
-- in or out, and none keeps a session. No column of the service stands in the
-- trigger itself, that would block a change of its type.
create or replace function private.keep_remembered_session()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.aal::text is distinct from 'aal2'
    and exists (select 1 from public.confirmed_sessions c where c.session_id = old.id and c.user_id = old.user_id and c.method = 'app-device')
    and exists (
      select 1 from auth.mfa_amr_claims m
      join auth.sessions s on s.id = m.session_id
      where s.user_id = old.user_id and s.id <> old.id and m.authentication_method = 'totp' and m.xmin = pg_current_xact_id()::xid
    )
  then
    return null;
  end if;
  return old;
exception when others then
  raise warning 'keep_remembered_session: %', sqlstate;
  return old;
end;
$$;

-- Without the right to it, remembered devices with an app ask for a code more often
do $$
begin
  if has_table_privilege('auth.sessions', 'TRIGGER') then
    create trigger keep_remembered_session
      before delete on auth.sessions
      for each row execute function private.keep_remembered_session();
  else
    raise warning 'keep_remembered_session: no right to a trigger on auth.sessions';
  end if;
end;
$$;

-- What a new password, another second factor or signing out everywhere ends:
-- every remembered device, the sessions that rest on one, and codes on their way
create or replace function public.forget_second_factors(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.trusted_devices d where d.user_id = p_user_id;
  delete from public.confirmed_sessions c where c.user_id = p_user_id and c.method in ('mail-device', 'app-device');
  update public.sign_in_attempts a set finished_at = now(), sealed_session = null where a.user_id = p_user_id and a.finished_at is null;
$$;

-- Every five minutes. Attempts keep only counts and times after they end, and
-- nothing of them stays longer than a day; a session's note goes with it.
create or replace function private.purge_sign_ins()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.sign_in_attempts a set finished_at = now(), sealed_session = null
  where a.finished_at is null and private.sign_in_attempt_ends(a) <= now();
  delete from public.sign_in_attempts a where a.created_at < now() - interval '23 hours 30 minutes';
  delete from public.trusted_devices d where d.expires_at <= now();
  delete from public.confirmed_sessions c where not exists (select 1 from auth.sessions s where s.id = c.session_id);

  with over as (
    update public.mail_code_pauses p set ended_at = p.ends_at
    where p.ended_at is null and p.ends_at <= now()
    returning p.id, p.started_by, p.ends_at
  )
  insert into public.admin_audit_logs (admin_id, action, target_type, target_id, metadata, created_at)
  select o.started_by, 'mail_code_pause_expired', 'system', o.id::text, '{}'::jsonb, o.ends_at from over o;
  perform private.end_paused_sign_ins();
  delete from public.mail_code_pauses p where p.ended_at < now() - interval '30 days';
end;
$$;

revoke all on function private.mail_code_refusal(uuid, boolean) from public, anon, authenticated;
revoke all on function private.sign_in_attempt_ends(public.sign_in_attempts) from public, anon, authenticated;
revoke all on function private.purge_sign_ins() from public, anon, authenticated;
revoke all on function private.end_paused_sign_ins() from public, anon, authenticated;
revoke all on function private.keep_remembered_session() from public, anon, authenticated;
revoke all on function public.open_sign_in_attempt(uuid, uuid, boolean, text, text, text) from public, anon, authenticated;
revoke all on function public.add_sign_in_code(text, text) from public, anon, authenticated;
revoke all on function public.take_back_sign_in_code(text, text) from public, anon, authenticated;
revoke all on function public.take_sign_in_try(text, text) from public, anon, authenticated;
revoke all on function public.pause_mail_codes(uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.forget_second_factors(uuid) from public, anon, authenticated;
grant execute on function public.open_sign_in_attempt(uuid, uuid, boolean, text, text, text) to service_role;
grant execute on function public.add_sign_in_code(text, text) to service_role;
grant execute on function public.take_back_sign_in_code(text, text) to service_role;
grant execute on function public.take_sign_in_try(text, text) to service_role;
grant execute on function public.pause_mail_codes(uuid, boolean, text) to service_role;
grant execute on function public.forget_second_factors(uuid) to service_role;

select cron.schedule('purge-sign-ins', '*/5 * * * *', 'select private.purge_sign_ins()');
