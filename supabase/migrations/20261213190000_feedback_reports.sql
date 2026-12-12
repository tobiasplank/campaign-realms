-- Phase F: feedback and bug reports (plan 20261212_plan_alpha_launch, section 23).
--
-- - feedback_reports: what members write in the feedback form; user_id only
--   when they chose to leave contact details, null when anonymous.
-- - bug_reports: sanitized error data (no user id, no content; see
--   src/lib/feedback/sanitize.ts, applied in the browser and again on the
--   server).
-- - Admins read and work on both through API routes with the service role;
--   completing a report deletes it. No policies: members never read them.

create table public.feedback_reports (
  id          uuid primary key default private.uuid_v7(),
  kind        text not null check (kind in ('idea', 'problem', 'praise')),
  message     text not null check (char_length(message) between 1 and 4000),
  contact     text check (contact is null or char_length(contact) <= 200),
  user_id     uuid references auth.users(id) on delete set null,
  status      text not null default 'new' check (status in ('new', 'in_progress')),
  admin_note  text check (admin_note is null or char_length(admin_note) <= 2000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  -- Anonymous feedback never stores who wrote it
  constraint feedback_reports_anonymous check (user_id is not null or contact is null)
);

create table public.bug_reports (
  id          uuid primary key default private.uuid_v7(),
  code        text not null default '' check (char_length(code) <= 80),
  message     text not null default '' check (char_length(message) <= 500),
  stack       text not null default '' check (char_length(stack) <= 3000),
  route       text not null default '' check (char_length(route) <= 200),
  version     text not null default '' check (char_length(version) <= 40),
  user_agent  text not null default '' check (char_length(user_agent) <= 120),
  locale      text not null default 'en' check (char_length(locale) <= 5),
  comment     text not null default '' check (char_length(comment) <= 2000),
  errors      jsonb not null default '[]'::jsonb check (jsonb_typeof(errors) = 'array' and octet_length(errors::text) <= 20000),
  status      text not null default 'new' check (status in ('new', 'in_progress')),
  admin_note  text check (admin_note is null or char_length(admin_note) <= 2000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index feedback_reports_created_idx on public.feedback_reports (created_at desc);
create index bug_reports_created_idx on public.bug_reports (created_at desc);

alter table public.feedback_reports enable row level security;
alter table public.bug_reports enable row level security;
revoke all on public.feedback_reports from anon, authenticated;
revoke all on public.bug_reports from anon, authenticated;

comment on table public.feedback_reports is 'Feedback from members (phase F); admins only through the service role.';
comment on table public.bug_reports is 'Sanitized bug reports without user ids or content (phase F); admins only through the service role.';
