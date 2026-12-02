-- =============================================================================
-- UUIDv7 primary keys, compact campaign URLs and expiring invite links
--
-- 1. private.uuid_v7(): time-ordered UUIDs (RFC 9562). Postgres 17 has no
--    native uuidv7(); once the project runs Postgres 18, replace the body with
--    `select uuidv7()` and every default follows.
-- 2. private.random_code(n): n characters of Crockford Base32 (no I, L, O, U),
--    drawn from pgcrypto. 32 symbols divide 256, so byte % 32 has no bias.
-- 3. campaigns.public_id: 10-character lowercase code used in browser URLs
--    (/campaigns/k7mq2xp9az). The UUID stays the internal primary key.
-- 4. campaign_invites: expiring, revocable, optionally use-limited invite
--    codes. Redeemed only through public.redeem_campaign_invite().
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. UUIDv7 generator
-- -----------------------------------------------------------------------------
create or replace function private.uuid_v7()
returns uuid
language sql
volatile
set search_path = ''
as $$
  -- 48-bit Unix millisecond timestamp, then the random bits of a v4 UUID.
  -- Setting bits 52 and 53 turns version nibble 0100 (v4) into 0111 (v7);
  -- the RFC variant bits from gen_random_uuid() are kept.
  select encode(
    set_bit(
      set_bit(
        overlay(
          uuid_send(gen_random_uuid())
          placing substring(int8send((extract(epoch from clock_timestamp()) * 1000)::bigint) from 3)
          from 1 for 6
        ),
        52, 1
      ),
      53, 1
    ),
    'hex'
  )::uuid;
$$;

comment on function private.uuid_v7() is
  'Time-ordered UUIDv7. Replace the body with uuidv7() on Postgres 18+.';

grant execute on function private.uuid_v7() to authenticated, service_role;

alter table public.admin_audit_logs                  alter column id set default private.uuid_v7();
alter table public.campaign_keys                     alter column id set default private.uuid_v7();
alter table public.campaign_members                  alter column id set default private.uuid_v7();
alter table public.campaign_messages                 alter column id set default private.uuid_v7();
alter table public.campaign_secrets                  alter column id set default private.uuid_v7();
alter table public.campaign_social_recovery_settings alter column id set default private.uuid_v7();
alter table public.campaign_social_recovery_shards   alter column id set default private.uuid_v7();
alter table public.campaigns                         alter column id set default private.uuid_v7();
alter table public.device_handshake_requests         alter column id set default private.uuid_v7();
alter table public.user_key_vaults                   alter column id set default private.uuid_v7();
alter table public.user_recovery_codes               alter column id set default private.uuid_v7();

-- -----------------------------------------------------------------------------
-- 2. Short random codes (Crockford Base32, lowercase)
-- -----------------------------------------------------------------------------
create or replace function private.random_code(p_length integer)
returns text
language sql
volatile
set search_path = ''
as $$
  select string_agg(substr('0123456789abcdefghjkmnpqrstvwxyz', (get_byte(r.bytes, i) % 32) + 1, 1), '' order by i)
  from (select extensions.gen_random_bytes(p_length) as bytes) r,
       generate_series(0, p_length - 1) as i;
$$;

grant execute on function private.random_code(integer) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Compact public campaign id for URLs
-- -----------------------------------------------------------------------------
-- 32^10 (about 1.1e18) combinations; the unique constraint guards the
-- practically impossible collision. Existing rows are backfilled by the
-- volatile default.
alter table public.campaigns
  add column public_id text not null default private.random_code(10);

alter table public.campaigns
  add constraint campaigns_public_id_key unique (public_id),
  add constraint campaigns_public_id_format check (public_id ~ '^[0-9a-hjkmnp-tv-z]{10}$');

-- -----------------------------------------------------------------------------
-- 4. Invite links
-- -----------------------------------------------------------------------------
create table public.campaign_invites (
  id          uuid primary key default private.uuid_v7(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  -- Stored uppercase without separator; shown as XXXXX-XXXXX. 50 bits.
  code        text not null default upper(private.random_code(10)),
  role        text not null default 'player',
  created_by  uuid references auth.users(id) on delete set null,
  expires_at  timestamptz not null default (now() + interval '7 days'),
  max_uses    integer,
  use_count   integer not null default 0,
  revoked_at  timestamptz,
  created_at  timestamptz not null default now(),

  constraint campaign_invites_code_key unique (code),
  constraint campaign_invites_code_format check (code ~ '^[0-9A-HJKMNP-TV-Z]{10}$'),
  -- Ownership roles are never handed out through a link.
  constraint campaign_invites_role_check check (role in ('dm', 'player', 'guest')),
  constraint campaign_invites_max_uses_check check (max_uses is null or max_uses > 0),
  constraint campaign_invites_use_count_check check (use_count >= 0 and (max_uses is null or use_count <= max_uses)),
  constraint campaign_invites_expiry_check check (expires_at > created_at and expires_at <= created_at + interval '30 days')
);

create index campaign_invites_campaign_id_idx on public.campaign_invites (campaign_id);
create index campaign_invites_created_by_idx on public.campaign_invites (created_by);

alter table public.campaign_invites enable row level security;

-- Only owners and co-owners see and manage invites. Everyone else redeems
-- through the security-definer function below and never reads this table.
create policy "Owners and co-owners can view invites"
  on public.campaign_invites for select
  to authenticated
  using (private.has_campaign_role(campaign_id, array['owner', 'co_owner']));

create policy "Owners and co-owners can create invites"
  on public.campaign_invites for insert
  to authenticated
  with check (
    created_by = (select auth.uid())
    and use_count = 0
    and revoked_at is null
    and private.has_campaign_role(campaign_id, array['owner', 'co_owner'])
  );

create policy "Owners and co-owners can revoke invites"
  on public.campaign_invites for update
  to authenticated
  using (private.has_campaign_role(campaign_id, array['owner', 'co_owner']))
  with check (private.has_campaign_role(campaign_id, array['owner', 'co_owner']));

create policy "Owners and co-owners can delete invites"
  on public.campaign_invites for delete
  to authenticated
  using (private.has_campaign_role(campaign_id, array['owner', 'co_owner']));

-- Clients may only revoke; code, role, limits and counters are immutable.
revoke update on public.campaign_invites from authenticated;
grant update (revoked_at) on public.campaign_invites to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Invite helpers
-- -----------------------------------------------------------------------------
-- Normalizes user input the Crockford way: case-insensitive, separators
-- ignored, O read as 0 and I/L read as 1.
create or replace function private.normalize_invite_code(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select translate(upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g')), 'OIL', '011');
$$;

grant execute on function private.normalize_invite_code(text) to authenticated, service_role;

-- Preview shown on the join page before the user accepts. Returns nothing for
-- unknown, revoked, expired or used-up codes, so it reveals no more than a
-- valid code already grants.
create or replace function public.get_campaign_invite(p_code text)
returns table (
  campaign_title text,
  campaign_thumbnail_url text,
  role text,
  expires_at timestamptz,
  already_member boolean,
  campaign_public_id text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    c.title,
    c.thumbnail_url,
    i.role,
    i.expires_at,
    m.user_id is not null or c.owner_id = (select auth.uid()),
    -- Only members learn the campaign URL before joining.
    case when m.user_id is not null or c.owner_id = (select auth.uid()) then c.public_id end
  from public.campaign_invites i
  join public.campaigns c on c.id = i.campaign_id
  left join public.campaign_members m on m.campaign_id = c.id and m.user_id = (select auth.uid())
  where i.code = private.normalize_invite_code(p_code)
    and i.revoked_at is null
    and i.expires_at > now()
    and (i.max_uses is null or i.use_count < i.max_uses)
    and c.is_suspended = false
    and c.is_archived = false;
$$;

-- Redeems an invite for the calling user and returns the campaign public_id.
-- Errors are raised as stable message keys the API maps to i18n strings.
create or replace function public.redeem_campaign_invite(p_code text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_invite public.campaign_invites%rowtype;
  v_campaign public.campaigns%rowtype;
  v_member_count integer;
begin
  if v_user_id is null then
    raise exception 'invite_unauthenticated' using errcode = '28000';
  end if;

  -- Lock the invite so concurrent redemptions cannot exceed max_uses.
  select * into v_invite
  from public.campaign_invites
  where code = private.normalize_invite_code(p_code)
  for update;

  if not found or v_invite.revoked_at is not null then
    raise exception 'invite_invalid' using errcode = 'P0001';
  end if;
  if v_invite.expires_at <= now() then
    raise exception 'invite_expired' using errcode = 'P0001';
  end if;
  if v_invite.max_uses is not null and v_invite.use_count >= v_invite.max_uses then
    raise exception 'invite_used_up' using errcode = 'P0001';
  end if;

  -- Lock the campaign row so concurrent joins cannot exceed max_seats.
  select * into v_campaign
  from public.campaigns
  where id = v_invite.campaign_id
  for update;

  if not found or v_campaign.is_suspended or v_campaign.is_archived then
    raise exception 'invite_invalid' using errcode = 'P0001';
  end if;

  -- Already in the campaign: succeed without consuming a use.
  if v_campaign.owner_id = v_user_id or exists (
    select 1 from public.campaign_members
    where campaign_id = v_campaign.id and user_id = v_user_id
  ) then
    return v_campaign.public_id;
  end if;

  select count(*) into v_member_count
  from public.campaign_members
  where campaign_id = v_campaign.id;

  if v_member_count >= v_campaign.max_seats then
    raise exception 'invite_campaign_full' using errcode = 'P0001';
  end if;

  insert into public.campaign_members (campaign_id, user_id, role)
  values (v_campaign.id, v_user_id, v_invite.role);

  update public.campaign_invites
  set use_count = use_count + 1
  where id = v_invite.id;

  return v_campaign.public_id;
end;
$$;

revoke all on function public.get_campaign_invite(text) from public, anon;
revoke all on function public.redeem_campaign_invite(text) from public, anon;
grant execute on function public.get_campaign_invite(text) to authenticated;
grant execute on function public.redeem_campaign_invite(text) to authenticated;
