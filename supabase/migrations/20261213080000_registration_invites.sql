-- Registration invites (closed alpha, plan 20261212_plan_alpha_launch.md, A1)
--
-- New accounts need a registration code while system_settings.registration_open
-- is false. The rule is enforced inside the database, so it holds for the
-- app's register route, direct calls to GoTrue's /auth/v1/signup (the anon key
-- is public) and new accounts from sign-in providers alike:
--
-- 1. The auth hook public.hook_before_user_created rejects the sign-up before
--    the user row exists when no valid code is in the user metadata.
-- 2. handle_new_user consumes one use of the code in the same transaction as
--    the insert, so two sign-ups racing for the last use cannot both succeed.
--
-- The tables have RLS without policies: only the service role (admin API) and
-- the security-definer functions below touch them.

-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------
create table public.registration_invites (
  id                 uuid primary key default private.uuid_v7(),
  -- Stored uppercase without separator; shown as XXXXX-XXXXX. 50 bits.
  code               text not null default upper(private.random_code(10)),
  -- Admin note such as the invitee's first name; never an email address
  note               text,
  -- Optional campaign invite the new account lands on after confirming
  campaign_invite_id uuid references public.campaign_invites(id) on delete set null,
  created_by         uuid references auth.users(id) on delete set null,
  expires_at         timestamptz not null default (now() + interval '7 days'),
  max_uses           integer,
  use_count          integer not null default 0,
  revoked_at         timestamptz,
  created_at         timestamptz not null default now(),

  constraint registration_invites_code_key unique (code),
  constraint registration_invites_code_format check (code ~ '^[0-9A-HJKMNP-TV-Z]{10}$'),
  constraint registration_invites_note_length check (note is null or char_length(note) <= 80),
  constraint registration_invites_max_uses_check check (max_uses is null or max_uses between 1 and 50),
  constraint registration_invites_use_count_check check (use_count >= 0 and (max_uses is null or use_count <= max_uses)),
  constraint registration_invites_expiry_check check (expires_at > created_at and expires_at <= created_at + interval '30 days')
);

comment on table public.registration_invites is
  'Registration links for the closed alpha. Service role and security-definer functions only.';

create index registration_invites_created_by_idx on public.registration_invites (created_by);
create index registration_invites_campaign_invite_id_idx on public.registration_invites (campaign_invite_id);

create table public.registration_invite_uses (
  invite_id uuid not null references public.registration_invites(id) on delete cascade,
  user_id   uuid not null references auth.users(id) on delete cascade,
  used_at   timestamptz not null default now(),
  primary key (invite_id, user_id)
);

comment on table public.registration_invite_uses is
  'Which account registered through which registration link (admin overview).';

create index registration_invite_uses_user_id_idx on public.registration_invite_uses (user_id);

alter table public.registration_invites enable row level security;
alter table public.registration_invite_uses enable row level security;

revoke all on public.registration_invites from anon, authenticated;
revoke all on public.registration_invite_uses from anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Validity check
-- -----------------------------------------------------------------------------
create or replace function private.registration_invite_valid(p_code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.registration_invites i
    where i.code = private.normalize_invite_code(p_code)
      and i.revoked_at is null
      and i.expires_at > now()
      and (i.max_uses is null or i.use_count < i.max_uses)
  );
$$;

revoke all on function private.registration_invite_valid(text) from public;

-- For the register page: valid or not, nothing else. Unknown, revoked,
-- expired and used-up codes look the same.
create or replace function public.check_registration_invite(p_code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.registration_invite_valid(p_code);
$$;

revoke all on function public.check_registration_invite(text) from public;
grant execute on function public.check_registration_invite(text) to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Auth hook: before a user is created
-- -----------------------------------------------------------------------------
-- Enabled in supabase/config.toml ([auth.hook.before_user_created]) and, on
-- self-hosted GoTrue, via GOTRUE_HOOK_BEFORE_USER_CREATED_ENABLED / _URI.
create or replace function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_open boolean;
begin
  select s.registration_open into v_open from public.system_settings s where s.id = 1;
  if coalesce(v_open, true) then
    return '{}'::jsonb;
  end if;

  if private.registration_invite_valid(event->'user'->'user_metadata'->>'registration_code') then
    return '{}'::jsonb;
  end if;

  return jsonb_build_object(
    'error', jsonb_build_object('http_code', 403, 'message', 'registration_invite_required')
  );
end;
$$;

revoke all on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;

-- -----------------------------------------------------------------------------
-- 4. New users consume one use of their code
-- -----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_base text;
  v_username text;
  v_attempt integer := 0;
  v_code text;
  v_invite uuid;
  v_open boolean;
begin
  -- Registration code: counted here, in the transaction of the insert. The
  -- hook already rejected invalid codes; a code used up in the meantime by a
  -- parallel sign-up fails here.
  v_code := nullif(new.raw_user_meta_data->>'registration_code', '');
  if v_code is not null then
    update public.registration_invites i
    set use_count = i.use_count + 1
    where i.code = private.normalize_invite_code(v_code)
      and i.revoked_at is null
      and i.expires_at > now()
      and (i.max_uses is null or i.use_count < i.max_uses)
    returning i.id into v_invite;

    if v_invite is not null then
      insert into public.registration_invite_uses (invite_id, user_id) values (v_invite, new.id);
    end if;
  end if;

  if v_invite is null then
    select s.registration_open into v_open from public.system_settings s where s.id = 1;
    if not coalesce(v_open, true) then
      raise exception 'registration_invite_required' using errcode = 'P0001';
    end if;
  end if;

  v_base := regexp_replace(
    coalesce(new.raw_user_meta_data->>'username', new.raw_user_meta_data->>'user_name', split_part(new.email, '@', 1), ''),
    '[^A-Za-z0-9_-]', '', 'g'
  );
  v_base := left(v_base, 19);
  if char_length(v_base) < 3 then
    v_base := 'adventurer';
  end if;

  v_username := v_base;
  while exists (select 1 from public.profiles p where lower(p.username) = lower(v_username)) loop
    v_attempt := v_attempt + 1;
    if v_attempt > 20 then
      raise exception 'No free username for %', v_base using errcode = '23505';
    end if;
    v_username := v_base || '-' || lpad((floor(random() * 10000))::int::text, 4, '0');
  end loop;

  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    v_username,
    left(coalesce(new.raw_user_meta_data->>'display_name', new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', v_username), 32)
  )
  on conflict (id) do update
  set
    username = coalesce(public.profiles.username, excluded.username),
    updated_at = timezone('utc'::text, now());

  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Where a registration link leads after confirmation
-- -----------------------------------------------------------------------------
-- The coupled campaign invite code, if that invite is still usable. Callable
-- by anyone holding a valid registration code (the code is the secret).
create or replace function public.registration_invite_target(p_code text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select ci.code
  from public.registration_invites i
  join public.campaign_invites ci on ci.id = i.campaign_invite_id
  where i.code = private.normalize_invite_code(p_code)
    and i.revoked_at is null
    and i.expires_at > now()
    and (i.max_uses is null or i.use_count < i.max_uses)
    and ci.revoked_at is null
    and ci.expires_at > now()
    and (ci.max_uses is null or ci.use_count < ci.max_uses);
$$;

revoke all on function public.registration_invite_target(text) from public;
grant execute on function public.registration_invite_target(text) to anon, authenticated, service_role;
