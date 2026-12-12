-- Phase S: session timer (plan 20261212_plan_alpha_launch, section 10).
--
-- DM roles may plan when a session ends, at the start or while it runs
-- ("+30 min"). The planned end is plaintext like the start and end times;
-- it says nothing about the content. Nothing ends a session on its own.

alter table public.campaign_sessions
  add column planned_end_at timestamptz null,
  add constraint campaign_sessions_planned_end check (
    planned_end_at is null or (planned_end_at > started_at and planned_end_at <= started_at + interval '24 hours')
  );

comment on column public.campaign_sessions.planned_end_at is
  'When DM roles plan to end the session; drives the timer bar. Never ends the session automatically.';

-- Sessions keep their start. A running session may get a new planned end
-- (in the future) or be ended once; an ended session never changes.
create or replace function private.protect_campaign_session()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.started_at := now();
    new.ended_at := null;
    if new.planned_end_at is not null and new.planned_end_at <= now() then
      raise exception 'The planned end lies in the past' using errcode = '23514';
    end if;
    return new;
  end if;

  if new.campaign_id <> old.campaign_id or new.started_at <> old.started_at or old.ended_at is not null then
    raise exception 'Play sessions can only be ended' using errcode = '42501';
  end if;

  if new.ended_at is not null then
    new.ended_at := now();
    new.planned_end_at := old.planned_end_at;
  elsif new.planned_end_at is distinct from old.planned_end_at
        and new.planned_end_at is not null and new.planned_end_at <= now() then
    raise exception 'The planned end lies in the past' using errcode = '23514';
  end if;
  return new;
end;
$$;
