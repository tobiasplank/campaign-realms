-- Phase 13: account hardening and in-app notifications.
--
-- 1. handle_new_user: usernames from sign-in providers are cleaned up and
--    made unique (a taken name used to make the whole sign-up fail), and the
--    provider's avatar URL is no longer copied: it points to a third-party
--    host, and loading it would send the visitor's IP address there.
-- 2. notifications: one row per recipient and event, written only by
--    security-definer triggers. Rows carry ids, never names: campaign titles,
--    usernames and character links are resolved when they are read, and
--    encrypted names stay encrypted.

-- ---------------------------------------------------------------------------
-- 1. New users
-- ---------------------------------------------------------------------------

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
begin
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

-- ---------------------------------------------------------------------------
-- 2. Notifications
-- ---------------------------------------------------------------------------

create table public.notifications (
  id uuid primary key default private.uuid_v7(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in (
    'member_joined',
    'character_submitted',
    'character_approved',
    'party_requested',
    'party_accepted',
    'proposal_received',
    'proposal_answered'
  )),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  character_id uuid references public.characters (id) on delete cascade,
  -- What the notification is about, for merging repeats while unread
  subject_key text not null check (char_length(subject_key) <= 200),
  created_at timestamptz not null default now(),
  read_at timestamptz
);

comment on table public.notifications is
  'In-app notifications (phase 13). Written by triggers only; ids, no names.';

create index notifications_user_created_idx on public.notifications (user_id, created_at desc);
create unique index notifications_unread_subject_idx
  on public.notifications (user_id, kind, subject_key) where read_at is null;
create index notifications_campaign_idx on public.notifications (campaign_id);
create index notifications_character_idx on public.notifications (character_id) where character_id is not null;
create index notifications_actor_idx on public.notifications (actor_id) where actor_id is not null;

alter table public.notifications enable row level security;

create policy "Users read their notifications"
  on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Users mark their notifications read"
  on public.notifications for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users delete their notifications"
  on public.notifications for delete to authenticated
  using (user_id = (select auth.uid()));

-- Clients may only set read_at
revoke all on public.notifications from anon, authenticated;
grant select, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

/**
 * Notifies the given users, leaving out the acting user. A repeat of an
 * unread notification moves it to the top instead of adding a row. Each
 * user keeps at most 200 notifications; read ones go after 30 days.
 */
create or replace function private.notify(
  p_users uuid[],
  p_kind text,
  p_campaign_id uuid,
  p_character_id uuid,
  p_subject_key text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_user uuid;
begin
  foreach v_user in array (
    select coalesce(array_agg(distinct u), '{}') from unnest(p_users) u where u is not null and u is distinct from v_actor
  ) loop
    insert into public.notifications (user_id, kind, campaign_id, actor_id, character_id, subject_key)
    values (v_user, p_kind, p_campaign_id, v_actor, p_character_id, p_subject_key)
    on conflict (user_id, kind, subject_key) where read_at is null
    do update set created_at = now(), actor_id = excluded.actor_id;

    delete from public.notifications n
     where n.user_id = v_user
       and ((n.read_at is not null and n.read_at < now() - interval '30 days')
         or n.id in (
           select k.id from public.notifications k
            where k.user_id = v_user
            order by k.created_at desc, k.id desc
            offset 200
         ));
  end loop;
end;
$$;

/** The members with a DM role in a campaign */
create or replace function private.campaign_dm_ids(p_campaign_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(m.user_id), '{}')
    from public.campaign_members m
   where m.campaign_id = p_campaign_id
     and m.role in ('owner', 'co_owner', 'dm');
$$;

revoke all on function private.notify(uuid[], text, uuid, uuid, text) from public, anon, authenticated;
revoke all on function private.campaign_dm_ids(uuid) from public, anon, authenticated;

-- A new member joined: the DM roles hear about it
create or replace function private.notify_member_joined()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role <> 'owner' then
    perform private.notify(private.campaign_dm_ids(new.campaign_id), 'member_joined', new.campaign_id, null, new.user_id::text);
  end if;
  return null;
end;
$$;

create trigger notify_member_joined
  after insert on public.campaign_members
  for each row execute function private.notify_member_joined();

-- A complete character arrives in a campaign: the DM roles review it
create or replace function private.notify_character_submitted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'complete' and new.campaign_id is not null
     and (tg_op = 'INSERT' or old.status <> 'complete' or old.campaign_id is distinct from new.campaign_id) then
    perform private.notify(
      array_remove(private.campaign_dm_ids(new.campaign_id), new.owner_id),
      'character_submitted', new.campaign_id, new.id, new.id::text
    );
  end if;
  return null;
end;
$$;

create trigger notify_character_submitted
  after insert or update of status, campaign_id on public.characters
  for each row execute function private.notify_character_submitted();

-- A DM role approved a character: its owner hears about it
create or replace function private.notify_character_approved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  select c.owner_id into v_owner from public.characters c where c.id = new.character_id;
  perform private.notify(array[v_owner], 'character_approved', new.campaign_id, new.character_id, new.character_id::text);
  return null;
end;
$$;

create trigger notify_character_approved
  after insert on public.character_approvals
  for each row execute function private.notify_character_approved();

-- Party requests go to the DM roles, acceptances to the character's owner
create or replace function private.notify_party_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_subject text := new.party_id::text || ':' || new.character_id::text;
begin
  select c.owner_id into v_owner from public.characters c where c.id = new.character_id;
  if new.status = 'requested' and tg_op = 'INSERT' then
    perform private.notify(private.campaign_dm_ids(new.campaign_id), 'party_requested', new.campaign_id, new.character_id, v_subject);
  elsif new.status = 'active' and (tg_op = 'INSERT' or old.status <> 'active') then
    perform private.notify(array[v_owner], 'party_accepted', new.campaign_id, new.character_id, v_subject);
  end if;
  return null;
end;
$$;

create trigger notify_party_member
  after insert or update of status on public.campaign_party_members
  for each row execute function private.notify_party_member();

-- Proposals: sent ones go to the character's owner, answers to the author
create or replace function private.notify_character_proposal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  if tg_op = 'UPDATE' and new.status = old.status then
    return null;
  end if;
  if new.status = 'sent' then
    select c.owner_id into v_owner from public.characters c where c.id = new.character_id;
    perform private.notify(array[v_owner], 'proposal_received', new.campaign_id, new.character_id, new.id::text);
  elsif new.status = 'answered' then
    perform private.notify(array[new.author_id], 'proposal_answered', new.campaign_id, new.character_id, new.id::text);
  end if;
  return null;
end;
$$;

create trigger notify_character_proposal
  after insert or update of status on public.character_proposals
  for each row execute function private.notify_character_proposal();

-- ---------------------------------------------------------------------------
-- Realtime: notifications signal their recipient's user topic only
-- ---------------------------------------------------------------------------

create or replace function private.broadcast_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_row jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  old_row jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  row_data jsonb := coalesce(new_row, old_row);
  campaigns uuid[] := '{}';
  users uuid[] := '{}';
  target uuid;
begin
  case tg_table_name
    when 'campaigns' then
      campaigns := array[(row_data ->> 'id')::uuid];
    when 'character_key_grants' then
      select array[c.campaign_id] into campaigns
      from public.characters c
      where c.id = (row_data ->> 'character_id')::uuid and c.campaign_id is not null;
      users := array[(row_data ->> 'owner_id')::uuid];
    when 'characters' then
      campaigns := array_remove(array[(new_row ->> 'campaign_id')::uuid, (old_row ->> 'campaign_id')::uuid], null);
      users := array[(row_data ->> 'owner_id')::uuid];
    when 'campaign_members' then
      campaigns := array[(row_data ->> 'campaign_id')::uuid];
      users := array[(row_data ->> 'user_id')::uuid];
    when 'notifications' then
      users := array[(row_data ->> 'user_id')::uuid];
    else
      campaigns := array_remove(array[(row_data ->> 'campaign_id')::uuid], null);
  end case;

  foreach target in array (select coalesce(array_agg(distinct x), '{}') from unnest(campaigns) x) loop
    perform realtime.send(
      jsonb_build_object('table', tg_table_name, 'op', tg_op, 'campaign', target),
      'change',
      'campaign:' || target::text,
      true
    );
  end loop;

  foreach target in array (select coalesce(array_agg(distinct x), '{}') from unnest(users) x where x is not null) loop
    perform realtime.send(
      jsonb_build_object('table', tg_table_name, 'op', tg_op, 'campaign', campaigns[1]),
      'change',
      'user:' || target::text,
      true
    );
  end loop;

  return null;
end;
$$;

create trigger broadcast_change
  after insert or update or delete on public.notifications
  for each row execute function private.broadcast_change();
