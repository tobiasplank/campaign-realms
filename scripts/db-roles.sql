-- Roles and crowns in the database (plan 20261221_plan_next_stage/03_roles.md,
-- phase 2): who may do what, the silver crown and every deadline of a
-- take-over. Works on accounts and campaigns of its own and rolls everything
-- back. CI runs it after scripts/db-invariants.sql; locally:
--
--   podman exec -i supabase_db_supabase_campaign-realms psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < scripts/db-roles.sql

begin;

-- Registration may be closed; undone with everything else
update public.system_settings set registration_open = true;

create temp table t_users (name text primary key, id uuid not null default gen_random_uuid());
insert into t_users (name) values ('owner'), ('dm'), ('dm2'), ('player'), ('player2'), ('guest'), ('stranger');
grant select on t_users to authenticated;
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, last_sign_in_at)
select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-' || name || '@example.test',
       jsonb_build_object('username', 'rolestest' || name), now() - interval '100 days', now()
from t_users;

create function pg_temp.uid(p_name text) returns uuid language sql as $$ select id from t_users where name = p_name $$;

-- Runs a statement as a member; true when it changed or returned something
create function pg_temp.try_as(p_name text, p_sql text) returns text language plpgsql as $$
declare
  v_rows integer;
  v_detail text;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.uid(p_name), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pg_temp.uid(p_name)::text, true);
  set local role authenticated;
  begin
    execute p_sql;
    get diagnostics v_rows = row_count;
  exception when others then
    get stacked diagnostics v_detail = pg_exception_detail;
    reset role;
    perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
    return sqlstate || coalesce(' ' || nullif(v_detail, ''), '');
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
  return case when v_rows > 0 then 'ok' else 'nothing' end;
end;
$$;

create function pg_temp.expect(p_what text, p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then
    raise exception '%: expected %, got %', p_what, p_want, p_got;
  end if;
end;
$$;

create temp table t_ids (campaign uuid);
with c as (insert into public.campaigns (owner_id, title) values (pg_temp.uid('owner'), 'Roles test') returning id)
insert into t_ids select id from c;
create function pg_temp.camp() returns uuid language sql as $$ select campaign from t_ids $$;
create function pg_temp.owner() returns text language sql as $$
  select u.name from public.campaigns c join t_users u on u.id = c.owner_id where c.id = pg_temp.camp()
$$;
create function pg_temp.deputy() returns text language sql as $$
  select u.name from public.campaigns c join t_users u on u.id = c.deputy_owner_id where c.id = pg_temp.camp()
$$;
create function pg_temp.role_of(p_name text) returns text language sql as $$
  select m.role from public.campaign_members m where m.campaign_id = pg_temp.camp() and m.user_id = pg_temp.uid(p_name)
$$;
create function pg_temp.set_role(p_name text, p_role text) returns text language sql as $$
  select format('update public.campaign_members set role = %L where campaign_id = %L and user_id = %L', p_role, pg_temp.camp(), pg_temp.uid(p_name))
$$;
create function pg_temp.kick(p_name text) returns text language sql as $$
  select format('delete from public.campaign_members where campaign_id = %L and user_id = %L', pg_temp.camp(), pg_temp.uid(p_name))
$$;
-- The last time a member used the application
create function pg_temp.seen(p_name text, p_ago interval) returns void language sql as $$
  update auth.users set last_sign_in_at = now() - p_ago where id = pg_temp.uid(p_name);
$$;
create function pg_temp.ask(p_name text) returns text language plpgsql as $$
declare
  v_result text := pg_temp.try_as(p_name, format('select * from public.request_campaign_crown(%L)', pg_temp.camp()));
begin
  if v_result = 'ok' then
    perform public.start_crown_request(r.id, true) from public.campaign_crown_requests r where r.campaign_id = pg_temp.camp() and r.ended_at is null;
  end if;
  return v_result;
end;
$$;
-- Moves the running request into the past, as if this much time had gone by
create function pg_temp.pass_time(p_time interval) returns void language sql as $$
  update public.campaign_crown_requests set asked_at = asked_at - p_time, due_at = due_at - p_time, mailed_at = mailed_at - p_time;
$$;

do $test$
declare
  v_name text;
  v_camp uuid := pg_temp.camp();
  v_id uuid;
begin
  -- Names of older releases are stored as dm
  insert into public.campaign_members (campaign_id, user_id, role) values
    (v_camp, pg_temp.uid('owner'), 'owner'), (v_camp, pg_temp.uid('dm'), 'co_owner'), (v_camp, pg_temp.uid('dm2'), 'dm'),
    (v_camp, pg_temp.uid('player'), 'player'), (v_camp, pg_temp.uid('player2'), 'player'), (v_camp, pg_temp.uid('guest'), 'guest');
  perform pg_temp.expect('owner row', pg_temp.role_of('owner'), 'dm');
  perform pg_temp.expect('co_owner row', pg_temp.role_of('dm'), 'dm');
  perform pg_temp.expect('no silver crown by itself', pg_temp.deputy(), null);

  -- Bounds of direct writes (20261223140000): the routes check the same
  perform pg_temp.expect('a DM changes the title', pg_temp.try_as('dm', format('update public.campaigns set title = ''Roles test'', languages = ''{de,en}'', updated_at = now() where id = %L', v_camp)), 'ok');
  foreach v_name in array array['public_id = ''0123456789''', 'created_at = now()', 'fallback_banner = ''banner-x''', 'is_archived = true', 'owner_id = owner_id'] loop
    perform pg_temp.expect('a DM sets ' || v_name, pg_temp.try_as('dm', format('update public.campaigns set %s where id = %L', v_name, v_camp)), '42501');
  end loop;
  foreach v_name in array array['languages = ''{}''', 'languages = ''{de,NULL}''', 'languages = ''{german}''', 'languages = array_fill(''de''::text, array[11])',
    'thumbnail_url = ''https://example.test/a.webp''', 'thumbnail_url = repeat(''a'', 500000)', 'modules = ''[]''', 'modules = jsonb_build_object(''a'', repeat(''a'', 3000))'] loop
    perform pg_temp.expect('a DM sets ' || v_name, left(pg_temp.try_as('dm', format('update public.campaigns set %s where id = %L', v_name, v_camp)), 5), '23514');
  end loop;
  perform pg_temp.expect('an own name', pg_temp.try_as('player', format('update public.profiles set username = ''rolestest-p_1'', display_name = ''Ada'' where id = %L', pg_temp.uid('player'))), 'ok');
  perform pg_temp.expect('an own picture', pg_temp.try_as('player', format('update public.profiles set avatar_url = ''/api/assets/user-avatars/%s/a.webp'' where id = %L', pg_temp.uid('player'), pg_temp.uid('player'))), 'ok');
  foreach v_name in array array['username = ''visit example.test now''', 'username = ''ab''', 'display_name = repeat(''a'', 33)', 'avatar_url = ''https://example.test/a.png''',
    format('avatar_url = ''/api/assets/user-avatars/%s/a.webp''', pg_temp.uid('dm'))] loop
    perform pg_temp.expect('a member sets ' || v_name, left(pg_temp.try_as('player', format('update public.profiles set %s where id = %L', v_name, pg_temp.uid('player'))), 5), '23514');
  end loop;

  -- Play requests: readable for the owner and the sender while they are members
  insert into public.characters (owner_id, campaign_id) values (pg_temp.uid('player2'), v_camp) returning id into v_id;
  insert into public.character_play_requests (campaign_id, character_id, sender_id, kind, key_version, iv, ciphertext)
    values (v_camp, v_id, pg_temp.uid('dm2'), 'change', 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1040), 'hex'));
  perform pg_temp.expect('the sender reads the request', pg_temp.try_as('dm2', 'select 1 from public.character_play_requests'), 'ok');
  perform pg_temp.expect('the owner reads the request', pg_temp.try_as('player2', 'select 1 from public.character_play_requests'), 'ok');
  perform pg_temp.expect('another member does not', pg_temp.try_as('player', 'select 1 from public.character_play_requests'), 'nothing');
  delete from public.campaign_members where campaign_id = v_camp and user_id = pg_temp.uid('dm2');
  perform pg_temp.expect('a sender who left does not', pg_temp.try_as('dm2', 'select 1 from public.character_play_requests'), 'nothing');
  perform pg_temp.expect('nor withdraws it', pg_temp.try_as('dm2', 'delete from public.character_play_requests'), 'nothing');
  insert into public.campaign_members (campaign_id, user_id, role) values (v_camp, pg_temp.uid('dm2'), 'dm');
  delete from public.characters where id = v_id;

  -- Past sessions (20261223110000): DM roles only, over, without overlap, never by a plain insert, kept for good
  foreach v_name in array array['owner', 'dm', 'player', 'guest', 'stranger'] loop
    perform pg_temp.expect(v_name || ' adds a past session',
      pg_temp.try_as(v_name, format('select public.backfill_campaign_session(%L, now() - interval ''%s days'', now() - interval ''%s days'')', v_camp, case v_name when 'owner' then 50 else 40 end, case v_name when 'owner' then 50 else 40 end)),
      case when v_name in ('owner', 'dm') then 'ok' else '42501' end);
  end loop;
  perform pg_temp.expect('a session twice', pg_temp.try_as('dm', format('select public.backfill_campaign_session(%L, now() - interval ''41 days'', now() - interval ''40 days'')', v_camp)), '23505 session_overlap');
  perform pg_temp.expect('a session of tomorrow', pg_temp.try_as('dm', format('select public.backfill_campaign_session(%L, now(), now() + interval ''1 hour'')', v_camp)), '23514 session_times');
  perform pg_temp.expect('a session of two days', pg_temp.try_as('dm', format('select public.backfill_campaign_session(%L, now() - interval ''9 days'', now() - interval ''7 days'')', v_camp)), '23514 session_times');
  perform pg_temp.expect('a past session by hand', pg_temp.try_as('dm', format('insert into public.campaign_sessions (campaign_id, backfilled) values (%L, true)', v_camp)), '42501');
  perform pg_temp.expect('a session starts now', pg_temp.try_as('dm', format('insert into public.campaign_sessions (campaign_id, started_at) values (%L, now() - interval ''5 days'')', v_camp)), 'ok');
  if (select started_at from public.campaign_sessions where campaign_id = v_camp and ended_at is null) <> now() then
    raise exception 'a session kept a start of its own';
  end if;
  perform pg_temp.expect('a session turns into a past one', pg_temp.try_as('dm', format('update public.campaign_sessions set backfilled = true where campaign_id = %L and ended_at is null', v_camp)), '42501');
  update public.campaigns set message_retention_mode = 'sessions', message_retention_sessions = 2 where id = v_camp;
  if private.message_retention_cutoff(v_camp) <> '-infinity'::timestamptz then
    raise exception 'past sessions move the retention of the chat';
  end if;
  perform private.purge_expired_messages();
  if (select count(*) from public.campaign_sessions where campaign_id = v_camp) <> 3 then
    raise exception 'the hourly job deletes sessions';
  end if;

  -- Settings, invites, assistant: every DM, nobody else
  foreach v_name in array array['owner', 'dm', 'player', 'guest', 'stranger'] loop
    perform pg_temp.expect(v_name || ' changes settings',
      pg_temp.try_as(v_name, format('update public.campaigns set description = %L where id = %L', v_name, v_camp)),
      case when v_name in ('owner', 'dm') then 'ok' else 'nothing' end);
    perform pg_temp.expect(v_name || ' invites a player',
      pg_temp.try_as(v_name, format('insert into public.campaign_invites (campaign_id, role, created_by) values (%L, ''player'', %L)', v_camp, pg_temp.uid(v_name))),
      case when v_name in ('owner', 'dm') then 'ok' else '42501' end);
    perform pg_temp.expect(v_name || ' invites a DM',
      pg_temp.try_as(v_name, format('insert into public.campaign_invites (campaign_id, role, created_by) values (%L, ''dm'', %L)', v_camp, pg_temp.uid(v_name))),
      case when v_name = 'owner' then 'ok' else '42501' end);
    perform pg_temp.expect(v_name || ' switches the assistant',
      pg_temp.try_as(v_name, format('select public.set_campaign_assistant(%L, true)', v_camp)),
      case when v_name in ('owner', 'dm') then 'ok' else '42501' end);
    perform pg_temp.expect(v_name || ' takes the crown by hand',
      pg_temp.try_as(v_name, format('update public.campaigns set owner_id = %L where id = %L', pg_temp.uid(v_name), v_camp)),
      '42501');
    perform pg_temp.expect(v_name || ' writes the silver crown by hand',
      pg_temp.try_as(v_name, format('update public.campaigns set deputy_owner_id = %L where id = %L', pg_temp.uid('dm2'), v_camp)),
      '42501');
    if v_name <> 'owner' then
      perform pg_temp.expect(v_name || ' deletes the campaign', pg_temp.try_as(v_name, format('delete from public.campaigns where id = %L', v_camp)), 'nothing');
      perform pg_temp.expect(v_name || ' gives the silver crown',
        pg_temp.try_as(v_name, format('select public.set_campaign_deputy(%L, %L)', v_camp, pg_temp.uid('dm2'))), '42501 forbidden');
      perform pg_temp.expect(v_name || ' passes the crown on',
        pg_temp.try_as(v_name, format('select public.transfer_campaign_ownership(%L, %L, ''dm'')', v_camp, pg_temp.uid('dm2'))), '42501 forbidden');
    end if;
  end loop;
  -- A DM can't turn an invite for players into one for DMs
  perform pg_temp.expect('DM raises an invite', pg_temp.try_as('dm', format('update public.campaign_invites set role = ''dm'' where campaign_id = %L and role = ''player''', v_camp)), '42501');

  -- Roles: DMs move players and guests, only the owner makes and unmakes DMs
  perform pg_temp.expect('DM makes a guest', pg_temp.try_as('dm', pg_temp.set_role('player', 'guest')), 'ok');
  perform pg_temp.expect('DM makes a player', pg_temp.try_as('dm', pg_temp.set_role('player', 'player')), 'ok');
  perform pg_temp.expect('DM appoints a DM', pg_temp.try_as('dm', pg_temp.set_role('player', 'dm')), '42501 dm_role');
  perform pg_temp.expect('DM appoints with an old name', pg_temp.try_as('dm', pg_temp.set_role('player', 'co_owner')), '42501 dm_role');
  perform pg_temp.expect('DM demotes a DM', pg_temp.try_as('dm', pg_temp.set_role('dm2', 'player')), '42501 dm_role');
  perform pg_temp.expect('DM demotes themselves', pg_temp.try_as('dm', pg_temp.set_role('dm', 'player')), '42501 dm_role');
  perform pg_temp.expect('DM demotes the owner', pg_temp.try_as('dm', pg_temp.set_role('owner', 'player')), '42501 owner_role');
  perform pg_temp.expect('player changes roles', pg_temp.try_as('player', pg_temp.set_role('player', 'dm')), 'nothing');
  perform pg_temp.expect('owner demotes themselves', pg_temp.try_as('owner', pg_temp.set_role('owner', 'guest')), '42501 owner_role');
  perform pg_temp.expect('owner appoints a DM', pg_temp.try_as('owner', pg_temp.set_role('player', 'dm')), 'ok');
  perform pg_temp.expect('owner demotes a DM', pg_temp.try_as('owner', pg_temp.set_role('player', 'player')), 'ok');

  -- Removing
  perform pg_temp.expect('DM removes a DM', pg_temp.try_as('dm', pg_temp.kick('dm2')), '42501 dm_role');
  perform pg_temp.expect('DM removes the owner', pg_temp.try_as('dm', pg_temp.kick('owner')), '42501 owner_role');
  perform pg_temp.expect('player removes a guest', pg_temp.try_as('player', pg_temp.kick('guest')), 'nothing');
  perform pg_temp.expect('DM removes a player', pg_temp.try_as('dm', pg_temp.kick('player2')), 'ok');
  perform pg_temp.expect('guest leaves', pg_temp.try_as('guest', format('select public.leave_campaign(%L)', v_camp)), 'ok');
  perform pg_temp.expect('guest is gone', pg_temp.role_of('guest'), null);
  perform pg_temp.expect('owner leaves without a silver crown', pg_temp.try_as('owner', format('select public.leave_campaign(%L)', v_camp)), '23514 owner_must_pass');

  -- Silver crown: only for another DM, lost with the role
  perform pg_temp.expect('silver crown for a player', pg_temp.try_as('owner', format('select public.set_campaign_deputy(%L, %L)', v_camp, pg_temp.uid('player'))), '23514 invalid_target');
  perform pg_temp.expect('silver crown for the owner', pg_temp.try_as('owner', format('select public.set_campaign_deputy(%L, %L)', v_camp, pg_temp.uid('owner'))), '23514 invalid_target');
  perform pg_temp.expect('silver crown for a DM', pg_temp.try_as('owner', format('select public.set_campaign_deputy(%L, %L)', v_camp, pg_temp.uid('dm'))), 'ok');
  perform pg_temp.expect('silver crown', pg_temp.deputy(), 'dm');
  perform pg_temp.expect('holder appoints a DM', pg_temp.try_as('dm', pg_temp.set_role('player', 'dm')), '42501 dm_role');
  perform pg_temp.expect('holder becomes a player', pg_temp.try_as('owner', pg_temp.set_role('dm', 'player')), 'ok');
  perform pg_temp.expect('silver crown lost with the role', pg_temp.deputy(), null);
  perform pg_temp.expect('holder is a DM again', pg_temp.try_as('owner', pg_temp.set_role('dm', 'dm')), 'ok');

  -- Without a silver crown: 30 days, then 7 days to refuse
  perform pg_temp.expect('asking while the owner is here', pg_temp.ask('dm'), '23514 not_absent');
  perform pg_temp.seen('owner', interval '30 days' - interval '1 minute');
  perform pg_temp.expect('one minute before 30 days', pg_temp.ask('dm'), '23514 not_absent');
  perform pg_temp.seen('owner', interval '30 days');
  perform pg_temp.expect('player asks', pg_temp.ask('player'), '42501 forbidden');
  insert into public.campaign_member_visits (campaign_id, user_id, seen_at) values (v_camp, pg_temp.uid('owner'), now() - interval '2 days');
  perform pg_temp.expect('a visit counts', pg_temp.ask('dm'), '23514 not_absent');
  delete from public.campaign_member_visits where user_id = pg_temp.uid('owner');
  insert into auth.sessions (id, user_id, created_at, refreshed_at) values (gen_random_uuid(), pg_temp.uid('owner'), now() - interval '60 days', (now() - interval '3 days') at time zone 'utc');
  perform pg_temp.expect('an open session counts', pg_temp.ask('dm'), '23514 not_absent');
  delete from auth.sessions where user_id = pg_temp.uid('owner');
  perform pg_temp.expect('after 30 days', pg_temp.ask('dm'), 'ok');
  perform pg_temp.expect('a second DM asks', pg_temp.ask('dm2'), '23505 running');
  perform pg_temp.expect('someone else withdraws', pg_temp.try_as('dm2', format('select public.end_crown_request(%L)', v_camp)), '42501 forbidden');
  perform pg_temp.pass_time(interval '7 days' - interval '1 minute');
  perform private.settle_crown_requests();
  perform pg_temp.expect('one minute before the deadline', pg_temp.owner(), 'owner');
  perform pg_temp.expect('owner refuses', pg_temp.try_as('owner', format('select public.end_crown_request(%L)', v_camp)), 'ok');
  perform pg_temp.pass_time(interval '1 day');
  perform private.settle_crown_requests();
  perform pg_temp.expect('refused stays refused', pg_temp.owner(), 'owner');

  perform pg_temp.expect('asking again', pg_temp.ask('dm'), 'ok');
  perform pg_temp.expect('requester withdraws', pg_temp.try_as('dm', format('select public.end_crown_request(%L)', v_camp)), 'ok');
  perform pg_temp.expect('no second mail within a day', pg_temp.ask('dm2'), 'PT429');
  perform pg_temp.pass_time(interval '2 days');

  -- A request without its mail never counts
  perform pg_temp.expect('request without mail', pg_temp.try_as('dm', format('select * from public.request_campaign_crown(%L)', v_camp)), 'ok');
  update public.campaign_crown_requests set asked_at = now() - interval '9 days', due_at = now() - interval '1 day' where ended_at is null;
  perform private.settle_crown_requests();
  perform pg_temp.expect('no crown without a mail', pg_temp.owner(), 'owner');
  select id into v_id from public.campaign_crown_requests where ended_at is null;
  perform public.start_crown_request(v_id, false);

  perform pg_temp.expect('asking a third time', pg_temp.ask('dm'), 'ok');
  perform pg_temp.pass_time(interval '8 days');
  perform private.settle_crown_requests();
  perform pg_temp.expect('crown after 7 days', pg_temp.owner(), 'dm');
  perform pg_temp.expect('former owner stays DM', pg_temp.role_of('owner'), 'dm');
  perform pg_temp.expect('former owner has no silver crown', pg_temp.deputy(), null);

  -- Passing it back, former owner keeps the silver crown
  perform pg_temp.expect('silver crown for a leaving DM', pg_temp.try_as('dm', format('select public.transfer_campaign_ownership(%L, %L, ''player'', true)', v_camp, pg_temp.uid('owner'))), '23514 invalid_role');
  perform pg_temp.expect('crown for a player', pg_temp.try_as('dm', format('select public.transfer_campaign_ownership(%L, %L, ''dm'')', v_camp, pg_temp.uid('player'))), '23514 invalid_target');
  perform pg_temp.expect('passing on', pg_temp.try_as('dm', format('select public.transfer_campaign_ownership(%L, %L, ''dm'', true)', v_camp, pg_temp.uid('owner'))), 'ok');
  perform pg_temp.expect('new owner', pg_temp.owner(), 'owner');
  perform pg_temp.expect('silver crown for the former owner', pg_temp.deputy(), 'dm');

  -- With a silver crown: its holder after 14 days, 3 days to refuse
  perform pg_temp.pass_time(interval '20 days');
  perform pg_temp.seen('owner', interval '14 days' - interval '1 minute');
  perform pg_temp.expect('one minute before 14 days', pg_temp.ask('dm'), '23514 not_absent');
  perform pg_temp.seen('owner', interval '29 days');
  perform pg_temp.expect('another DM beside the holder', pg_temp.ask('dm2'), '23514 not_absent');
  perform pg_temp.seen('owner', interval '31 days');
  perform pg_temp.expect('another DM while the holder is here', pg_temp.ask('dm2'), '23514 not_absent');
  perform pg_temp.seen('dm', interval '31 days');
  perform pg_temp.expect('another DM when the holder is gone as well', private.crown_request_kind(v_camp, pg_temp.uid('dm2')), 'dm');
  perform pg_temp.seen('dm', interval '0');
  perform pg_temp.seen('owner', interval '14 days');
  perform pg_temp.expect('holder after 14 days', pg_temp.ask('dm'), 'ok');
  perform pg_temp.pass_time(interval '3 days' - interval '1 minute');
  perform private.settle_crown_requests();
  perform pg_temp.expect('one minute before 3 days', pg_temp.owner(), 'owner');
  -- Losing the role ends the request
  perform pg_temp.expect('owner demotes the holder', pg_temp.try_as('owner', pg_temp.set_role('dm', 'player')), 'ok');
  perform pg_temp.pass_time(interval '1 day');
  perform private.settle_crown_requests();
  perform pg_temp.expect('no crown for a player', pg_temp.owner(), 'owner');
  perform pg_temp.expect('DM again', pg_temp.try_as('owner', pg_temp.set_role('dm', 'dm')), 'ok');
  perform pg_temp.expect('silver again', pg_temp.try_as('owner', format('select public.set_campaign_deputy(%L, %L)', v_camp, pg_temp.uid('dm'))), 'ok');
  perform pg_temp.expect('holder asks again', pg_temp.ask('dm'), 'ok');
  perform pg_temp.pass_time(interval '4 days');
  perform pg_temp.expect('looking at the campaign settles it', pg_temp.try_as('dm2', format('select public.campaign_crowns(%L)', v_camp)), 'ok');
  perform pg_temp.expect('silver turns gold', pg_temp.owner(), 'dm');
  perform pg_temp.expect('no silver crown left', pg_temp.deputy(), null);

  -- Beyond the limit of owned campaigns nobody takes over
  perform pg_temp.pass_time(interval '20 days');
  perform pg_temp.seen('dm', interval '40 days');
  insert into public.campaigns (owner_id, title) select pg_temp.uid('dm2'), 'Filler' from generate_series(1, (private.current_plan_limits()).max_owned_campaigns);
  perform pg_temp.expect('asking at the limit', pg_temp.ask('dm2'), 'PT413 owned_campaigns');
  delete from public.campaigns where title = 'Filler' and id = (select id from public.campaigns where title = 'Filler' and owner_id = pg_temp.uid('dm2') limit 1);
  perform pg_temp.expect('asking below the limit', pg_temp.ask('dm2'), 'ok');
  insert into public.campaigns (owner_id, title) values (pg_temp.uid('dm2'), 'Filler');
  perform pg_temp.pass_time(interval '8 days');
  perform private.settle_crown_requests();
  perform pg_temp.expect('the limit holds at the deadline', pg_temp.owner(), 'dm');

  -- Leaving and deleting the account with a silver crown
  perform pg_temp.expect('silver for the owner of old', pg_temp.try_as('dm', format('select public.set_campaign_deputy(%L, %L)', v_camp, pg_temp.uid('owner'))), 'ok');
  perform pg_temp.expect('owner leaves', pg_temp.try_as('dm', format('select public.leave_campaign(%L)', v_camp)), 'ok');
  perform pg_temp.expect('the holder inherits', pg_temp.owner(), 'owner');
  perform pg_temp.expect('the leaver is gone', pg_temp.role_of('dm'), null);
  perform pg_temp.expect('silver beyond the limit', pg_temp.try_as('owner', format('select public.set_campaign_deputy(%L, %L)', v_camp, pg_temp.uid('dm2'))), 'ok');
  delete from auth.users where id = pg_temp.uid('owner');
  perform pg_temp.expect('a deleted account passes its crown on', pg_temp.owner(), 'dm2');
  delete from auth.users where id = pg_temp.uid('dm2');
  if exists (select 1 from public.campaigns where id = v_camp) then
    raise exception 'without a silver crown the campaign goes with its owner';
  end if;
  raise notice 'Roles and crowns hold.';
end
$test$;

rollback;
