-- Login password reset with the recovery seed. The server encapsulates a
-- secret to the user's public hybrid KEM keys; only a browser that opens the
-- recovery seed vault can return it. The seed never leaves the browser, the
-- table stores only a hash of the secret. Rows for unknown identifiers carry
-- user_id null, so they look like real challenges and can never succeed.

create table public.password_seed_challenges (
  id uuid primary key default private.uuid_v7(),
  user_id uuid references auth.users (id) on delete cascade,
  identifier_hash text not null check (identifier_hash ~ '^[0-9a-f]{64}$'),
  secret_hash text not null check (secret_hash ~ '^[0-9a-f]{64}$'),
  attempts smallint not null default 0 check (attempts between 0 and 10),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

comment on table public.password_seed_challenges is
  'One-time challenges for the login password reset with the recovery seed; server-side only (service role).';

create index password_seed_challenges_identifier_idx on public.password_seed_challenges (identifier_hash, created_at desc);
create index password_seed_challenges_expires_idx on public.password_seed_challenges (expires_at);
create index password_seed_challenges_user_idx on public.password_seed_challenges (user_id) where user_id is not null;

alter table public.password_seed_challenges enable row level security;
revoke all on table public.password_seed_challenges from anon, authenticated;

-- Counts one attempt; returns the row only while it is open
create or replace function public.claim_password_seed_challenge(p_id uuid, p_max_attempts integer)
returns table (user_id uuid, secret_hash text)
language sql
volatile
security definer
set search_path = ''
as $$
  update public.password_seed_challenges c
     set attempts = c.attempts + 1
   where c.id = p_id
     and c.used_at is null
     and c.expires_at > now()
     and c.attempts < p_max_attempts
  returning c.user_id, c.secret_hash;
$$;

revoke all on function public.claim_password_seed_challenge(uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_password_seed_challenge(uuid, integer) to service_role;
