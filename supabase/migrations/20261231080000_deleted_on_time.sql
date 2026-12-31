-- What the privacy policy says about deleting, two promises kept to the hour.

-- 1. A new mail address nobody confirmed is deleted within 48 hours; the privacy
-- policy says so. Its links count for a day (`otp_expiry`), so nothing that
-- still works is lost. An hour is left for the distance between two runs.

-- The account keeps its address, its password and its sign-ins. The sign-in
-- service holds the new address twice: on the account and with the links.
create function private.purge_unconfirmed_addresses()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update auth.users u
  set email_change = '', email_change_token_new = '', email_change_token_current = '', email_change_confirm_status = 0, email_change_sent_at = null
  where coalesce(u.email_change, '') <> ''
    and coalesce(u.email_change_sent_at, '-infinity') < now() - interval '47 hours';

  -- Also what a change that was confirmed or replaced left behind
  delete from auth.one_time_tokens t
  using auth.users u
  where u.id = t.user_id and coalesce(u.email_change, '') = ''
    and t.token_type in ('email_change_token_new', 'email_change_token_current');
end;
$$;

revoke all on function private.purge_unconfirmed_addresses() from public, anon, authenticated;

select cron.schedule('purge-unconfirmed-addresses', '1-59/5 * * * *', 'select private.purge_unconfirmed_addresses()');

-- 2. Browser, system, country, last use, the time of the code and the wish to
-- stay signed in go the moment a sign-in ends.
-- One that ran out keeps its note for 30 days, so an open page knows why it
-- ended and keeps what was typed (middleware.ts); the note says nothing else.
alter table public.confirmed_sessions alter column used_at drop not null;

-- As in 20261230115000_stay_signed_in.sql. A sign-in without a last use is over
create or replace function private.end_unused_sign_ins()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.confirmed_sessions c set ran_out_at = now(), used_at = null, browser = null, system = null, country = null, confirmed_at = 'epoch', stays = false
  where c.ran_out_at is null and private.sign_in_ends(c.stays, c.used_at) <= now() and exists (select 1 from auth.sessions s where s.id = c.session_id);
  delete from auth.sessions s
  where s.created_at < now() - interval '1 day'
    and case
      when exists (select 1 from public.confirmed_sessions c where c.session_id = s.id)
        then exists (select 1 from public.confirmed_sessions c where c.session_id = s.id and (c.used_at is null or private.sign_in_ends(c.stays, c.used_at) <= now()))
      when s.aal::text = 'aal2' or s.created_at < private.sign_ins_noted_since() then coalesce(s.refreshed_at at time zone 'utc', s.created_at) < now() - interval '720 hours'
      else true
    end;
exception when others then
  raise warning 'end_unused_sign_ins: %', sqlstate;
end;
$$;

update public.confirmed_sessions set used_at = null, browser = null, system = null, country = null, confirmed_at = 'epoch', stays = false where ran_out_at is not null;
