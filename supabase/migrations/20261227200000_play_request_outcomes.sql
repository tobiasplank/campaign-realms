-- A Dungeon Master's change on a player's sheet counts exactly once, also
-- when the answer to sending it got lost.
--
-- The browser repeats a change under the same id until it knows that it
-- arrived. For that the server remembers for two days what became of a
-- finished one: the owner's browser stored it (`applied`), or it went without
-- that (unreadable, character handed over or turned into an NPC, withdrawn).
-- An id belongs to its character and sender: nobody takes or asks for one of
-- somebody else.

create table public.character_play_outcomes (
  character_id uuid not null references public.characters(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  applied boolean not null,
  finished_at timestamptz not null default now(),
  primary key (character_id, sender_id, request_id)
);

comment on table public.character_play_outcomes is
  'What became of a play request (character_play_requests) that is gone, for two days; no content. Written only by triggers, read only through play_request_outcomes.';

create index idx_character_play_outcomes_finished on public.character_play_outcomes (finished_at);
create index idx_character_play_outcomes_sender on public.character_play_outcomes (sender_id);
create index idx_character_play_outcomes_campaign on public.character_play_outcomes (campaign_id);

alter table public.character_play_outcomes enable row level security;
revoke all on public.character_play_outcomes from public, anon, authenticated;
grant select, insert, update, delete on public.character_play_outcomes to service_role;

/* Every way a change goes counts as dropped, except the one finish_play_requests names */
create function private.note_play_outcome()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Gone with its character, campaign or sender: nobody is left to ask
  insert into public.character_play_outcomes (character_id, sender_id, request_id, campaign_id, applied)
  select old.character_id, old.sender_id, old.id, old.campaign_id, coalesce(current_setting('realm.play_requests_applied', true), '') = 'yes'
   where exists (select 1 from public.characters c where c.id = old.character_id)
     and exists (select 1 from public.campaigns c where c.id = old.campaign_id)
     and exists (select 1 from auth.users u where u.id = old.sender_id)
  on conflict do nothing;
  return null;
end;
$$;
revoke all on function private.note_play_outcome() from public, anon, authenticated;

create trigger note_play_outcome
  after delete on public.character_play_requests
  for each row when (old.kind = 'change') execute function private.note_play_outcome();

/* After the insert: while the owner's browser removes the same id, the insert waits for it and only then sees the outcome */
create function private.refuse_finished_play_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.character_play_outcomes o
     where o.character_id = new.character_id and o.sender_id = new.sender_id and o.request_id = new.id
  ) then
    raise exception 'This change arrived before' using errcode = '23505', detail = 'request_finished';
  end if;
  return null;
end;
$$;
revoke all on function private.refuse_finished_play_request() from public, anon, authenticated;

create trigger refuse_finished_play_request
  after insert on public.character_play_requests
  for each row when (new.kind = 'change') execute function private.refuse_finished_play_request();

/* Removes requests with the caller's rights (policy character_play_requests_delete). Only whoever holds the sheet can have stored one */
create function public.finish_play_requests(p_character_id uuid, p_ids uuid[], p_applied boolean)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform set_config('realm.play_requests_applied', case when p_applied and private.character_reader(p_character_id) = (select auth.uid()) then 'yes' else '' end, true);
  delete from public.character_play_requests r where r.character_id = p_character_id and r.id = any(p_ids);
  perform set_config('realm.play_requests_applied', '', true);
end;
$$;
revoke all on function public.finish_play_requests(uuid, uuid[], boolean) from public, anon;
grant execute on function public.finish_play_requests(uuid, uuid[], boolean) to authenticated;

/* What became of the caller's own changes; one that is not listed never arrived or was finished more than two days ago */
create function public.play_request_outcomes(p_character_id uuid, p_ids uuid[])
returns table (request_id uuid, outcome text)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, 'waiting'
    from public.character_play_requests r
   where r.character_id = p_character_id and r.sender_id = (select auth.uid()) and r.id = any(p_ids)
     and private.is_campaign_member(r.campaign_id)
  union all
  select o.request_id, case when o.applied then 'applied' else 'dropped' end
    from public.character_play_outcomes o
   where o.character_id = p_character_id and o.sender_id = (select auth.uid()) and o.request_id = any(p_ids)
     and private.is_campaign_member(o.campaign_id);
$$;
revoke all on function public.play_request_outcomes(uuid, uuid[]) from public, anon;
grant execute on function public.play_request_outcomes(uuid, uuid[]) to authenticated;

create function private.purge_play_outcomes()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.character_play_outcomes where finished_at < now() - interval '2 days';
$$;
revoke all on function private.purge_play_outcomes() from public, anon, authenticated;

select cron.schedule('purge-play-outcomes', '51 * * * *', 'select private.purge_play_outcomes()');
