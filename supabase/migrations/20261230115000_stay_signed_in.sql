-- "Keep me signed in": with it a sign-in lasts until its device has not been
-- used for 30 days, without it until the browser closes or 24 hours without
-- use. Every use starts the time anew (src/lib/auth/staySignedIn.ts). Known
-- devices, which only spare a warning, are kept for the same 30 days.

-- Whoever is signed in now stays so
alter table public.confirmed_sessions
  add column stays boolean not null default true,
  add column used_at timestamptz not null default now(),
  -- It ended only because nobody used it: an open page then keeps what was typed (middleware.ts)
  add column ran_out_at timestamptz;

-- When a sign-in without use ends
create or replace function private.sign_in_ends(p_stays boolean, p_used_at timestamptz)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select p_used_at + case when p_stays then interval '720 hours' else interval '24 hours' end;
$$;

-- Notes that a sign-in and its device are in use: at most once a day, a
-- sign-in that ends sooner every 15 minutes. One that is over stays over.
create or replace function public.note_sign_in_use(p_user_id uuid, p_session_id uuid, p_device_hash text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.confirmed_sessions c set used_at = now()
  where c.session_id = p_session_id and c.user_id = p_user_id
    and private.sign_in_ends(c.stays, c.used_at) > now()
    and c.used_at < now() - case when c.stays then interval '1 day' else interval '15 minutes' end;
  update public.account_devices d set last_seen_at = now()
  where d.user_id = p_user_id and d.device_hash = p_device_hash and d.last_seen_at < now() - interval '1 day';
$$;

-- When this migration ran: sign-ins from before may have no note, and nobody is
-- signed out because of that
do $$
begin
  execute format('create or replace function private.sign_ins_noted_since() returns timestamptz language sql immutable set search_path = '''' as %L', format('select %L::timestamptz', now()));
end;
$$;

-- The guard refuses a sign-in the moment it is over; this ends it at the
-- sign-in service as well. Without a note, one from before this migration and
-- one with an app's code end after 30 days without use, a later one never
-- showed a second factor and ends after a day. The tables belong to that service and may change with it, so what goes wrong
-- here is told and stops nothing else.
create or replace function private.end_unused_sign_ins()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.confirmed_sessions c set ran_out_at = now()
  where c.ran_out_at is null and private.sign_in_ends(c.stays, c.used_at) <= now() and exists (select 1 from auth.sessions s where s.id = c.session_id);
  delete from auth.sessions s
  where s.created_at < now() - interval '1 day'
    and case
      when exists (select 1 from public.confirmed_sessions c where c.session_id = s.id)
        then exists (select 1 from public.confirmed_sessions c where c.session_id = s.id and private.sign_in_ends(c.stays, c.used_at) <= now())
      when s.aal::text = 'aal2' or s.created_at < private.sign_ins_noted_since() then coalesce(s.refreshed_at at time zone 'utc', s.created_at) < now() - interval '720 hours'
      else true
    end;
exception when others then
  raise warning 'end_unused_sign_ins: %', sqlstate;
end;
$$;

create or replace function private.purge_account_devices()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.account_devices where last_seen_at < now() - interval '30 days';
$$;

-- As in 20261230110000_second_factor.sql, and forgets which sign-ins ran out:
-- pages of the account that are still open then leave like all others
create or replace function public.forget_second_factors(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.trusted_devices d where d.user_id = p_user_id;
  delete from public.confirmed_sessions c where c.user_id = p_user_id and (c.method in ('mail-device', 'app-device') or c.ran_out_at is not null);
  update public.sign_in_attempts a set finished_at = now(), sealed_session = null where a.user_id = p_user_id and a.finished_at is null;
$$;

-- As there, but keeps the note of a sign-in that ran out for 30 days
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
  delete from public.confirmed_sessions c where not exists (select 1 from auth.sessions s where s.id = c.session_id)
    and (c.ran_out_at is null or c.ran_out_at < now() - interval '30 days');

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

revoke all on function private.sign_in_ends(boolean, timestamptz) from public, anon, authenticated;
revoke all on function private.sign_ins_noted_since() from public, anon, authenticated;
revoke all on function private.end_unused_sign_ins() from public, anon, authenticated;
revoke all on function public.note_sign_in_use(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.note_sign_in_use(uuid, uuid, text) to service_role;

select cron.schedule('end-unused-sign-ins', '3-59/5 * * * *', 'select private.end_unused_sign_ins()');
