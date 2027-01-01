-- Roles and crowns in the database (plan 20261221_plan_next_stage/03_roles.md,
-- phase 2): who may do what, the silver crown and every deadline of a
-- take-over; and an own character of a DM that becomes an NPC
-- (04_audit_speed_and_structure.md, FB-18); and text items of players
-- (06_text_items.md); documents with their seals; and passing them on, also
-- with a trade; and the ids of fights; and requests decided within their campaign; and the number of a
-- party's chest; and the keys of a full campaign; and the last copy of a
-- campaign key; and the vaults of an account; and fog and figures on maps; and copies of fight events; and what
-- became of a play request; and edits of DM roles on characters of players; and what they allow on a sheet; and answers to proposals; and the loot of fights; and rows
-- that follow what a member can open; and the second factor; and rests of the group; and new addresses nobody confirmed; and what an account that goes takes along; and the deletion of an account. Works on accounts and campaigns of its own and rolls
-- everything back. CI runs it after scripts/db-invariants.sql; locally:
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

-- Deletes an account as the jobs do, without the waiting (20270105120000)
create function pg_temp.close_account(p_id uuid, p_ago interval default interval '2 hours') returns void language plpgsql as $$
begin
  perform public.begin_closing_account(p_id, now() - p_ago);
  update public.profiles set closing_since = now() - p_ago, closing_begun_at = now() - p_ago where id = p_id;
  update public.campaigns set ownerless_since = now() - p_ago where owner_id = p_id;
  perform private.close_account(p_id);
end;
$$;
create function pg_temp.close_account(p_name text, p_ago interval default interval '2 hours') returns void language sql as $$
  select pg_temp.close_account(pg_temp.uid(p_name), p_ago)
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
  v_ids uuid[] := '{}';
  v_send text;
  v_ask text;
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

  -- What became of a change (20261227200000): only its sender asks, an id counts once, and only the owner can have stored it
  delete from public.character_play_requests where character_id = v_id;
  delete from public.character_play_outcomes;
  foreach v_name in array array['applied', 'dropped', 'withdrawn', 'handed on'] loop
    v_ids := v_ids || gen_random_uuid();
    v_send := format('insert into public.character_play_requests (id, campaign_id, character_id, sender_id, kind, key_version, iv, ciphertext) values (%L, %L, %L, %L, ''change'', 1, decode(repeat(''00'', 12), ''hex''), decode(repeat(''00'', 1040), ''hex''))',
      v_ids[array_length(v_ids, 1)], v_camp, v_id, pg_temp.uid('dm2'));
    v_ask := format('select 1 from public.play_request_outcomes(%L, array[%L]::uuid[]) where outcome = ', v_id, v_ids[array_length(v_ids, 1)]);
    -- The stored character is a draft here, so the policy of the insert is not what is tested
    execute v_send;
    perform pg_temp.expect(v_name || ': waits', pg_temp.try_as('dm2', v_ask || '''waiting'''), 'ok');
    perform pg_temp.expect(v_name || ': nobody else asks', pg_temp.try_as('dm', replace(v_ask, ' where outcome = ', '')), 'nothing');
    if v_name = 'handed on' then
      delete from public.character_play_requests where character_id = v_id;
    else
      perform pg_temp.expect(v_name || ': a stranger finishes nothing', pg_temp.try_as('player', format('select public.finish_play_requests(%L, array[%L]::uuid[], true)', v_id, v_ids[array_length(v_ids, 1)])), 'ok');
      perform pg_temp.expect(v_name || ': still waits', pg_temp.try_as('dm2', v_ask || '''waiting'''), 'ok');
      perform pg_temp.expect(v_name || ': finished', pg_temp.try_as(case v_name when 'withdrawn' then 'dm2' else 'player2' end,
        format('select public.finish_play_requests(%L, array[%L]::uuid[], %L)', v_id, v_ids[array_length(v_ids, 1)], v_name <> 'dropped')), 'ok');
    end if;
    perform pg_temp.expect(v_name || ': said to the sender', pg_temp.try_as('dm2', v_ask || case v_name when 'applied' then '''applied''' else '''dropped''' end), 'ok');
    perform pg_temp.expect(v_name || ': not to the owner', pg_temp.try_as('player2', replace(v_ask, ' where outcome = ', '')), 'nothing');
    perform pg_temp.expect(v_name || ': not read directly', pg_temp.try_as('dm2', 'select 1 from public.character_play_outcomes'), '42501');
    begin
      execute v_send;
      raise exception '%: arrived twice', v_name;
    exception when unique_violation then null;
    end;
    -- The id of another sender is not taken
    execute replace(v_send, pg_temp.uid('dm2')::text, pg_temp.uid('dm')::text);
    delete from public.character_play_requests where character_id = v_id;
  end loop;
  delete from public.campaign_members where campaign_id = v_camp and user_id = pg_temp.uid('dm2');
  perform pg_temp.expect('a sender who left asks nothing', pg_temp.try_as('dm2', replace(v_ask, ' where outcome = ', '')), 'nothing');
  insert into public.campaign_members (campaign_id, user_id, role) values (v_camp, pg_temp.uid('dm2'), 'dm');
  update public.character_play_outcomes set finished_at = now() - interval '47 hours' where request_id = v_ids[1];
  update public.character_play_outcomes set finished_at = now() - interval '49 hours' where request_id = v_ids[2];
  perform private.purge_play_outcomes();
  perform pg_temp.expect('two days are remembered', (select count(distinct sender_id) filter (where request_id = v_ids[1]) || ' ' || count(distinct sender_id) filter (where request_id = v_ids[2]) from public.character_play_outcomes), '2 0');
  -- Gone with the character, also while a request waits
  execute replace(v_send, v_ids[array_length(v_ids, 1)]::text, gen_random_uuid()::text);
  delete from public.characters where id = v_id;
  perform pg_temp.expect('nothing stays of a deleted character', (select count(*)::text from public.character_play_outcomes), '0');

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
  perform pg_temp.close_account('owner');
  perform pg_temp.expect('a deleted account passes its crown on', pg_temp.owner(), 'dm2');
  delete from public.campaign_members where campaign_id = v_camp and user_id <> pg_temp.uid('dm2');
  perform pg_temp.close_account('dm2');
  if exists (select 1 from public.campaigns where id = v_camp) then
    raise exception 'a campaign nobody else plays in goes with its owner';
  end if;
  raise notice 'Roles and crowns hold.';
end
$test$;

-- A DM's own character becomes an NPC (FB-18, 20261223180000)
do $test$
declare
  v_camp uuid;
  v_char uuid;
  v_theirs uuid;
  v_party uuid := gen_random_uuid();
  v_fight uuid;
  v_name text;
  v_sections jsonb;
  v_grants jsonb;
  v_convert text;
  v_old uuid;
  v_absent text;
  v_before text;
begin
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
  values (pg_temp.uid('dm'), 'Conversion test', 1, decode(repeat('00', 32), 'hex'), 1, decode(repeat('00', 32), 'hex'), repeat('A', 43) || '=', repeat('A', 1579) || '=')
  returning id into v_camp;
  insert into public.campaign_members (campaign_id, user_id, role) values (v_camp, pg_temp.uid('dm'), 'dm'), (v_camp, pg_temp.uid('player'), 'player') on conflict do nothing;
  insert into public.characters (owner_id, campaign_id, status) values (pg_temp.uid('dm'), v_camp, 'complete') returning id into v_char;
  insert into public.characters (owner_id, campaign_id, status) values (pg_temp.uid('player'), v_camp, 'complete') returning id into v_theirs;
  foreach v_name in array array['card', 'sheet'] loop
    insert into public.character_sections (character_id, owner_id, section, key_version, revision, iv, ciphertext, owner_signature)
    values (v_char, pg_temp.uid('dm'), v_name, 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01');
    insert into public.character_key_grants (character_id, owner_id, section, key_version, recipient_kind, recipient_id, wrapped_key)
    values (v_char, pg_temp.uid('dm'), v_name, 1, 'owner', pg_temp.uid('dm'), decode(repeat('00', 1181), 'hex'));
  end loop;
  select jsonb_agg(jsonb_build_object('section', n.name, 'revision', case when n.name in ('card', 'sheet') then 2 else 1 end,
           'iv', encode(decode(repeat('11', 12), 'hex'), 'base64'), 'ciphertext', encode(decode(repeat('11', 1024), 'hex'), 'base64'), 'signature', 'Ag==')),
         jsonb_agg(jsonb_build_object('section', n.name, 'campaignKeyVersion', 1, 'wrappedKey', encode(decode(repeat('11', 1181), 'hex'), 'base64')))
    into v_sections, v_grants
    from unnest(array['card', 'sheet', 'story', 'state']) as n(name);
  v_convert := format('select public.convert_character_to_npc(%L, 2, %L, %L)', v_char, v_sections, v_grants);

  perform pg_temp.expect('a player converts the DM''s character', pg_temp.try_as('player', v_convert), '42501');
  perform pg_temp.expect('a player looks at the blockers', pg_temp.try_as('player', format('select * from public.npc_conversion_blockers(%L)', v_char)), '42501');
  perform pg_temp.expect('a player converts an own character', pg_temp.try_as('player', replace(v_convert, v_char::text, v_theirs::text)), '42501');
  perform pg_temp.expect('a DM converts a player''s character', pg_temp.try_as('dm', replace(v_convert, v_char::text, v_theirs::text)), '42501');
  perform pg_temp.expect('an old key version', pg_temp.try_as('dm', format('select public.convert_character_to_npc(%L, 1, %L, %L)', v_char, v_sections, v_grants)), '40001 key_version_conflict');
  perform pg_temp.expect('a section is missing', pg_temp.try_as('dm', format('select public.convert_character_to_npc(%L, 2, %L, %L)', v_char, v_sections - 3, v_grants - 3)), '23514 sections_incomplete');

  -- An open fight, then its result, stand in the way
  insert into public.campaign_encounters (campaign_id, status, started_by, tracks_bookings, last_seq) values (v_camp, 'running', pg_temp.uid('dm'), true, 5) returning id into v_fight;
  perform pg_temp.expect('a fight without the character', pg_temp.try_as('dm', format('select * from public.npc_conversion_blockers(%L)', v_char)), 'nothing');
  insert into public.campaign_encounter_bookings (encounter_id, character_id, campaign_id) values (v_fight, v_char, v_camp);
  perform pg_temp.expect('in a running fight', pg_temp.try_as('dm', v_convert), '40001 conversion_blocked');
  update public.campaign_encounters set status = 'paused', paused_at = now() where id = v_fight;
  perform pg_temp.expect('in a paused fight', (select reason from private.npc_conversion_blockers(v_char)), 'fight_paused');
  update public.campaign_encounters set status = 'ended', paused_at = null, ended_at = now() where id = v_fight;
  perform pg_temp.expect('a result nobody took over', (select reason from private.npc_conversion_blockers(v_char)), 'fight_result');
  update public.campaign_encounter_bookings set booked_seq = 5 where encounter_id = v_fight;
  perform pg_temp.expect('the result is taken over', pg_temp.try_as('dm', format('select * from public.npc_conversion_blockers(%L)', v_char)), 'nothing');

  -- An open fight: the browser says who takes no part, the database checks what it can
  insert into public.campaign_encounters (campaign_id, status, started_by, tracks_bookings, last_seq, paused_at) values (v_camp, 'paused', pg_temp.uid('dm'), false, 7, now()) returning id into v_old;
  v_absent := replace(v_convert, ')', format(', %L::jsonb)', jsonb_build_array(jsonb_build_object('id', v_old, 'seq', 7))));
  perform pg_temp.expect('an old fight holds back everyone', pg_temp.try_as('dm', v_convert), '40001 conversion_blocked');
  perform pg_temp.expect('the list counts only for who may convert', pg_temp.try_as('player', v_absent), '42501');
  perform pg_temp.expect('the fight went on since', pg_temp.try_as('dm', replace(v_absent, '"seq": 7', '"seq": 6')), '40001 conversion_blocked');
  perform pg_temp.expect('another fight', pg_temp.try_as('dm', replace(v_absent, v_old::text, v_fight::text)), '40001 conversion_blocked');
  perform pg_temp.expect('no list', pg_temp.try_as('dm', replace(v_convert, ')', ', ''{}''::jsonb)')), '22023');
  insert into public.campaign_encounter_bookings (encounter_id, character_id, campaign_id) values (v_old, v_char, v_camp);
  perform pg_temp.expect('registered there just now', pg_temp.try_as('dm', v_absent), '40001 conversion_blocked');
  -- It joined a while ago and was taken out again: the row stays, the browser says it is out
  update public.campaign_encounter_bookings set created_at = now() - interval '1 hour' where encounter_id = v_old;
  update public.campaign_encounters set tracks_bookings = true where id = v_old;
  perform pg_temp.expect('a booked character without the list', pg_temp.try_as('dm', v_convert), '40001 conversion_blocked');
  select e::text into v_before from public.campaign_encounters e where e.id = v_old;

  -- The conversion keeps the party and an appointed leadership, and ends the rest
  insert into public.campaign_content (id, campaign_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
  select v_party, v_camp, pg_temp.uid('dm'), 'party', 'party', 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01';
  insert into public.campaign_party_members (campaign_id, party_id, character_id, status) values (v_camp, v_party, v_char, 'active');
  insert into public.campaign_party_settings (party_id, campaign_id, leader_character_id, leader_source, leader_since, deputy_character_id) values (v_party, v_camp, v_char, 'dm', now(), v_char)
    on conflict (party_id) do update set leader_character_id = v_char, leader_source = 'dm', deputy_character_id = v_char;
  -- Sections take one save per second: these were stored a while ago
  set local session_replication_role = replica;
  update public.character_sections set updated_at = now() - interval '1 minute' where character_id = v_char;
  set local session_replication_role = origin;
  perform pg_temp.expect('the conversion', pg_temp.try_as('dm', v_absent), 'ok');
  perform pg_temp.expect('the old fight stays as it was', (select e::text from public.campaign_encounters e where e.id = v_old), v_before);
  perform pg_temp.expect('its story waits for a DM', (select n.story_checked::text from public.campaign_npcs n where n.character_id = v_char), 'false');
  perform pg_temp.expect('an NPC with class levels, hidden', (select c.kind || ' ' || n.combat || ' ' || n.revealed from public.characters c join public.campaign_npcs n on n.character_id = c.id where c.id = v_char), 'npc build false');
  perform pg_temp.expect('keys only for the DM key', (select string_agg(distinct g.recipient_kind || g.key_version, ',') || count(*) from public.character_key_grants g where g.character_id = v_char), 'campaign_gm24');
  perform pg_temp.expect('sealed by the DM', (select count(*)::text from public.character_sections s where s.character_id = v_char and s.signed_by = pg_temp.uid('dm') and s.key_version = 2), '4');
  perform pg_temp.expect('still in the party and its leader, no deputy', (select count(*) || ' ' || (s.leader_character_id = v_char) || ' ' || (s.deputy_character_id is null) from public.campaign_party_members m join public.campaign_party_settings s using (party_id) where m.character_id = v_char group by s.leader_character_id, s.deputy_character_id), '1 true true');
  perform pg_temp.expect('in the log', (select count(*)::text from public.campaign_logs l where l.campaign_id = v_camp and l.event = 'npc.converted'), '1');
  perform pg_temp.expect('no way back and no second time', pg_temp.try_as('dm', v_convert), '42501');
  raise notice 'The way from character to NPC holds.';
end
$test$;

-- Text items of players (plan 20261221_plan_next_stage/06_text_items.md, phases 1 and 2)
do $test$
declare
  v_owner uuid := pg_temp.uid('dm');
  v_player uuid := pg_temp.uid('player');
  v_camp uuid;
  v_char uuid;
  v_write text;
  v_undo text;
  v_role text;
  v_media bigint;
  v_gone uuid;
  v_map uuid := gen_random_uuid();
  v_seen text;
  v_way text;
  v_dist uuid;
  v_answer text;
begin
  insert into public.campaigns (owner_id, title) values (v_owner, 'Text items test') returning id into v_camp;
  insert into public.campaign_members (campaign_id, user_id, role) values (v_camp, v_owner, 'dm'), (v_camp, v_player, 'player'), (v_camp, pg_temp.uid('player2'), 'player'), (v_camp, pg_temp.uid('guest'), 'guest')
    on conflict do nothing;
  insert into public.characters (owner_id, campaign_id, status) values (v_player, v_camp, 'complete') returning id into v_char;
  v_write := format('select public.record_own_inventory_text(%L, %L)', v_camp, jsonb_build_object('characterId', v_char, 'dmKeyVersion', 1,
    'dmWrappedKey', encode(decode(repeat('00', 1181), 'hex'), 'base64'), 'ownerWrappedKey', encode(decode(repeat('00', 1181), 'hex'), 'base64'),
    'iv', encode(decode(repeat('00', 12), 'hex'), 'base64'), 'ciphertext', encode(decode(repeat('00', 1040), 'hex'), 'base64'), 'signature', encode(decode(repeat('00', 3500), 'hex'), 'base64')));

  perform pg_temp.expect('a player writes down a text item', pg_temp.try_as('player', v_write), 'ok');
  perform pg_temp.expect('it counts at once and is in the log', (select e.status || ' ' || e.author_role || ' ' || (select count(*) from public.campaign_logs l where l.campaign_id = v_camp and l.event = 'inventory.text_changed') from public.campaign_inventory_entries e where e.campaign_id = v_camp), 'applied owner 1');
  perform pg_temp.expect('another player for this character', pg_temp.try_as('player2', v_write), '42501');
  perform pg_temp.expect('a DM in the player''s name', pg_temp.try_as('dm', v_write), '42501');
  perform pg_temp.expect('a stranger', pg_temp.try_as('stranger', v_write), '42501');
  perform pg_temp.expect('a player picks up ammunition', pg_temp.try_as('player', replace(v_write, 'record_own_inventory_text', 'record_own_inventory_recovery')), 'ok');
  perform pg_temp.expect('another player for this character', pg_temp.try_as('player2', replace(v_write, 'record_own_inventory_text', 'record_own_inventory_recovery')), '42501');
  perform public.reserve_media(v_player, 'campaign-assets-secure', v_player || '/a.bin', 1048576, v_camp);
  begin
    perform public.reserve_media(v_player, 'campaign-assets-secure', v_player || '/b.bin', 1048577, v_camp);
    raise exception 'A player adds a big picture';
  exception when sqlstate 'PT413' then null;
  end;
  begin
    perform public.reserve_media(v_player, 'campaign-thumbnails', v_player || '/c.webp', 10, v_camp);
    raise exception 'A player adds a cover';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.reserve_media(pg_temp.uid('guest'), 'campaign-assets-secure', pg_temp.uid('guest') || '/d.bin', 10, v_camp);
    raise exception 'A guest adds a picture';
  exception when insufficient_privilege then null;
  end;

  update public.campaigns set character_rules = '{"freeTextItems": "dm"}' where id = v_camp;
  perform pg_temp.expect('switched off for players', pg_temp.try_as('player', v_write), '42501');
  begin
    perform public.reserve_media(v_player, 'campaign-assets-secure', v_player || '/e.bin', 10, v_camp);
    raise exception 'A player adds a picture though text items are switched off';
  exception when insufficient_privilege then null;
  end;
  perform public.reserve_media(v_owner, 'campaign-assets-secure', v_owner || '/f.bin', 2000000, v_camp);
  -- A tenth of the campaign's picture storage per player; the lock makes parallel uploads of one member wait for each other
  update public.campaigns set character_rules = jsonb_set(character_rules, '{freeTextItems}', '"everyone"') where id = v_camp;
  for i in 1..9 loop
    perform public.reserve_media(v_player, 'campaign-assets-secure', v_player || '/full-' || i || '.bin', 1048576, v_camp);
  end loop;
  begin
    perform public.reserve_media(v_player, 'campaign-assets-secure', v_player || '/over.bin', 1, v_camp);
    raise exception 'A player fills the picture storage of the campaign';
  exception when sqlstate 'PT413' then null;
  end;
  if not exists (select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted) then
    raise exception 'Parallel uploads of a member are not counted together';
  end if;
  perform public.reserve_media(v_owner, 'campaign-assets-secure', v_owner || '/h.bin', 2000000, v_camp);
  perform public.release_media('campaign-assets-secure', v_player || '/full-1.bin');
  perform public.reserve_media(v_player, 'campaign-assets-secure', v_player || '/again.bin', 1048576, v_camp);
  -- Maps (migration 20261224230000): DM roles only, counted apart from the pictures
  v_media := (select u.media_bytes from public.storage_usage u where u.subject_type = 'campaign' and u.subject_id = v_camp);
  perform public.reserve_media(v_owner, 'campaign-maps', v_owner || '/map-1.bin', 5000000, v_camp, v_map);
  perform pg_temp.expect('map files count apart', (select (u.media_bytes - v_media) || ' ' || (select m.bytes from public.campaign_map_usage m where m.campaign_id = v_camp) from public.storage_usage u where u.subject_type = 'campaign' and u.subject_id = v_camp), '0 5000000');
  begin
    perform public.reserve_media(v_owner, 'campaign-maps', v_owner || '/map-2.bin', (private.current_plan_limits()).campaign_map_bytes - 4999999, v_camp, v_map);
    raise exception 'Maps grow past their quota';
  exception when sqlstate 'PT413' then null;
  end;
  begin
    perform public.reserve_media(v_player, 'campaign-maps', v_player || '/map-3.bin', 10, v_camp, v_map);
    raise exception 'A player adds a map file';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.reserve_media(v_owner, 'campaign-maps', v_owner || '/map-4.bin', 10, null, v_map);
    raise exception 'A map file belongs to a user';
  exception when check_violation then null;
  end;
  -- Nobody but DM roles learns that there are map files, not even who uploaded one as a DM before
  foreach v_role in array array['dm', 'player', 'guest', 'stranger'] loop
    perform pg_temp.expect('map files as ' || v_role, pg_temp.try_as(v_role, format(
      'do $q$ begin if (select count(*) from public.media_objects where bucket_id = ''campaign-maps'' and subject_id = %L) + (select count(*) from public.campaign_map_usage where campaign_id = %L) <> %s then raise exception ''wrong count''; end if; end $q$',
      v_camp, v_camp, case v_role when 'dm' then 2 else 0 end)), 'nothing');
    perform pg_temp.expect('reading a map file as ' || v_role, public.can_read_media(pg_temp.uid(v_role), 'campaign-maps', v_owner || '/map-1.bin')::text, (v_role = 'dm')::text);
    perform pg_temp.expect('deleting a map file as ' || v_role, public.can_delete_media(pg_temp.uid(v_role), 'campaign-maps', v_owner || '/map-1.bin')::text, (v_role = 'dm')::text);
  end loop;
  update public.media_objects set uploaded_by = v_player where object_path = v_owner || '/map-1.bin';
  perform pg_temp.expect('a former DM reads or deletes their map file', public.can_read_media(v_player, 'campaign-maps', v_owner || '/map-1.bin')::text || public.can_delete_media(v_player, 'campaign-maps', v_owner || '/map-1.bin')::text, 'falsefalse');
  -- Raises when the five million bytes of the map count among the player's pictures
  perform public.release_media('campaign-assets-secure', v_player || '/again.bin');
  perform public.reserve_media(v_player, 'campaign-assets-secure', v_player || '/beside-maps.bin', 1048576, v_camp);

  -- Files of a map (migration 20261224234000): read by whoever may read the map, listed by DM roles only
  begin
    perform public.reserve_media(v_owner, 'campaign-maps', v_owner || '/map-5.bin', 10, v_camp);
    raise exception 'A map file without its map';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.reserve_media(v_owner, 'campaign-assets-secure', v_owner || '/map-6.bin', 10, v_camp, v_map);
    raise exception 'Another picture names a map';
  exception when invalid_parameter_value then null;
  end;
  insert into public.campaign_content (id, campaign_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
  values (v_map, v_camp, v_owner, 'map', 'gm', 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), decode('00', 'hex'));
  foreach v_seen in array array['gm', 'party', 'selected', 'selected for the player', 'selected before', 'gm again'] loop
    update public.campaign_content set visibility = split_part(v_seen, ' ', 1), key_version = key_version + 1, revision = revision + 1 where id = v_map;
    if v_seen = 'selected for the player' then
      insert into public.campaign_content_key_grants (content_id, campaign_id, key_version, recipient_kind, recipient_id, wrapped_key)
      select v_map, v_camp, c.key_version, 'user', v_player, decode(repeat('00', 1181), 'hex') from public.campaign_content c where c.id = v_map;
    end if;
    perform pg_temp.expect('who reads the file of a map: ' || v_seen,
      (select string_agg(r.name || ' ' || public.can_read_media(pg_temp.uid(r.name), 'campaign-maps', v_owner || '/map-1.bin')::text, ', ' order by r.name) from unnest(array['dm', 'guest', 'player', 'stranger']) as r(name)),
      case v_seen when 'party' then 'dm true, guest true, player true, stranger false' when 'selected for the player' then 'dm true, guest false, player true, stranger false' else 'dm true, guest false, player false, stranger false' end);
    perform pg_temp.expect('a player lists map files: ' || v_seen, pg_temp.try_as('player', 'select 1 from public.media_objects where bucket_id = ''campaign-maps'''), 'nothing');
  end loop;
  begin
    insert into public.campaign_content (campaign_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
    values (v_camp, v_owner, 'map_secret', 'party', 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), decode('00', 'hex'));
    raise exception 'The hidden part of a map is shared';
  exception when check_violation then null;
  end;
  delete from public.campaign_content where id = v_map;
  perform pg_temp.expect('files of a deleted map wait', (select r.object_path from public.media_to_remove(1000) r where r.object_path = v_owner || '/map-1.bin'), v_owner || '/map-1.bin');
  perform pg_temp.expect('a deleted map gives its room back', (select m.bytes::text from public.campaign_map_usage m where m.campaign_id = v_camp), '0');

  -- Files of a deleted campaign wait until they are gone from the storage; a file of a campaign never does
  insert into public.campaigns (owner_id, title) values (pg_temp.uid('stranger'), 'Deleted soon') returning id into v_gone;
  insert into public.media_objects (bucket_id, object_path, subject_type, subject_id, byte_size) values
    ('campaign-maps', 'gone/1.bin', 'campaign', v_gone, 5), ('campaign-assets-secure', 'gone/2.bin', 'campaign', v_gone, 5), ('campaign-maps', 'kept/1.bin', 'campaign', v_camp, 5);
  insert into public.campaign_content (id, campaign_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
  values (v_map, v_camp, v_owner, 'map', 'gm', 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), decode('00', 'hex'));
  delete from public.campaigns where id = v_gone;
  insert into public.media_removals (bucket_id, object_path) values ('campaign-maps', 'kept/1.bin');
  perform pg_temp.expect('files of a deleted campaign wait', (select string_agg(r.object_path, ' ' order by r.object_path) from public.media_to_remove(1000) r where r.object_path like '%/_.bin' and r.object_path ~ '^(gone|kept)'), 'gone/1.bin gone/2.bin');
  perform public.finish_media_removal('campaign-maps', array['gone/1.bin', 'kept/1.bin']);
  perform pg_temp.expect('what is gone waits no longer', (select string_agg(r.object_path, ' ') from public.media_to_remove(1000) r where r.object_path like 'gone/%'), 'gone/2.bin');
  perform pg_temp.expect('a player reads what waits', pg_temp.try_as('player', 'select * from public.media_removals'), '42501');
  perform pg_temp.expect('a player asks what waits', pg_temp.try_as('player', 'select * from public.media_to_remove(1)'), '42501');

  -- Migration 20261224233000: a file that arrives after its campaign was deleted, and entries of earlier cases
  perform public.confirm_media('campaign-assets-secure', 'late/1.bin');
  insert into public.media_objects (bucket_id, object_path, subject_type, subject_id, byte_size) values ('campaign-assets-secure', 'late/2.bin', 'campaign', v_gone, 5);
  insert into storage.objects (bucket_id, name, created_at, metadata) values ('campaign-assets-secure', 'late/2.bin', now(), '{"size": 5}');
  perform private.reconcile_media();
  perform pg_temp.expect('late files wait', (select string_agg(r.object_path, ' ' order by r.object_path) from public.media_to_remove(1000) r where r.object_path like 'late/%'), 'late/1.bin late/2.bin');
  perform pg_temp.expect('entries of deleted campaigns', (select count(*)::text from public.media_objects where subject_id = v_gone) || (select count(*)::text from public.storage_usage where subject_id = v_gone), '00');

  -- The nightly check: files without an entry after a day, never younger ones or those with an entry
  insert into storage.objects (bucket_id, name, created_at, metadata) values
    ('campaign-maps', 'night/old.bin', now() - interval '25 hours', '{"size": 5}'), ('campaign-maps', 'night/young.bin', now() - interval '23 hours', '{"size": 5}'), ('campaign-maps', 'kept/1.bin', now() - interval '9 days', '{"size": 7}');
  update public.media_objects set content_id = v_map, created_at = now() - interval '9 days' where object_path = 'kept/1.bin';
  insert into public.media_objects (bucket_id, object_path, subject_type, subject_id, byte_size, content_id, created_at) values
    ('campaign-maps', 'night/lost.bin', 'campaign', v_camp, 5, gen_random_uuid(), now() - interval '25 hours'), ('campaign-maps', 'night/running.bin', 'campaign', v_camp, 5, gen_random_uuid(), now() - interval '23 hours');
  insert into storage.objects (bucket_id, name, created_at, metadata) values ('campaign-maps', 'night/lost.bin', now() - interval '25 hours', '{"size": 5}'), ('campaign-maps', 'night/running.bin', now() - interval '23 hours', '{"size": 5}');
  perform private.reconcile_media();
  perform pg_temp.expect('the nightly check', (select string_agg(r.object_path, ' ' order by r.object_path) from public.media_to_remove(1000) r where r.object_path ~ '^(night|kept)/'), 'night/lost.bin night/old.bin');
  perform pg_temp.expect('and counts the maps', (select m.bytes::text from public.campaign_map_usage m where m.campaign_id = v_camp), '12');
  delete from public.media_objects where object_path in ('kept/1.bin', 'night/running.bin');
  delete from public.campaign_content where id = v_map;
  update public.campaign_members set role = 'guest' where campaign_id = v_camp and user_id = v_player;
  perform pg_temp.expect('a player who became a guest', pg_temp.try_as('player', v_write), '42501');
  update public.campaign_members set role = 'player' where campaign_id = v_camp and user_id = v_player;
  perform pg_temp.expect('a player calls the reservation', pg_temp.try_as('player', format('select public.reserve_media(%L, ''campaign-assets-secure'', %L, 1, %L)', v_player, v_player || '/g.bin', v_camp)), '42501');

  -- Undoing an own entry (migration 20261224190000): fine after a DM entry, no longer once something was passed on
  delete from public.campaign_inventory_entries where campaign_id = v_camp;
  perform pg_temp.expect('writes another one', pg_temp.try_as('player', v_write), 'ok');
  select format('select public.undo_own_inventory_entry(%L, %L)', v_camp, e.id) into v_undo from public.campaign_inventory_entries e where e.campaign_id = v_camp;
  foreach v_role in array array['dm', 'owner'] loop
    with written as (
      insert into public.campaign_inventory_entries (campaign_id, author_id, author_role, status, distribution_id, dm_key_version, dm_wrapped_key, iv, ciphertext, signature)
      select campaign_id, author_id, v_role, 'applied', gen_random_uuid(), dm_key_version, dm_wrapped_key, iv, ciphertext, signature from public.campaign_inventory_entries where campaign_id = v_camp limit 1
      returning id
    )
    insert into public.campaign_inventory_parties (entry_id, campaign_id, character_id, recipient_id, wrapped_key)
    select w.id, v_camp, v_char, v_player, decode(repeat('00', 1181), 'hex') from written w;
    if v_role = 'owner' then
      perform pg_temp.expect('undo after a trade', pg_temp.try_as('player', v_undo), '42501 passed_on');
    end if;
  end loop;
  delete from public.campaign_inventory_entries where campaign_id = v_camp and author_role = 'owner' and distribution_id is not null;
  perform pg_temp.expect('undo after a DM entry only', pg_temp.try_as('player', v_undo), 'ok');

  -- Requests for items (phase 6, migration 20261224200000): the owner asks, ten at most, one decision
  delete from public.campaign_inventory_entries where campaign_id = v_camp;
  v_write := replace(v_write, 'record_own_inventory_text', 'request_item');
  perform pg_temp.expect('a player asks for an item', pg_temp.try_as('player', v_write), 'ok');
  perform pg_temp.expect('it waits', (select e.status || ' ' || e.author_role || ' ' || e.is_request from public.campaign_inventory_entries e where e.campaign_id = v_camp), 'pending owner true');
  perform pg_temp.expect('another player asks for this character', pg_temp.try_as('player2', v_write), '42501');
  perform pg_temp.expect('a DM asks in the player''s name', pg_temp.try_as('dm', v_write), '42501');
  perform pg_temp.expect('a stranger asks', pg_temp.try_as('stranger', v_write), '42501');
  update public.campaign_members set role = 'guest' where campaign_id = v_camp and user_id = v_player;
  perform pg_temp.expect('a player who became a guest asks', pg_temp.try_as('player', v_write), '42501');
  update public.campaign_members set role = 'player' where campaign_id = v_camp and user_id = v_player;
  update public.campaigns set character_rules = character_rules || '{"itemRequests": false}' where id = v_camp;
  perform pg_temp.expect('requests switched off', pg_temp.try_as('player', v_write), '42501 item_requests_off');
  update public.campaigns set character_rules = character_rules || '{"itemRequests": true}' where id = v_camp;
  for i in 2..10 loop
    perform pg_temp.expect('request ' || i, pg_temp.try_as('player', v_write), 'ok');
  end loop;
  perform pg_temp.expect('the eleventh open request', pg_temp.try_as('player', v_write), '23505 item_requests_full');

  select e.distribution_id into v_dist from public.campaign_inventory_entries e where e.campaign_id = v_camp and e.is_request order by e.created_at, e.id limit 1;
  v_answer := format('select public.decide_item_request(%L, %L, ''applied'', %s)', v_camp, v_dist, substring(v_write from 'E?''\{.*\}'''));
  perform pg_temp.expect('the player grants it', pg_temp.try_as('player', v_answer), '42501');
  perform pg_temp.expect('an answer for another character', pg_temp.try_as('dm', replace(v_answer, v_char::text, gen_random_uuid()::text)), '22023 holder');
  perform pg_temp.expect('a yes without an answer', pg_temp.try_as('dm', format('select public.decide_item_request(%L, %L, ''applied'')', v_camp, v_dist)), '22023 decision');
  perform pg_temp.expect('another player withdraws it', pg_temp.try_as('player2', format('select public.decide_item_request(%L, %L, ''withdrawn'')', v_camp, v_dist)), '42501');
  perform pg_temp.expect('a DM grants it', pg_temp.try_as('dm', v_answer), 'ok');
  perform pg_temp.expect('a second yes', pg_temp.try_as('dm', v_answer), 'P0002 request_not_found');
  perform pg_temp.expect('one answer is stored', (select count(*)::text from public.campaign_inventory_entries e where e.distribution_id = v_dist and e.author_role = 'dm' and e.status = 'applied'), '1');
  perform pg_temp.expect('the player withdraws an answered one', pg_temp.try_as('player', format('select public.decide_item_request(%L, %L, ''withdrawn'')', v_camp, v_dist)), 'P0002 request_not_found');
  perform pg_temp.expect('room for a new one', pg_temp.try_as('player', v_write), 'ok');
  select e.distribution_id into v_dist from public.campaign_inventory_entries e where e.campaign_id = v_camp and e.is_request and e.status = 'pending' limit 1;
  perform pg_temp.expect('the player withdraws an open one', pg_temp.try_as('player', format('select public.decide_item_request(%L, %L, ''withdrawn'')', v_camp, v_dist)), 'ok');
  perform pg_temp.expect('nothing comes of it', (select count(*)::text from public.campaign_inventory_entries e where e.distribution_id = v_dist), '1');

  -- A character that leaves in any way takes its open requests along
  foreach v_way in array array['taken out', 'member gone', 'deleted', 'campaign gone'] loop
    begin
      perform pg_temp.expect('open before ' || v_way, (select (count(*) > 0)::text from public.campaign_inventory_entries e where e.campaign_id = v_camp and e.is_request and e.status = 'pending'), 'true');
      if v_way = 'taken out' then
        update public.characters set campaign_id = null where id = v_char;
      elsif v_way = 'member gone' then
        delete from public.campaign_members where campaign_id = v_camp and user_id = v_player;
      elsif v_way = 'deleted' then
        delete from public.characters where id = v_char;
      else
        delete from public.campaigns where id = v_camp;
      end if;
      perform pg_temp.expect('open after ' || v_way, (select count(*)::text from public.campaign_inventory_entries e where e.campaign_id = v_camp and e.is_request and e.status = 'pending'), '0');
      if v_way <> 'campaign gone' then
        perform pg_temp.expect('answers stay after ' || v_way, (select count(*)::text from public.campaign_inventory_entries e where e.campaign_id = v_camp and e.author_role = 'dm' and e.status = 'applied'), '1');
      end if;
      -- Each way starts from the same campaign
      raise exception 'back' using errcode = 'RB001';
    exception when sqlstate 'RB001' then null;
    end;
  end loop;

  -- An open offer (migration 20261224210000): a DM ends it, other players don't
  with written as (
    insert into public.campaign_inventory_entries (campaign_id, author_id, author_role, status, distribution_id, dm_key_version, dm_wrapped_key, iv, ciphertext, signature)
    select campaign_id, author_id, 'owner', 'pending', gen_random_uuid(), dm_key_version, dm_wrapped_key, iv, ciphertext, signature from public.campaign_inventory_entries where campaign_id = v_camp limit 1
    returning id, distribution_id
  ), sides as (
    insert into public.campaign_inventory_parties (entry_id, campaign_id, character_id, recipient_id, wrapped_key, must_confirm)
    select w.id, v_camp, v_char, v_player, decode(repeat('00', 1181), 'hex'), true from written w
  )
  select w.distribution_id into v_dist from written w;
  perform pg_temp.expect('another player ends an offer', pg_temp.try_as('player2', format('select public.decide_character_trade(%L, ''withdrawn'')', v_dist)), '42501');
  perform pg_temp.expect('a DM accepts it for a player', pg_temp.try_as('dm', format('select public.decide_character_trade(%L, ''applied'')', v_dist)), '42501');
  perform pg_temp.expect('a DM ends it', pg_temp.try_as('dm', format('select public.decide_character_trade(%L, ''withdrawn'')', v_dist)), 'ok');
  perform pg_temp.expect('it is over', (select e.status from public.campaign_inventory_entries e where e.distribution_id = v_dist), 'withdrawn');
  raise notice 'Text items of players hold.';
end
$test$;

-- Documents and their seals (plan 20261221_plan_next_stage/07_documents_and_presentation.md, phase 2)
do $test$
declare
  v_owner uuid := pg_temp.uid('dm');
  v_player uuid := pg_temp.uid('player');
  v_other uuid := pg_temp.uid('player2');
  v_camp uuid;
  v_text uuid := gen_random_uuid();
  v_own uuid := gen_random_uuid();
  v_own_text uuid := gen_random_uuid();
  v_first timestamptz;
  v_name text;
  -- save(id, kind, visibility, revision, members who receive it)
  v_save text;
  v_read text := 'select 1 from public.campaign_content where id = %L';
  v_seal text;
  v_break text;
begin
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
  select v_owner, 'Documents test', 1, c.campaign_key_check, 1, c.dm_key_check, c.dm_public_key_x25519, c.dm_public_key_mlkem
    from public.campaigns c where c.campaign_key_version > 0 and c.owner_id in (select id from t_users) limit 1
  returning id into strict v_camp;
  insert into public.campaign_members (campaign_id, user_id, role) values
    (v_camp, v_owner, 'dm'), (v_camp, v_player, 'player'), (v_camp, v_other, 'player'), (v_camp, pg_temp.uid('guest'), 'guest')
    on conflict do nothing;
  create function pg_temp.save_doc(p_camp uuid, p_id uuid, p_kind text, p_visibility text, p_key integer, p_revision integer, p_users uuid[]) returns text language sql as $f$
    select format('select public.save_campaign_content(%L, %L, %L, %L, %s, %s, decode(repeat(''00'', 12), ''hex''), decode(repeat(''00'', 1024), ''hex''), decode(repeat(''00'', 3500), ''hex''), %L)',
      p_camp, p_id, p_kind, p_visibility, p_key, p_revision,
      case when p_users is null then '[]'::jsonb else
        jsonb_build_array(jsonb_build_object('recipientKind', 'campaign_gm', 'recipientId', p_camp, 'campaignKeyVersion', 1, 'wrappedKey', 'AAAA'))
        || coalesce((select jsonb_agg(jsonb_build_object('recipientKind', 'user', 'recipientId', u, 'wrappedKey', 'AAAA')) from unnest(p_users) u), '[]') end)
  $f$;
  v_seal := format('select public.seal_campaign_document(%L, %L)', v_camp, v_text);
  v_break := format('select * from public.break_campaign_document_seal(%L, %L)', v_camp, v_text);

  -- A sealed document of the DM
  perform pg_temp.expect('DM notes for players', pg_temp.try_as('dm', pg_temp.save_doc(v_camp, gen_random_uuid(), 'document_secret', 'selected', 1, 1, array[v_player])), '23514');
  perform pg_temp.expect('DM writes the inside', pg_temp.try_as('dm', pg_temp.save_doc(v_camp, v_text, 'document_text', 'selected', 1, 1, array[]::uuid[])), 'ok');
  perform pg_temp.expect('a player seals the DM''s document', pg_temp.try_as('player', v_seal), '42501');
  perform pg_temp.expect('DM seals', pg_temp.try_as('dm', v_seal), 'ok');
  perform pg_temp.expect('nobody has it yet', pg_temp.try_as('player', v_break), '42501');
  insert into public.campaign_content_key_grants (content_id, campaign_id, key_version, recipient_kind, recipient_id, wrapped_key) values (v_text, v_camp, 1, 'user', v_player, '\x00');
  perform pg_temp.expect('the holder reads a sealed inside', pg_temp.try_as('player', format(v_read, v_text)), 'nothing');
  perform pg_temp.expect('the holder has its key', pg_temp.try_as('player', format('select 1 from public.campaign_content_key_grants where content_id = %L', v_text)), 'ok');
  perform pg_temp.expect('the holder sees the seal', pg_temp.try_as('player', format('select 1 from public.campaign_document_seals where text_id = %L', v_text)), 'ok');
  perform pg_temp.expect('the DM reads a sealed inside', pg_temp.try_as('dm', format(v_read, v_text)), 'ok');
  foreach v_name in array array['player2', 'guest', 'stranger'] loop
    perform pg_temp.expect(v_name || ' sees the seal', pg_temp.try_as(v_name, format('select 1 from public.campaign_document_seals where text_id = %L', v_text)), 'nothing');
    perform pg_temp.expect(v_name || ' breaks the seal', pg_temp.try_as(v_name, v_break), '42501');
  end loop;
  perform pg_temp.expect('the holder writes to the seals', pg_temp.try_as('player', format('update public.campaign_document_seals set broken_at = now() where text_id = %L', v_text)), '42501');
  perform pg_temp.expect('the holder removes the seal', pg_temp.try_as('player', format('delete from public.campaign_document_seals where text_id = %L', v_text)), '42501');
  perform pg_temp.expect('the seal of another campaign', pg_temp.try_as('player', format('select * from public.break_campaign_document_seal(%L, %L)', pg_temp.camp(), v_text)), '42501');

  perform pg_temp.expect('the holder breaks the seal', pg_temp.try_as('player', v_break), 'ok');
  perform pg_temp.expect('the holder reads it now', pg_temp.try_as('player', format(v_read, v_text)), 'ok');
  perform pg_temp.expect('player2 still can''t', pg_temp.try_as('player2', format(v_read, v_text)), 'nothing');
  update public.campaign_document_seals set broken_at = now() - interval '1 hour' where text_id = v_text returning broken_at into v_first;
  perform pg_temp.expect('the DM breaks it again', pg_temp.try_as('dm', v_break), 'ok');
  if not exists (select 1 from public.campaign_document_seals where text_id = v_text and broken_by = v_player and broken_at = v_first) then
    raise exception 'A second break counts again';
  end if;
  perform pg_temp.expect('a player seals it again', pg_temp.try_as('player', v_seal), '42501');
  perform pg_temp.expect('the DM seals it again', pg_temp.try_as('dm', v_seal), 'ok');
  perform pg_temp.expect('sealed again', pg_temp.try_as('player', format(v_read, v_text)), 'nothing');

  -- A document of a player
  perform pg_temp.expect('a guest writes a document', pg_temp.try_as('guest', pg_temp.save_doc(v_camp, gen_random_uuid(), 'document', 'selected', 1, 1, array[pg_temp.uid('guest')])), '42501');
  perform pg_temp.expect('a player writes for all', pg_temp.try_as('player', pg_temp.save_doc(v_camp, gen_random_uuid(), 'document', 'party', 1, 1, array[v_player])), '42501');
  perform pg_temp.expect('a player writes DM notes', pg_temp.try_as('player', pg_temp.save_doc(v_camp, gen_random_uuid(), 'document_secret', 'gm', 1, 1, array[]::uuid[])), '42501');
  perform pg_temp.expect('a player writes and hands over at once', pg_temp.try_as('player', pg_temp.save_doc(v_camp, v_own, 'document', 'selected', 1, 1, array[v_player, v_other])), 'ok');
  perform pg_temp.expect('a player writes the inside', pg_temp.try_as('player', pg_temp.save_doc(v_camp, v_own_text, 'document_text', 'selected', 1, 1, array[v_player])), 'ok');
  -- Outside a test the next save is another transaction, at least a second later
  alter table public.campaign_content disable trigger user;
  update public.campaign_content set created_at = now() - interval '1 hour', updated_at = now() - interval '1 hour' where id in (v_own, v_own_text);
  alter table public.campaign_content enable trigger user;
  perform pg_temp.expect('a given document changes', pg_temp.try_as('player', pg_temp.save_doc(v_camp, v_own, 'document', 'selected', 1, 2, null)), '42501');
  perform pg_temp.expect('a given document disappears', pg_temp.try_as('player', format('delete from public.campaign_content where id = %L', v_own)), 'nothing');
  perform pg_temp.expect('the receiver changes it', pg_temp.try_as('player2', pg_temp.save_doc(v_camp, v_own, 'document', 'selected', 1, 2, null)), '42501');
  perform pg_temp.expect('an own draft changes', pg_temp.try_as('player', pg_temp.save_doc(v_camp, v_own_text, 'document_text', 'selected', 1, 2, null)), 'ok');
  perform pg_temp.expect('another player''s draft', pg_temp.try_as('player2', format(v_read, v_own_text)), 'nothing');
  perform pg_temp.expect('player2 takes the key', pg_temp.try_as('player2', format('insert into public.campaign_content_key_grants (content_id, campaign_id, key_version, recipient_kind, recipient_id, wrapped_key) values (%L, %L, 1, ''user'', %L, ''\x00'')', v_own_text, v_camp, v_other)), '42501');
  perform pg_temp.expect('a player seals an own draft', pg_temp.try_as('player', format('select public.seal_campaign_document(%L, %L)', v_camp, v_own_text)), 'ok');
  perform pg_temp.expect('and still reads it', pg_temp.try_as('player', format(v_read, v_own_text)), 'ok');
  perform pg_temp.expect('and gives it away', pg_temp.try_as('player', format('insert into public.campaign_content_key_grants (content_id, campaign_id, key_version, recipient_kind, recipient_id, wrapped_key) values (%L, %L, 1, ''user'', %L, ''\x00'')', v_own_text, v_camp, v_other)), 'ok');
  perform pg_temp.expect('the receiver reads the sealed inside', pg_temp.try_as('player2', format(v_read, v_own_text)), 'nothing');
  perform pg_temp.expect('the writer still has it and sees who else does', pg_temp.try_as('player', format('select 1 from public.campaign_content_key_grants where content_id = %L and recipient_id = %L', v_own_text, v_other)), 'ok');
  perform pg_temp.expect('the receiver breaks the seal', pg_temp.try_as('player2', format('select * from public.break_campaign_document_seal(%L, %L)', v_camp, v_own_text)), 'ok');
  perform pg_temp.expect('and reads', pg_temp.try_as('player2', format(v_read, v_own_text)), 'ok');
  -- Given to player2 alone: its writer learns nothing about it any more
  delete from public.campaign_content_key_grants where content_id in (v_own, v_own_text) and recipient_id = v_player;
  perform pg_temp.expect('the former holder sees who has it', pg_temp.try_as('player', format('select 1 from public.campaign_content_key_grants where content_id in (%L, %L) and recipient_kind = ''user''', v_own, v_own_text)), 'nothing');
  -- Taken back by a DM role: it is theirs now
  delete from public.campaign_content_key_grants where content_id in (v_own, v_own_text) and recipient_id = v_other;
  perform pg_temp.expect('the writer seals a document taken back', pg_temp.try_as('player', format('select public.seal_campaign_document(%L, %L)', v_camp, v_own_text)), '42501');
  perform pg_temp.expect('the writer changes a document taken back', pg_temp.try_as('player', pg_temp.save_doc(v_camp, v_own_text, 'document_text', 'selected', 1, 3, null)), '42501');
  perform pg_temp.expect('the writer takes its key again', pg_temp.try_as('player', format('insert into public.campaign_content_key_grants (content_id, campaign_id, key_version, recipient_kind, recipient_id, wrapped_key) values (%L, %L, 1, ''user'', %L, ''\x00'')', v_own_text, v_camp, v_player)), '42501');
  perform pg_temp.expect('the writer deletes a document taken back', pg_temp.try_as('player', format('delete from public.campaign_content where id = %L', v_own_text)), 'nothing');
  for i in 1..9 loop
    perform pg_temp.expect('document ' || i, pg_temp.try_as('player', pg_temp.save_doc(v_camp, gen_random_uuid(), 'document_text', 'selected', 1, 1, array[v_player])), 'ok');
  end loop;
  perform pg_temp.expect('the tenth', pg_temp.try_as('player', pg_temp.save_doc(v_camp, gen_random_uuid(), 'document_text', 'selected', 1, 1, array[v_player])), 'ok');
  perform pg_temp.expect('too many documents', pg_temp.try_as('player', pg_temp.save_doc(v_camp, gen_random_uuid(), 'document_text', 'selected', 1, 1, array[v_player])), 'PT429 member_documents');

  update public.campaigns set modules = coalesce(modules, '{}') || '{"handouts": false}' where id = v_camp;
  perform pg_temp.expect('module switched off', pg_temp.try_as('player2', pg_temp.save_doc(v_camp, gen_random_uuid(), 'document', 'selected', 1, 1, array[v_other])), '42501');
  delete from public.campaign_members where campaign_id = v_camp and user_id = v_player;
  perform pg_temp.expect('a former member reads the own document', pg_temp.try_as('player', format(v_read, v_own_text)), 'nothing');
  delete from public.campaign_content where id = v_text;
  if exists (select 1 from public.campaign_document_seals where text_id = v_text) then
    raise exception 'A seal outlives its document';
  end if;
  -- Makes room for the next test: an account owns only so many campaigns
  delete from public.campaigns where id = v_camp;
  raise notice 'Documents and seals hold.';
end
$test$;

-- What DM roles allow on a sheet (documentation/rules/characters.md)
do $allowed$
declare
  v_player uuid := pg_temp.uid('player');
  v_other uuid := pg_temp.uid('player2');
  v_camp uuid;
  v_char uuid;
  v_theirs uuid;
  v_name text;
  v_read text := 'select 1 from public.campaign_content where id = %L';
  v_row text := 'select count(*)::text from public.campaign_content where id = %L';
  v_left text;
begin
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
  select pg_temp.uid('dm'), 'Allowances test', 1, c.campaign_key_check, 1, c.dm_key_check, c.dm_public_key_x25519, c.dm_public_key_mlkem
    from public.campaigns c where c.campaign_key_version > 0 and c.owner_id in (select id from t_users) limit 1
  returning id into strict v_camp;
  insert into public.campaign_members (campaign_id, user_id, role) values
    (v_camp, pg_temp.uid('dm'), 'dm'), (v_camp, v_player, 'player'), (v_camp, v_other, 'player'), (v_camp, pg_temp.uid('guest'), 'guest')
    on conflict do nothing;
  insert into public.characters (owner_id, campaign_id, status) values (v_player, v_camp, 'complete') returning id into v_char;
  insert into public.characters (owner_id, status) values (v_other, 'complete') returning id into v_theirs;

  foreach v_name in array array['player', 'player2', 'guest'] loop
    perform pg_temp.expect(v_name || ' allows something', pg_temp.try_as(v_name, pg_temp.save_doc(v_camp, v_char, 'sheet_allowance', 'selected', 1, 1, array[v_player])), '42501');
  end loop;
  foreach v_name in array array['party', 'gm'] loop
    perform pg_temp.expect('for ' || v_name, left(pg_temp.try_as('dm', pg_temp.save_doc(v_camp, v_char, 'sheet_allowance', v_name, 1, 1, null)), 5), '23514');
  end loop;
  perform pg_temp.expect('for no character', pg_temp.try_as('dm', pg_temp.save_doc(v_camp, gen_random_uuid(), 'sheet_allowance', 'selected', 1, 1, array[v_player])), '23514 character_not_in_campaign');
  perform pg_temp.expect('for a character elsewhere', pg_temp.try_as('dm', pg_temp.save_doc(v_camp, v_theirs, 'sheet_allowance', 'selected', 1, 1, array[v_player])), '23514 character_not_in_campaign');

  perform pg_temp.expect('a DM allows it', pg_temp.try_as('dm', pg_temp.save_doc(v_camp, v_char, 'sheet_allowance', 'selected', 1, 1, array[v_player])), 'ok');
  foreach v_name in array array['dm', 'player'] loop
    perform pg_temp.expect(v_name || ' reads it', pg_temp.try_as(v_name, format(v_read, v_char)), 'ok');
  end loop;
  foreach v_name in array array['player2', 'guest', 'stranger'] loop
    perform pg_temp.expect(v_name || ' reads it', pg_temp.try_as(v_name, format(v_read, v_char)), 'nothing');
  end loop;
  perform pg_temp.expect('the player changes it', pg_temp.try_as('player', pg_temp.save_doc(v_camp, v_char, 'sheet_allowance', 'selected', 1, 2, array[v_player])), '42501');
  perform pg_temp.expect('the player deletes it', pg_temp.try_as('player', format('delete from public.campaign_content where id = %L', v_char)), 'nothing');

  -- It goes with the character and with whoever played it
  foreach v_left in array array['another owner', 'out of the campaign', 'deleted'] loop
    if v_left <> 'another owner' then
      perform pg_temp.expect('allowed again', pg_temp.try_as('dm', pg_temp.save_doc(v_camp, v_char, 'sheet_allowance', 'selected', 1, 1, array[v_player])), 'ok');
    end if;
    execute format(v_row, v_char) into v_name;
    perform pg_temp.expect('there before: ' || v_left, v_name, '1');
    if v_left = 'another owner' then
      update public.characters set owner_id = v_other where id = v_char;
    elsif v_left = 'out of the campaign' then
      update public.characters set campaign_id = null where id = v_char;
    else
      delete from public.characters where id = v_char;
    end if;
    execute format(v_row, v_char) into v_name;
    perform pg_temp.expect('gone: ' || v_left, v_name, '0');
    if v_left = 'out of the campaign' then
      update public.characters set campaign_id = v_camp, rekey_required = false where id = v_char;
    end if;
  end loop;
  delete from public.campaigns where id = v_camp;
  raise notice 'What DM roles allow on a sheet stays between them and its player.';
end;
$allowed$;

-- Passing documents on without a DM role (documentation/20261224_plan_document_handover.md)
do $test$
declare
  v_owner uuid := pg_temp.uid('dm');
  v_player uuid := pg_temp.uid('player');
  v_other uuid := pg_temp.uid('player2');
  v_dm2 uuid := gen_random_uuid();
  v_guest uuid := pg_temp.uid('guest');
  v_camp uuid;
  v_doc uuid := gen_random_uuid();
  v_text uuid := gen_random_uuid();
  v_letter uuid := gen_random_uuid();
  v_letter_text uuid := gen_random_uuid();
  v_passage uuid := gen_random_uuid();
  v_place uuid;
  v_name text;
begin
  -- 'owner' and 'dm2' are gone by now
  insert into t_users (name, id) values ('dm3', v_dm2);
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, last_sign_in_at)
  values (v_dm2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-dm3@example.test', '{"username": "rolestestdm3"}', now() - interval '100 days', now());
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
  select v_owner, 'Handover test', 1, c.campaign_key_check, 1, c.dm_key_check, c.dm_public_key_x25519, c.dm_public_key_mlkem
    from public.campaigns c where c.campaign_key_version > 0 and c.owner_id in (select id from t_users) limit 1
  returning id into strict v_camp;
  insert into public.campaign_members (campaign_id, user_id, role) values
    (v_camp, v_owner, 'dm'), (v_camp, v_dm2, 'dm'), (v_camp, v_player, 'player'), (v_camp, v_other, 'player'), (v_camp, v_guest, 'guest')
    on conflict do nothing;

  -- Saves of documents name who holds them on the page
  create function pg_temp.save_paper(p_camp uuid, p_id uuid, p_kind text, p_visibility text, p_key integer, p_revision integer, p_holders uuid[], p_users uuid[], p_text uuid default null) returns text language sql as $f$
    select format('select public.save_campaign_document(%L, %L, %L, %L, %s, %s, decode(repeat(''00'', 12), ''hex''), decode(repeat(''00'', 1024), ''hex''), decode(repeat(''00'', 3500), ''hex''), %L, %L, %L)',
      p_camp, p_id, p_kind, p_visibility, p_key, p_revision, p_holders,
      case when p_users is null then '[]'::jsonb else
        jsonb_build_array(jsonb_build_object('recipientKind', 'campaign_gm', 'recipientId', p_camp, 'campaignKeyVersion', 1, 'wrappedKey', 'AAAA'))
        || coalesce((select jsonb_agg(jsonb_build_object('recipientKind', 'user', 'recipientId', u, 'wrappedKey', 'AAAA')) from unnest(p_users) u), '[]') end, p_text)
  $f$;
  -- A step with every key it needs; p_gm false leaves out the DM key of the place, p_skip the inside
  create function pg_temp.pass(p_camp uuid, p_doc uuid, p_text uuid, p_key integer, p_to uuid[], p_gm boolean default true, p_skip boolean default false, p_place uuid default gen_random_uuid()) returns text language sql as $f$
    select format('select public.pass_campaign_document(%L, %L, %s, %L, %s, %L, decode(repeat(''00'', 12), ''hex''), decode(repeat(''00'', 1024), ''hex''), ''\x01'', %L, %L)',
      p_camp, p_doc, p_key, p_text, p_key, p_place, p_to,
      (case when p_gm then jsonb_build_array(jsonb_build_object('contentId', p_place, 'recipientKind', 'campaign_gm', 'recipientId', p_camp, 'campaignKeyVersion', 1, 'wrappedKey', 'AAAA')) else '[]'::jsonb end)
      || coalesce((select jsonb_agg(jsonb_build_object('contentId', c, 'recipientKind', 'user', 'recipientId', u, 'wrappedKey', 'AAAA'))
                     from unnest(p_to) u cross join unnest(case when p_skip then array[p_doc, p_place] else array[p_doc, p_text, p_place] end) c), '[]'))
  $f$;
  -- Outside a test the next save is another transaction, at least a second later
  create function pg_temp.later(p_camp uuid) returns void language plpgsql as $f$
  begin
    alter table public.campaign_content disable trigger user;
    update public.campaign_content set created_at = created_at - interval '1 hour', updated_at = updated_at - interval '1 hour' where campaign_id = p_camp;
    alter table public.campaign_content enable trigger user;
  end;
  $f$;
  create function pg_temp.holders(p_id uuid) returns text language sql as $f$
    select coalesce(string_agg(u.name, ',' order by u.name), '') from public.campaign_content c
      join public.campaign_content_key_grants g on g.content_id = c.id and g.key_version = c.key_version and g.recipient_kind = 'user'
      join t_users u on u.id = g.recipient_id where c.id = p_id
  $f$;

  -- A document of the DM, given to the player
  perform pg_temp.expect('the DM writes the inside', pg_temp.try_as('dm', pg_temp.save_paper(v_camp, v_text, 'document_text', 'selected', 1, 1, null, array[v_player])), 'ok');
  perform pg_temp.expect('the DM writes the outside', pg_temp.try_as('dm', pg_temp.save_paper(v_camp, v_doc, 'document', 'selected', 1, 1, null, array[v_player])), 'ok');
  perform pg_temp.expect('only documents are saved this way', pg_temp.try_as('dm', pg_temp.save_paper(v_camp, gen_random_uuid(), 'quest', 'gm', 1, 1, null, array[]::uuid[])), '22023');
  perform pg_temp.expect('the holder writes a step', pg_temp.try_as('player', format('update public.campaign_document_steps set step_by = null where document_id = %L', v_doc)), '42501');
  perform pg_temp.later(v_camp);

  -- Who may not
  foreach v_name in array array['player2', 'guest', 'stranger'] loop
    perform pg_temp.expect(v_name || ' takes it', pg_temp.try_as(v_name, pg_temp.pass(v_camp, v_doc, v_text, 1, array[pg_temp.uid(v_name)])), case v_name when 'player2' then '40001 handover_conflict' else '42501' end);
  end loop;
  -- can_read_campaign_content is true for them, holding is not
  perform pg_temp.expect('a DM role that doesn''t hold it', pg_temp.try_as('dm', pg_temp.pass(v_camp, v_doc, v_text, 1, array[v_owner])), '40001 handover_conflict');
  perform pg_temp.expect('to a guest', pg_temp.try_as('player', pg_temp.pass(v_camp, v_doc, v_text, 1, array[v_guest])), '42501');
  perform pg_temp.expect('to a stranger', pg_temp.try_as('player', pg_temp.pass(v_camp, v_doc, v_text, 1, array[pg_temp.uid('stranger')])), '42501');
  perform pg_temp.expect('an old key version', pg_temp.try_as('player', pg_temp.pass(v_camp, v_doc, v_text, 2, array[v_other])), '40001 handover_conflict');
  perform pg_temp.expect('the outside twice', pg_temp.try_as('player', pg_temp.pass(v_camp, v_doc, v_doc, 1, array[v_other])), '22023');
  perform pg_temp.expect('the parts swapped', pg_temp.try_as('player', pg_temp.pass(v_camp, v_text, v_doc, 1, array[v_other])), '40001 handover_conflict');
  perform pg_temp.expect('a row of another campaign', pg_temp.try_as('player', pg_temp.pass(pg_temp.camp(), v_doc, v_text, 1, array[v_player])), '42501');
  perform pg_temp.expect('without a key for the DM roles', pg_temp.try_as('player', pg_temp.pass(v_camp, v_doc, v_text, 1, array[v_other], false)), '23514 grants_missing');
  perform pg_temp.expect('without the inside', pg_temp.try_as('player', pg_temp.pass(v_camp, v_doc, v_text, 1, array[v_other], true, true)), '23514 grants_missing');
  perform pg_temp.expect('player gives it to player2', pg_temp.try_as('player', pg_temp.pass(v_camp, v_doc, v_text, 1, array[v_other], true, false, v_passage)), 'ok');
  perform pg_temp.expect('with the id of a row that exists', left(pg_temp.try_as('player2', pg_temp.pass(v_camp, v_doc, v_text, 1, array[v_player], true, false, v_passage)), 5), '23505');
  perform pg_temp.expect('player2 gives it back', pg_temp.try_as('player2', pg_temp.pass(v_camp, v_doc, v_text, 1, array[v_player])), 'ok');
  perform pg_temp.expect('the place before it is gone', (select count(*)::text from public.campaign_content where id = v_passage), '0');
  v_passage := gen_random_uuid();

  -- Nobody else hears that a paper changed hands: not from what is sent to all, nor on their own topic
  delete from realtime.messages;
  perform pg_temp.expect('player to player2 again', pg_temp.try_as('player', pg_temp.pass(v_camp, v_doc, v_text, 1, array[v_other])), 'ok');
  perform pg_temp.expect('nothing for the whole campaign', (select count(*)::text from realtime.messages where topic = 'campaign:' || v_camp), '0');
  perform pg_temp.expect('the DM roles and both of them', (select string_agg(distinct u.name, ',' order by u.name) from realtime.messages m join t_users u on m.topic = 'user:' || u.id), 'dm,dm3,player,player2');
  perform pg_temp.expect('only table, operation and campaign', (select count(*)::text from realtime.messages m where (m.payload - 'id' - 'table' - 'op') <> jsonb_build_object('campaign', v_camp)), '0');
  delete from realtime.messages;
  perform pg_temp.expect('and back', pg_temp.try_as('player2', pg_temp.pass(v_camp, v_doc, v_text, 1, array[v_player])), 'ok');

  -- One paper's outside never moves with another one's inside
  v_letter := gen_random_uuid();
  perform pg_temp.expect('an outside for the inside of a DM', pg_temp.try_as('player', pg_temp.save_paper(v_camp, v_letter, 'document', 'selected', 1, 1, null, array[v_player], v_text)), 'ok');
  perform pg_temp.expect('takes nothing along', pg_temp.try_as('player', pg_temp.pass(v_camp, v_letter, v_text, 1, array[v_player])), '42501');
  perform pg_temp.expect('an inside of the player', pg_temp.try_as('player', pg_temp.save_paper(v_camp, v_letter_text, 'document_text', 'selected', 1, 1, null, array[v_player])), 'ok');
  perform pg_temp.later(v_camp);
  perform pg_temp.expect('goes with one outside', pg_temp.try_as('player', pg_temp.save_paper(v_camp, v_letter, 'document', 'selected', 1, 2, array[v_player], null, v_letter_text)), 'ok');
  v_place := gen_random_uuid();
  perform pg_temp.expect('a second outside', pg_temp.try_as('player', pg_temp.save_paper(v_camp, v_place, 'document', 'selected', 1, 1, null, array[v_player], v_letter_text)), 'ok');
  perform pg_temp.expect('gets nothing', pg_temp.try_as('player', pg_temp.pass(v_camp, v_place, v_letter_text, 1, array[v_player])), '42501');
  perform pg_temp.expect('the first moves', pg_temp.try_as('player', pg_temp.pass(v_camp, v_letter, v_letter_text, 1, array[v_player])), 'ok');
  -- A wrong pair: its writer can't change it, the save of a DM role puts it right
  perform pg_temp.later(v_camp);
  perform pg_temp.expect('the writer saves the second outside', pg_temp.try_as('player', pg_temp.save_paper(v_camp, v_place, 'document', 'selected', 1, 2, array[v_player], null, v_letter_text)), 'ok');
  perform pg_temp.expect('the pair stays', (select document_id::text from private.document_pairs where text_id = v_letter_text), v_letter::text);
  perform pg_temp.later(v_camp);
  perform pg_temp.expect('a DM role saves it', pg_temp.try_as('dm', pg_temp.save_paper(v_camp, v_place, 'document', 'selected', 1, 3, array[v_player], null, v_letter_text)), 'ok');
  perform pg_temp.expect('the pair is right', (select document_id::text from private.document_pairs where text_id = v_letter_text), v_place::text);
  perform pg_temp.expect('the old outside gets nothing', pg_temp.try_as('player', pg_temp.pass(v_camp, v_letter, v_letter_text, 1, array[v_player])), '42501');
  perform pg_temp.later(v_camp);
  perform pg_temp.expect('nor does a DM role pair papers of two writers', pg_temp.try_as('dm', pg_temp.save_paper(v_camp, v_place, 'document', 'selected', 1, 4, array[v_player], null, v_text)), 'ok');
  perform pg_temp.expect('that pair stays too', (select document_id::text from private.document_pairs where text_id = v_letter_text), v_place::text);
  delete from public.campaign_content c using public.campaign_document_steps s where s.document_id = v_letter and c.id = s.place_id;
  delete from public.campaign_content where id in (v_letter, v_letter_text, v_place);
  v_letter := gen_random_uuid();
  v_letter_text := gen_random_uuid();
  perform pg_temp.later(v_camp);

  -- One gives it to two: the storage of a party
  perform pg_temp.expect('into a storage', pg_temp.try_as('player', pg_temp.pass(v_camp, v_doc, v_text, 1, array[v_player, v_other])), 'ok');
  perform pg_temp.expect('both hold the outside', pg_temp.holders(v_doc), 'player,player2');
  perform pg_temp.expect('both hold the inside', pg_temp.holders(v_text), 'player,player2');
  select place_id into strict v_place from public.campaign_document_steps where document_id = v_doc and step_by = v_player;
  perform pg_temp.expect('both read the place', pg_temp.holders(v_place), 'player,player2');
  perform pg_temp.expect('the place tells no first giver', (select coalesce(creator_id::text, 'none') from public.campaign_content where id = v_place), 'none');
  perform pg_temp.expect('player2 sees who did it', pg_temp.try_as('player2', format('select 1 from public.campaign_document_steps where document_id = %L', v_doc)), 'ok');
  perform pg_temp.expect('the guest doesn''t', pg_temp.try_as('guest', format('select 1 from public.campaign_document_steps where document_id = %L', v_doc)), 'nothing');
  perform pg_temp.expect('several hold it: giving', pg_temp.try_as('player', pg_temp.pass(v_camp, v_doc, v_text, 1, array[v_dm2])), '42501 document_shared');
  perform pg_temp.expect('several hold it: to the other', pg_temp.try_as('player', pg_temp.pass(v_camp, v_doc, v_text, 1, array[v_other])), '42501 document_shared');
  perform pg_temp.expect('several hold it: burning', pg_temp.try_as('player', pg_temp.pass(v_camp, v_doc, v_text, 1, array[]::uuid[])), '42501 document_shared');
  -- An old page of the DM would give the new key to the former holder
  perform pg_temp.expect('an outdated DM page', pg_temp.try_as('dm', pg_temp.save_paper(v_camp, v_doc, 'document', 'selected', 2, 2, array[v_player], array[v_player])), '40001 handover_conflict');
  perform pg_temp.expect('player2 takes it', pg_temp.try_as('player2', pg_temp.pass(v_camp, v_doc, v_text, 1, array[v_other])), 'ok');
  perform pg_temp.expect('player is too late', pg_temp.try_as('player', pg_temp.pass(v_camp, v_doc, v_text, 1, array[v_player])), '40001 handover_conflict');
  perform pg_temp.expect('only player2 holds it', pg_temp.holders(v_doc) || '/' || pg_temp.holders(v_text), 'player2/player2');
  perform pg_temp.expect('player reads nothing any more', pg_temp.try_as('player', format('select 1 from public.campaign_content where id in (%L, %L)', v_doc, v_text)), 'nothing');
  perform pg_temp.expect('nor who took it', pg_temp.try_as('player', format('select 1 from public.campaign_document_steps where document_id = %L', v_doc)), 'nothing');
  perform pg_temp.expect('one place, no history', (select count(*)::text from public.campaign_content where campaign_id = v_camp and kind = 'document_place') || (select count(*)::text from public.campaign_content_revisions where campaign_id = v_camp), '10');
  perform pg_temp.expect('the keys wait for a DM browser', (select count(*)::text from public.campaign_content where id in (v_doc, v_text) and rekey_required), '2');

  -- The DM renews the key for the same holders; keys of older versions are gone after a step
  perform pg_temp.expect('the DM renews the outside', pg_temp.try_as('dm', pg_temp.save_paper(v_camp, v_doc, 'document', 'selected', 2, 2, array[v_other], array[v_other])), 'ok');
  perform pg_temp.expect('the DM renews the inside', pg_temp.try_as('dm', pg_temp.save_paper(v_camp, v_text, 'document_text', 'selected', 2, 2, array[v_other], array[v_other])), 'ok');
  perform pg_temp.expect('that is no step', (select step_by::text from public.campaign_document_steps where document_id = v_doc), v_other::text);
  perform pg_temp.later(v_camp);

  -- A DM role with a character takes part like everyone else
  perform pg_temp.expect('player2 gives it to a DM with a character', pg_temp.try_as('player2', pg_temp.pass(v_camp, v_doc, v_text, 2, array[v_dm2])), 'ok');
  perform pg_temp.expect('who passes it on', pg_temp.try_as('dm3', pg_temp.pass(v_camp, v_doc, v_text, 2, array[v_player])), 'ok');
  -- A DM role takes it back: noted as their step
  perform pg_temp.expect('the DM takes it back', pg_temp.try_as('dm', pg_temp.save_paper(v_camp, v_doc, 'document', 'gm', 3, 3, array[v_player], array[]::uuid[])), 'ok');
  perform pg_temp.expect('that is the DM''s step', (select step_by::text from public.campaign_document_steps where document_id = v_doc), v_owner::text);
  perform pg_temp.expect('half taken back: a step waits', pg_temp.try_as('player', pg_temp.pass(v_camp, v_doc, v_text, 2, array[v_player])), '40001 handover_conflict');

  -- A letter of the player
  perform pg_temp.expect('a player writes the outside', pg_temp.try_as('player', pg_temp.save_paper(v_camp, v_letter, 'document', 'selected', 1, 1, null, array[v_player])), 'ok');
  perform pg_temp.expect('and the inside', pg_temp.try_as('player', pg_temp.save_paper(v_camp, v_letter_text, 'document_text', 'selected', 1, 1, null, array[v_player])), 'ok');
  perform pg_temp.later(v_camp);
  perform pg_temp.expect('a player stores a place alone', pg_temp.try_as('player', pg_temp.save_doc(v_camp, gen_random_uuid(), 'document_place', 'selected', 1, 1, array[v_player])), '42501');
  perform pg_temp.expect('a place for all', pg_temp.try_as('dm', pg_temp.save_doc(v_camp, gen_random_uuid(), 'document_place', 'party', 1, 1, array[]::uuid[])), '23514');
  perform pg_temp.expect('the writer takes it from the DM roles', pg_temp.try_as('player', format('delete from public.campaign_content_key_grants where content_id = %L and recipient_kind = ''campaign_gm''', v_letter)), 'nothing');
  insert into public.campaign_content_key_grants (content_id, campaign_id, key_version, recipient_kind, recipient_id, campaign_key_version, wrapped_key) values (v_letter, v_camp, 2, 'campaign_gm', v_camp, 1, '\x00');
  perform pg_temp.expect('saving clears an interrupted re-key', pg_temp.try_as('player', pg_temp.save_paper(v_camp, v_letter, 'document', 'selected', 1, 2, array[v_player], null)), 'ok');
  perform pg_temp.expect('nothing of it is left', (select count(*)::text from public.campaign_content_key_grants where content_id = v_letter and key_version = 2), '0');
  perform pg_temp.later(v_camp);
  delete from public.campaign_content_key_grants where content_id = v_letter and recipient_kind = 'campaign_gm';
  perform pg_temp.expect('no step without the DM key', pg_temp.try_as('player', pg_temp.pass(v_camp, v_letter, v_letter_text, 1, array[v_other])), '23514 grants_missing');
  insert into public.campaign_content_key_grants (content_id, campaign_id, key_version, recipient_kind, recipient_id, campaign_key_version, wrapped_key) values (v_letter, v_camp, 1, 'campaign_gm', v_camp, 1, '\x00');

  update public.campaigns set is_archived = true where id = v_camp;
  perform pg_temp.expect('an archived campaign', pg_temp.try_as('player', pg_temp.pass(v_camp, v_letter, v_letter_text, 1, array[v_other])), '23514 campaign_inactive');
  update public.campaigns set is_archived = false, modules = coalesce(modules, '{}') || '{"handouts": false}' where id = v_camp;
  perform pg_temp.expect('the module is off', pg_temp.try_as('player', pg_temp.pass(v_camp, v_letter, v_letter_text, 1, array[v_other])), '42501');
  update public.campaigns set modules = modules || '{"handouts": true}' where id = v_camp;

  perform pg_temp.expect('the player gives the letter', pg_temp.try_as('player', pg_temp.pass(v_camp, v_letter, v_letter_text, 1, array[v_other])), 'ok');
  perform pg_temp.expect('and gets it back', pg_temp.try_as('player2', pg_temp.pass(v_camp, v_letter, v_letter_text, 1, array[v_player])), 'ok');
  perform pg_temp.expect('the writer can''t change it any more', pg_temp.try_as('player', pg_temp.save_paper(v_camp, v_letter, 'document', 'selected', 1, 3, array[v_player], null)), '42501');
  perform pg_temp.expect('nor through the older function', pg_temp.try_as('player', pg_temp.save_doc(v_camp, v_letter, 'document', 'selected', 1, 3, null)), '42501');
  perform pg_temp.expect('nor seal it', pg_temp.try_as('player', format('select public.seal_campaign_document(%L, %L)', v_camp, v_letter_text)), '42501');
  perform pg_temp.expect('nor delete it', pg_temp.try_as('player', format('delete from public.campaign_content where id = %L', v_letter)), 'nothing');
  perform pg_temp.expect('but pass it on', pg_temp.try_as('player', pg_temp.pass(v_camp, v_letter, v_letter_text, 1, array[v_other])), 'ok');
  perform pg_temp.expect('or burn it', pg_temp.try_as('player2', pg_temp.pass(v_camp, v_letter, v_letter_text, 1, array[]::uuid[])), 'ok');
  perform pg_temp.expect('nobody holds it', pg_temp.holders(v_letter) || pg_temp.holders(v_letter_text), '');
  perform pg_temp.expect('a DM role still reads it', pg_temp.try_as('dm', format('select 1 from public.campaign_content where id = %L', v_letter)), 'ok');

  -- A receiver who leaves takes the grant along, not the mark
  v_letter := gen_random_uuid();
  delete from realtime.messages;
  perform pg_temp.expect('another letter', pg_temp.try_as('player', pg_temp.save_paper(v_camp, v_letter, 'document', 'selected', 1, 1, null, array[v_player, v_other])), 'ok');
  perform pg_temp.expect('its receiver hears of it at once', (select count(*)::text from realtime.messages where topic = 'user:' || v_other), '2');
  perform pg_temp.later(v_camp);

  -- Secret passages: only the own keys, only passages
  perform pg_temp.expect('a passage for both', pg_temp.try_as('dm', pg_temp.save_doc(v_camp, v_passage, 'text_fragment', 'selected', 1, 1, array[v_player, v_other])), 'ok');
  perform pg_temp.expect('a stranger drops keys', pg_temp.try_as('stranger', format('select public.drop_own_passages(%L, array[%L]::uuid[])', v_camp, v_passage)), '42501');
  perform pg_temp.expect('player2 drops the own keys', pg_temp.try_as('player2', format('select public.drop_own_passages(%L, array[%L, %L]::uuid[])', v_camp, v_passage, v_letter)), 'ok');
  for i in 1..19 loop
    perform pg_temp.expect('drop ' || i, pg_temp.try_as('player2', format('select public.drop_own_passages(%L, array[]::uuid[])', v_camp)), 'ok');
  end loop;
  perform pg_temp.expect('too many of them', pg_temp.try_as('player2', format('select public.drop_own_passages(%L, array[]::uuid[])', v_camp)), 'PT429 document_steps');
  perform pg_temp.expect('player keeps the key of the passage', pg_temp.holders(v_passage), 'player');
  perform pg_temp.expect('nothing but passages', pg_temp.holders(v_letter), 'player,player2');

  delete from public.campaign_members where campaign_id = v_camp and user_id = v_other;
  perform pg_temp.expect('only the writer is left', pg_temp.holders(v_letter), 'player');
  perform pg_temp.expect('the letter stays as it was given', pg_temp.try_as('player', pg_temp.save_paper(v_camp, v_letter, 'document', 'selected', 1, 2, array[v_player], null)), '42501');

  -- Other content is still announced to all
  delete from realtime.messages;
  perform pg_temp.expect('an outline of the DM', pg_temp.try_as('dm', pg_temp.save_doc(v_camp, gen_random_uuid(), 'plan_entry', 'gm', 1, 1, array[]::uuid[])), 'ok');
  perform pg_temp.expect('that goes to the campaign', (select count(*)::text from realtime.messages where topic = 'campaign:' || v_camp), '1');

  -- Between two own characters: the holder stays the same. Twenty steps a minute.
  v_doc := gen_random_uuid();
  v_text := gen_random_uuid();
  perform pg_temp.expect('a paper', pg_temp.try_as('player', pg_temp.save_paper(v_camp, v_doc, 'document', 'selected', 1, 1, null, array[v_player])), 'ok');
  perform pg_temp.expect('its inside', pg_temp.try_as('player', pg_temp.save_paper(v_camp, v_text, 'document_text', 'selected', 1, 1, null, array[v_player])), 'ok');
  update private.document_step_counts set steps = 0, since = now() where campaign_id = v_camp and user_id = v_player;
  for i in 1..20 loop
    perform pg_temp.expect('step ' || i, pg_temp.try_as('player', pg_temp.pass(v_camp, v_doc, v_text, 1, array[v_player])), 'ok');
  end loop;
  perform pg_temp.expect('too many steps', pg_temp.try_as('player', pg_temp.pass(v_camp, v_doc, v_text, 1, array[v_player])), 'PT429 document_steps');
  update private.document_step_counts set since = now() - interval '61 seconds' where campaign_id = v_camp and user_id = v_player;
  perform pg_temp.expect('a minute later', pg_temp.try_as('player', pg_temp.pass(v_camp, v_doc, v_text, 1, array[v_player])), 'ok');

  -- The document takes its records along; the account that is gone leaves no name
  delete from public.campaign_content where id = v_doc;
  perform pg_temp.expect('no step outlives its document', (select count(*)::text from public.campaign_document_steps where document_id = v_doc), '0');
  raise notice 'Passing documents on holds.';

  -- Papers on the table of a trade (20261225120000)
  declare
    v_a uuid; v_b uuid; v_trade uuid; v_dist uuid; v_ids uuid[]; v_sql text; v_paper uuid := gen_random_uuid(); v_entries jsonb; v_lab jsonb; v_step jsonb; v_pl uuid;
  begin
    insert into public.campaign_members (campaign_id, user_id, role) values (v_camp, v_player, 'player'), (v_camp, v_other, 'player') on conflict do nothing;
    insert into public.characters (owner_id, campaign_id) values (v_player, v_camp) returning id into v_a;
    insert into public.characters (owner_id, campaign_id) values (v_other, v_camp) returning id into v_b;
    create function pg_temp.pair(a uuid, b uuid) returns jsonb language sql as $f$
      select jsonb_agg(jsonb_build_object('characterId', c, 'ownerWrappedKey', encode(decode(repeat('00',1181),'hex'),'base64'), 'dmKeyVersion', 1, 'dmWrappedKey', encode(decode(repeat('00',1181),'hex'),'base64'), 'iv', encode(decode(repeat('00',12),'hex'),'base64'), 'ciphertext', encode(decode(repeat('00',1024),'hex'),'base64'), 'signature', encode(decode(repeat('00',3500),'hex'),'base64'))) from unnest(array[a,b]) c $f$;
    create function pg_temp.lab(p uuid, d uuid, t uuid) returns jsonb language sql as $f$
      select jsonb_build_array(jsonb_build_object('id', p, 'documentId', d, 'textId', t, 'iv', encode(decode(repeat('00',12),'hex'),'base64'), 'ciphertext', encode(decode(repeat('00',1024),'hex'),'base64'), 'signature', 'AAAA', 'fromWrappedKey', 'AAAA', 'toWrappedKey', 'AAAA', 'dmWrappedKey', 'AAAA', 'dmKeyVersion', 1)) $f$;
    create function pg_temp.steps(p_camp uuid, p uuid, d uuid, t uuid, r uuid[]) returns jsonb language plpgsql as $f$
    declare pl uuid := gen_random_uuid(); k integer; begin
      select key_version into k from public.campaign_content where id = d;
      return jsonb_build_array(jsonb_build_object('paperId', p, 'documentRevision', (select revision from public.campaign_content where id = d), 'sealed', exists (select 1 from public.campaign_document_seals where text_id = t and broken_at is null), 'step', jsonb_build_object('documentId', d, 'documentKeyVersion', k, 'textId', t, 'textKeyVersion', k, 'placeId', pl, 'iv', encode(decode(repeat('00',12),'hex'),'base64'), 'ciphertext', encode(decode(repeat('00',1024),'hex'),'base64'), 'signature', 'AAAA', 'receivers', to_jsonb(r), 'grants',
        jsonb_build_array(jsonb_build_object('contentId', pl, 'recipientKind', 'campaign_gm', 'recipientId', p_camp, 'campaignKeyVersion', 1, 'wrappedKey', 'AAAA'))
        || coalesce((select jsonb_agg(jsonb_build_object('contentId', c, 'recipientKind', 'user', 'recipientId', u, 'wrappedKey', 'AAAA')) from unnest(r) u cross join unnest(array[d, t, pl]) c), '[]')))); end $f$;
    v_entries := pg_temp.pair(v_a, v_b);
    v_doc := gen_random_uuid(); v_text := gen_random_uuid();
    update private.document_step_counts set since = now() - interval '61 seconds' where campaign_id = v_camp;
    perform pg_temp.expect('an inside', pg_temp.try_as('player', pg_temp.save_paper(v_camp, v_text, 'document_text', 'selected', 1, 1, null, array[v_player])), 'ok');
    perform pg_temp.expect('an outside', pg_temp.try_as('player', pg_temp.save_paper(v_camp, v_doc, 'document', 'selected', 1, 1, null, array[v_player], v_text)), 'ok');

    perform pg_temp.expect('a paper somebody else holds', pg_temp.try_as('player2', format('select public.open_character_trade(%L,%L,%L,%L,%L)', v_camp, v_b, v_a, v_entries, pg_temp.lab(v_paper, v_doc, v_text))), '40001 handover_conflict');
    perform pg_temp.expect('the call of the release before', pg_temp.try_as('player', format('select public.open_character_trade(p_campaign_id => %L, p_from => %L, p_to => %L, p_entries => %L)', v_camp, v_a, v_b, v_entries)), 'ok');
    perform pg_temp.expect('open with a paper', pg_temp.try_as('player', format('select public.open_character_trade(%L,%L,%L,%L,%L)', v_camp, v_a, v_b, v_entries, pg_temp.lab(v_paper, v_doc, v_text))), 'ok');
    select t.id, t.distribution_id into v_trade, v_dist from public.campaign_trades t join private.trade_papers p on p.trade_id = t.id;
    perform pg_temp.expect('nobody new reads it', pg_temp.holders(v_doc), 'player');
    perform pg_temp.expect('a second table', pg_temp.try_as('player', format('select public.open_character_trade(%L,%L,%L,%L,%L)', v_camp, v_a, v_b, v_entries, pg_temp.lab(gen_random_uuid(), v_doc, v_text))), '23505 paper_on_table');
    v_sql := 'select 1 from public.campaign_trade_papers(%L, %L) where document_id is %s null';
    perform pg_temp.expect('the giver sees which', pg_temp.try_as('player', format(v_sql, v_camp, v_a, 'not')), 'ok');
    perform pg_temp.expect('the other side sees a paper', pg_temp.try_as('player2', format(v_sql, v_camp, v_b, '')), 'ok');
    perform pg_temp.expect('but not which', pg_temp.try_as('player2', format(v_sql, v_camp, v_b, 'not')), 'nothing');
    perform pg_temp.expect('a guest sees nothing', pg_temp.try_as('guest', format('select 1 from public.campaign_trade_papers(%L, %L)', v_camp, v_a)), 'nothing');
    perform pg_temp.expect('the table itself is closed', left(pg_temp.try_as('player2', 'select 1 from private.trade_papers'), 5), '42501');
    perform pg_temp.expect('passing it on meanwhile', pg_temp.try_as('player', pg_temp.pass(v_camp, v_doc, v_text, 1, array[v_other])), '23505 paper_on_table');

    -- The other side changes its offer: the paper stays, nobody has confirmed
    perform pg_temp.expect('player2 revises', pg_temp.try_as('player2', format('select public.revise_character_trade(%L,%L,%L)', v_trade, v_dist, v_entries)), 'ok');
    select distribution_id into v_dist from public.campaign_trades where id = v_trade;
    perform pg_temp.expect('the paper stays', (select count(*)::text from private.trade_papers), '1');
    perform pg_temp.expect('player confirms', pg_temp.try_as('player', format('select public.confirm_character_trade(%L,%L,true)', v_trade, v_dist)), 'ok');
    perform pg_temp.expect('player2 confirms', pg_temp.try_as('player2', format('select public.confirm_character_trade(%L,%L,true)', v_trade, v_dist)), 'ok');
    perform pg_temp.expect('it waits', (select string_agg(distinct check_state, ',') from public.campaign_inventory_entries where distribution_id = v_dist), 'waiting');
    perform pg_temp.expect('still with the giver', pg_temp.holders(v_doc), 'player');
    perform pg_temp.expect('a player checks', pg_temp.try_as('player2', format('select public.check_inventory_transfer(%L,true,%L)', v_dist, pg_temp.steps(v_camp, v_paper, v_doc, v_text, array[v_other]))), '42501');
    perform pg_temp.expect('a DM page without the paper', pg_temp.try_as('dm', format('select public.check_inventory_transfer(%L,true)', v_dist)), '40001 trade_papers');
    perform pg_temp.expect('to somebody else', pg_temp.try_as('dm', format('select public.check_inventory_transfer(%L,true,%L)', v_dist, pg_temp.steps(v_camp, v_paper, v_doc, v_text, array[v_owner]))), '40001 trade_papers');
    perform pg_temp.expect('nothing was booked', (select string_agg(distinct check_state, ',') from public.campaign_inventory_entries where distribution_id = v_dist), 'waiting');
    -- What the page compared has to be true still: the outside and the seal
    v_step := pg_temp.steps(v_camp, v_paper, v_doc, v_text, array[v_other]);
    v_sql := 'select public.check_inventory_transfer(%L,true,%L)';
    perform pg_temp.expect('without the outside it compared', pg_temp.try_as('dm', format(v_sql, v_dist, v_step #- '{0,documentRevision}')), '40001 trade_papers');
    perform pg_temp.expect('without the seal it compared', pg_temp.try_as('dm', format(v_sql, v_dist, v_step #- '{0,sealed}')), '40001 trade_papers');
    perform pg_temp.later(v_camp);
    perform pg_temp.expect('a DM role changes the outside', pg_temp.try_as('dm', pg_temp.save_paper(v_camp, v_doc, 'document', 'selected', 1, 2, array[v_player], null, v_text)), 'ok');
    perform pg_temp.expect('another outside than compared', pg_temp.try_as('dm', format(v_sql, v_dist, v_step)), '40001 trade_papers');
    v_step := pg_temp.steps(v_camp, v_paper, v_doc, v_text, array[v_other]);
    perform pg_temp.expect('a DM role seals it', pg_temp.try_as('dm', format('select public.seal_campaign_document(%L, %L)', v_camp, v_text)), 'ok');
    perform pg_temp.expect('a seal nobody compared', pg_temp.try_as('dm', format(v_sql, v_dist, v_step)), '40001 trade_papers');
    v_step := pg_temp.steps(v_camp, v_paper, v_doc, v_text, array[v_other]);
    perform pg_temp.expect('the giver breaks the seal', pg_temp.try_as('player', format('select * from public.break_campaign_document_seal(%L, %L)', v_camp, v_text)), 'ok');
    perform pg_temp.expect('a seal that is broken by now', pg_temp.try_as('dm', format(v_sql, v_dist, v_step)), '40001 trade_papers');
    perform pg_temp.expect('nothing was booked by any of them', (select string_agg(distinct check_state, ',') from public.campaign_inventory_entries where distribution_id = v_dist), 'waiting');
    delete from realtime.messages;
    perform pg_temp.expect('the DM page hands it over', pg_temp.try_as('dm', format('select public.check_inventory_transfer(%L,true,%L)', v_dist, pg_temp.steps(v_camp, v_paper, v_doc, v_text, array[v_other]))), 'ok');
    perform pg_temp.expect('player2 reads both rows', pg_temp.try_as('player2', format('select 1 from public.campaign_content having count(*) filter (where id in (%L, %L)) = 2', v_doc, v_text)), 'ok');
    perform pg_temp.expect('player no longer', pg_temp.try_as('player', format('select 1 from public.campaign_content where id in (%L, %L)', v_doc, v_text)), 'nothing');
    perform pg_temp.expect('the giver has no say about its seal any more', pg_temp.try_as('player', format('select * from public.break_campaign_document_seal(%L, %L)', v_camp, v_text)), '42501');
    perform pg_temp.expect('player2 has it', pg_temp.holders(v_doc) || pg_temp.holders(v_text), 'player2player2');
    perform pg_temp.expect('given by', (select u.name from public.campaign_document_steps s join t_users u on u.id = s.step_by where s.document_id = v_doc), 'player');
    perform pg_temp.expect('confirmed', (select string_agg(distinct check_state, ',') from public.campaign_inventory_entries where distribution_id = v_dist), 'confirmed');
    perform pg_temp.expect('the table is empty', (select count(*)::text from private.trade_papers), '0');
    perform pg_temp.expect('no word of documents to all', (select count(*)::text from realtime.messages where topic = 'campaign:' || v_camp and payload ->> 'table' in ('campaign_content', 'campaign_document_steps', 'trade_papers')), '0');

    -- Back again, and the document vanishes before the check: the trade never goes on without it
    v_paper := gen_random_uuid();
    perform pg_temp.expect('player2 offers it', pg_temp.try_as('player2', format('select public.open_character_trade(%L,%L,%L,%L,%L)', v_camp, v_b, v_a, v_entries, pg_temp.lab(v_paper, v_doc, v_text))), 'ok');
    select t.id, t.distribution_id into v_trade, v_dist from public.campaign_trades t join private.trade_papers p on p.trade_id = t.id;
    perform pg_temp.try_as('player', format('select public.confirm_character_trade(%L,%L,true)', v_trade, v_dist)), pg_temp.try_as('player2', format('select public.confirm_character_trade(%L,%L,true)', v_trade, v_dist));
    v_step := pg_temp.steps(v_camp, v_paper, v_doc, v_text, array[v_player]);
    delete from public.campaign_content where id = v_doc;
    perform pg_temp.expect('gone', pg_temp.try_as('dm', format('select public.check_inventory_transfer(%L,true,%L)', v_dist, v_step)), '40001 trade_papers');
    perform pg_temp.expect('the DM page declines', pg_temp.try_as('dm', format('select public.check_inventory_transfer(%L,false)', v_dist)), 'ok');
    perform pg_temp.expect('the goods go back', (select string_agg(distinct status, ',') from public.campaign_inventory_entries where distribution_id = v_dist), 'declined');
    -- A paper the player wrote: its words stay while it lies on a table
    declare v_own uuid := gen_random_uuid(); v_own_text uuid := gen_random_uuid(); v_save text; v_save_text text; begin
      perform pg_temp.expect('own inside', pg_temp.try_as('player', pg_temp.save_paper(v_camp, v_own_text, 'document_text', 'selected', 1, 1, null, array[v_player])), 'ok');
      perform pg_temp.expect('own outside', pg_temp.try_as('player', pg_temp.save_paper(v_camp, v_own, 'document', 'selected', 1, 1, null, array[v_player], v_own_text)), 'ok');
      perform pg_temp.later(v_camp);
      v_save_text := replace(pg_temp.save_paper(v_camp, v_own_text, 'document_text', 'selected', 1, 2, array[v_player], null), 'repeat(''00'', 1024)', 'repeat(''11'', 1024)');
      v_save := replace(pg_temp.save_paper(v_camp, v_own, 'document', 'selected', 1, 2, array[v_player], null, v_own_text), 'repeat(''00'', 1024)', 'repeat(''11'', 1024)');
      perform pg_temp.expect('on the table', pg_temp.try_as('player', format('select public.open_character_trade(%L,%L,%L,%L,%L)', v_camp, v_a, v_b, v_entries, pg_temp.lab(gen_random_uuid(), v_own, v_own_text))), 'ok');
      perform pg_temp.expect('changing the inside', pg_temp.try_as('player', v_save_text), '23505 paper_on_table');
      perform pg_temp.expect('changing the outside', pg_temp.try_as('player', v_save), '23505 paper_on_table');
      select t.id, t.distribution_id into v_trade, v_dist from public.campaign_trades t join private.trade_papers p on p.trade_id = t.id;
      perform pg_temp.expect('taken back', pg_temp.try_as('player', format('select public.revise_character_trade(%L,%L,%L,''[]'')', v_trade, v_dist, v_entries)), 'ok');
      perform pg_temp.expect('changing the inside again', pg_temp.try_as('player', v_save_text), 'ok');
      perform pg_temp.expect('changing the outside again', pg_temp.try_as('player', v_save), 'ok');
      select distribution_id into v_dist from public.campaign_trades where id = v_trade;
      perform pg_temp.expect('back on the table', pg_temp.try_as('player', format('select public.revise_character_trade(%L,%L,%L,%L)', v_trade, v_dist, v_entries, pg_temp.lab(gen_random_uuid(), v_own, v_own_text))), 'ok');
      perform pg_temp.later(v_camp);
      perform pg_temp.expect('a DM role may', pg_temp.try_as('dm', pg_temp.save_paper(v_camp, v_own_text, 'document_text', 'selected', 1, 3, array[v_player], null)), 'ok');
    end;
    -- A trade that ends because a character leaves gives its papers back
    v_paper := gen_random_uuid();
    v_doc := gen_random_uuid(); v_text := gen_random_uuid();
    perform pg_temp.expect('another inside', pg_temp.try_as('player', pg_temp.save_paper(v_camp, v_text, 'document_text', 'selected', 1, 1, null, array[v_player])), 'ok');
    perform pg_temp.expect('another outside', pg_temp.try_as('player', pg_temp.save_paper(v_camp, v_doc, 'document', 'selected', 1, 1, null, array[v_player], v_text)), 'ok');
    perform pg_temp.expect('it lies on a table', pg_temp.try_as('player', format('select public.open_character_trade(%L,%L,%L,%L,%L)', v_camp, v_a, v_b, v_entries, pg_temp.lab(v_paper, v_doc, v_text))), 'ok');
    select t.id, t.distribution_id into v_trade, v_dist from public.campaign_trades t join private.trade_papers p on p.trade_id = t.id where p.id = v_paper;
    perform pg_temp.expect('ended', pg_temp.try_as('player2', format('select public.cancel_character_trade(%L)', v_trade)), 'ok');
    perform pg_temp.expect('off the table', (select count(*)::text from private.trade_papers where id = v_paper), '0');
    v_paper := gen_random_uuid();
    perform pg_temp.expect('on a table again', pg_temp.try_as('player', format('select public.open_character_trade(%L,%L,%L,%L,%L)', v_camp, v_a, v_b, v_entries, pg_temp.lab(v_paper, v_doc, v_text))), 'ok');
    update public.characters set campaign_id = null where id = v_b;
    perform pg_temp.expect('off the table when the other side leaves', (select count(*)::text from private.trade_papers where id = v_paper), '0');
    -- Between both words and the check: goods and paper stay where they are
    update public.characters set campaign_id = v_camp, rekey_required = false where id = v_b;
    v_paper := gen_random_uuid();
    perform pg_temp.expect('a third time', pg_temp.try_as('player', format('select public.open_character_trade(%L,%L,%L,%L,%L)', v_camp, v_a, v_b, v_entries, pg_temp.lab(v_paper, v_doc, v_text))), 'ok');
    select t.id, t.distribution_id into v_trade, v_dist from public.campaign_trades t join private.trade_papers p on p.trade_id = t.id where p.id = v_paper;
    perform pg_temp.expect('one word', pg_temp.try_as('player', format('select public.confirm_character_trade(%L,%L,true)', v_trade, v_dist)), 'ok');
    perform pg_temp.expect('the other', pg_temp.try_as('player2', format('select public.confirm_character_trade(%L,%L,true)', v_trade, v_dist)), 'ok');
    update public.characters set campaign_id = null where id = v_b;
    perform pg_temp.expect('nothing for whoever left', pg_temp.try_as('dm', format('select public.check_inventory_transfer(%L,true,%L)', v_dist, pg_temp.steps(v_camp, v_paper, v_doc, v_text, array[v_other]))), '40001 trade_papers');
    perform pg_temp.expect('it goes back', pg_temp.try_as('dm', format('select public.check_inventory_transfer(%L,false)', v_dist)), 'ok');
    perform pg_temp.expect('still with its giver', pg_temp.holders(v_doc), 'player');
    -- The trade itself is gone, with its papers: a page that names them books nothing
    update public.characters set campaign_id = v_camp, rekey_required = false where id = v_b;
    v_paper := gen_random_uuid();
    perform pg_temp.expect('a fourth time', pg_temp.try_as('player', format('select public.open_character_trade(%L,%L,%L,%L,%L)', v_camp, v_a, v_b, v_entries, pg_temp.lab(v_paper, v_doc, v_text))), 'ok');
    select t.id, t.distribution_id into v_trade, v_dist from public.campaign_trades t join private.trade_papers p on p.trade_id = t.id where p.id = v_paper;
    perform pg_temp.expect('one word again', pg_temp.try_as('player', format('select public.confirm_character_trade(%L,%L,true)', v_trade, v_dist)), 'ok');
    perform pg_temp.expect('and the other', pg_temp.try_as('player2', format('select public.confirm_character_trade(%L,%L,true)', v_trade, v_dist)), 'ok');
    v_step := pg_temp.steps(v_camp, v_paper, v_doc, v_text, array[v_other]);
    delete from public.campaign_trades where id = v_trade;
    perform pg_temp.expect('no goods without the paper', pg_temp.try_as('dm', format('select public.check_inventory_transfer(%L,true,%L)', v_dist, v_step)), '40001 trade_papers');
    perform pg_temp.expect('they go back too', pg_temp.try_as('dm', format('select public.check_inventory_transfer(%L,false)', v_dist)), 'ok');
    -- The giver's character is deleted between both words and the check: a page that found no paper gives nothing away
    v_paper := gen_random_uuid();
    perform pg_temp.expect('a fifth time', pg_temp.try_as('player', format('select public.open_character_trade(%L,%L,%L,%L,%L)', v_camp, v_a, v_b, v_entries, pg_temp.lab(v_paper, v_doc, v_text))), 'ok');
    select t.id, t.distribution_id into v_trade, v_dist from public.campaign_trades t join private.trade_papers p on p.trade_id = t.id where p.id = v_paper;
    perform pg_temp.expect('the giver agrees', pg_temp.try_as('player', format('select public.confirm_character_trade(%L,%L,true)', v_trade, v_dist)), 'ok');
    perform pg_temp.expect('the receiver agrees', pg_temp.try_as('player2', format('select public.confirm_character_trade(%L,%L,true)', v_trade, v_dist)), 'ok');
    delete from public.characters where id = v_a;
    perform pg_temp.expect('goods of a side that is gone', pg_temp.try_as('dm', format('select public.check_inventory_transfer(%L,true)', v_dist)), '40001 transfer_side_gone');
    perform pg_temp.expect('declining still works', pg_temp.try_as('dm', format('select public.check_inventory_transfer(%L,false)', v_dist)), 'ok');
    perform pg_temp.expect('the paper stays with its giver', pg_temp.holders(v_doc), 'player');
    -- What nobody else could read afterwards, and what an NPC would carry, is not laid down
    v_doc := gen_random_uuid(); v_text := gen_random_uuid();
    perform pg_temp.expect('a DM inside', pg_temp.try_as('dm', pg_temp.save_paper(v_camp, v_text, 'document_text', 'gm', 1, 1, null, array[]::uuid[])), 'ok');
    perform pg_temp.expect('a DM outside', pg_temp.try_as('dm', pg_temp.save_paper(v_camp, v_doc, 'document', 'gm', 1, 1, null, array[]::uuid[], v_text)), 'ok');
    insert into public.characters (owner_id, campaign_id) values (pg_temp.uid('dm'), v_camp) returning id into v_a;
    v_entries := pg_temp.pair(v_a, v_b);
    perform pg_temp.expect('a paper only DM roles read', pg_temp.try_as('dm', format('select public.open_character_trade(%L,%L,%L,%L,%L)', v_camp, v_a, v_b, v_entries, pg_temp.lab(gen_random_uuid(), v_doc, v_text))), '40001 handover_conflict');
    update public.characters set kind = 'npc' where id = v_a;
    perform pg_temp.expect('a paper of an NPC', pg_temp.try_as('dm', format('select public.open_character_trade(%L,%L,%L,%L,%L)', v_camp, v_a, v_b, v_entries, pg_temp.lab(gen_random_uuid(), v_doc, v_text))), '22023 papers');
    perform pg_temp.expect('six papers', pg_temp.try_as('dm', format('select public.open_character_trade(%L,%L,%L,%L,%L)', v_camp, v_a, v_b, v_entries, (select jsonb_agg('{}'::jsonb) from generate_series(1, 6)))), '22023');
    raise notice 'Papers move with a trade or not at all.';
  end;
  delete from public.campaigns where id = v_camp;
end
$test$;

-- Reading a paper without a seal in a shop (plan 07): the copy goes to those who see the shop, and it goes away by itself
do $test$
declare
  v_owner uuid := pg_temp.uid('dm');
  v_player uuid := pg_temp.uid('player');
  v_other uuid := pg_temp.uid('player2');
  v_camp uuid;
  v_shop uuid := gen_random_uuid();
  v_doc uuid := gen_random_uuid();
  v_text uuid := gen_random_uuid();
  v_paper uuid;
  v_picture uuid;
  v_read text := 'select 1 from public.campaign_content where id = %L';
  v_key text := 'select 1 from public.campaign_content_key_grants where content_id = %L';
  v_what text;
  v_name text;
begin
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
  select v_owner, 'Shelf test', 1, c.campaign_key_check, 1, c.dm_key_check, c.dm_public_key_x25519, c.dm_public_key_mlkem
    from public.campaigns c where c.campaign_key_version > 0 and c.owner_id in (select id from t_users) limit 1
  returning id into strict v_camp;
  insert into public.campaign_members (campaign_id, user_id, role) values
    (v_camp, v_owner, 'dm'), (v_camp, v_player, 'player'), (v_camp, v_other, 'player'), (v_camp, pg_temp.uid('guest'), 'guest')
    on conflict do nothing;
  create function pg_temp.known(p_id uuid, p_less integer default 0) returns jsonb language sql as $f$
    select jsonb_build_object('id', p_id, 'revision', (select c.revision - p_less from public.campaign_content c where c.id = p_id))
  $f$;
  create function pg_temp.shelf_row(p_camp uuid, p_id uuid, p_visibility text, p_users uuid[]) returns jsonb language sql as $f$
    select jsonb_build_object('id', p_id, 'kind', 'shop_paper', 'visibility', p_visibility, 'keyVersion', 1, 'revision', 1,
      'iv', encode(decode(repeat('00', 12), 'hex'), 'base64'), 'ciphertext', encode(decode(repeat('00', 1024), 'hex'), 'base64'), 'signature', encode(decode(repeat('00', 3500), 'hex'), 'base64'),
      'grants', jsonb_build_array(jsonb_build_object('recipientKind', 'campaign_gm', 'recipientId', p_camp, 'campaignKeyVersion', 1, 'wrappedKey', 'AAAA'))
        || coalesce((select jsonb_agg(jsonb_build_object('recipientKind', 'user', 'recipientId', u, 'wrappedKey', 'AAAA')) from unnest(p_users) u), '[]'))
  $f$;
  create function pg_temp.lay_out(p_camp uuid, p_shop jsonb, p_doc jsonb, p_text jsonb, p_rows jsonb) returns text language sql as $f$
    select format('select public.save_shop_paper(%L, %L, %L, %L, %L)', p_camp, p_shop, p_doc, p_text, p_rows)
  $f$;

  -- The shop is open to one player
  perform pg_temp.expect('the DM opens a shop', pg_temp.try_as('dm', pg_temp.save_doc(v_camp, v_shop, 'shop', 'selected', 1, 1, array[v_player])), 'ok');
  perform pg_temp.expect('the DM writes the outside', pg_temp.try_as('dm', pg_temp.save_paper(v_camp, v_doc, 'document', 'gm', 1, 1, null, array[]::uuid[])), 'ok');
  perform pg_temp.expect('the DM writes the inside', pg_temp.try_as('dm', pg_temp.save_paper(v_camp, v_text, 'document_text', 'gm', 1, 1, null, array[]::uuid[])), 'ok');

  -- Who may store one, and only as the shop and the document are now
  v_paper := gen_random_uuid();
  foreach v_name in array array['player', 'player2', 'guest', 'stranger'] loop
    perform pg_temp.expect(v_name || ' lays a paper out', left(pg_temp.try_as(v_name, pg_temp.lay_out(v_camp, pg_temp.known(v_shop), pg_temp.known(v_doc), pg_temp.known(v_text), jsonb_build_array(pg_temp.shelf_row(v_camp, v_paper, 'selected', array[v_player])))), 5), '42501');
    perform pg_temp.expect(v_name || ' stores one alone', left(pg_temp.try_as(v_name, pg_temp.save_doc(v_camp, gen_random_uuid(), 'shop_paper', 'selected', 1, 1, array[pg_temp.uid(v_name)])), 5), case v_name when 'stranger' then '23503' else '42501' end);
  end loop;
  perform pg_temp.expect('an old shop', pg_temp.try_as('dm', pg_temp.lay_out(v_camp, pg_temp.known(v_shop, 1), pg_temp.known(v_doc), pg_temp.known(v_text), jsonb_build_array(pg_temp.shelf_row(v_camp, v_paper, 'selected', array[v_player])))), '40001 paper_changed');
  perform pg_temp.expect('an old outside', pg_temp.try_as('dm', pg_temp.lay_out(v_camp, pg_temp.known(v_shop), pg_temp.known(v_doc, 1), pg_temp.known(v_text), jsonb_build_array(pg_temp.shelf_row(v_camp, v_paper, 'selected', array[v_player])))), '40001 paper_changed');
  perform pg_temp.expect('an old inside', pg_temp.try_as('dm', pg_temp.lay_out(v_camp, pg_temp.known(v_shop), pg_temp.known(v_doc), pg_temp.known(v_text, 1), jsonb_build_array(pg_temp.shelf_row(v_camp, v_paper, 'selected', array[v_player])))), '40001 paper_changed');
  perform pg_temp.expect('the parts swapped', pg_temp.try_as('dm', pg_temp.lay_out(v_camp, pg_temp.known(v_shop), pg_temp.known(v_text), pg_temp.known(v_doc), jsonb_build_array(pg_temp.shelf_row(v_camp, v_paper, 'selected', array[v_player])))), '40001 paper_changed');
  perform pg_temp.expect('for more than see the shop', pg_temp.try_as('dm', pg_temp.lay_out(v_camp, pg_temp.known(v_shop), pg_temp.known(v_doc), pg_temp.known(v_text), jsonb_build_array(pg_temp.shelf_row(v_camp, v_paper, 'selected', array[v_player, v_other])))), '40001 paper_changed');
  perform pg_temp.expect('for the whole campaign', pg_temp.try_as('dm', pg_temp.lay_out(v_camp, pg_temp.known(v_shop), pg_temp.known(v_doc), pg_temp.known(v_text), jsonb_build_array(pg_temp.shelf_row(v_camp, v_paper, 'party', array[]::uuid[])))), '40001 paper_changed');
  perform pg_temp.expect('nothing is left of them', (select count(*)::text from public.campaign_content where campaign_id = v_camp and kind = 'shop_paper'), '0');
  perform pg_temp.expect('DM seals the paper', pg_temp.try_as('dm', format('select public.seal_campaign_document(%L, %L)', v_camp, v_text)), 'ok');
  perform pg_temp.expect('a sealed paper', pg_temp.try_as('dm', pg_temp.lay_out(v_camp, pg_temp.known(v_shop), pg_temp.known(v_doc), pg_temp.known(v_text), jsonb_build_array(pg_temp.shelf_row(v_camp, v_paper, 'selected', array[v_player])))), '40001 paper_changed');
  delete from public.campaign_document_seals where text_id = v_text;

  -- Every way in which it ends, picture included
  foreach v_what in array array['taken off', 'outside changed', 'inside changed', 'given away', 'sealed', 'shop for others', 'member left', 'shop hidden', 'document deleted'] loop
    perform pg_temp.later(v_camp);
    v_paper := gen_random_uuid();
    v_picture := gen_random_uuid();
    perform pg_temp.expect('laid out before: ' || v_what, pg_temp.try_as('dm', pg_temp.lay_out(v_camp, pg_temp.known(v_shop), pg_temp.known(v_doc), pg_temp.known(v_text),
      jsonb_build_array(pg_temp.shelf_row(v_camp, v_paper, 'selected', array[v_player]), pg_temp.shelf_row(v_camp, v_picture, 'selected', array[v_player])))), 'ok');
    perform pg_temp.expect('the customer reads it', pg_temp.try_as('player', format(v_read, v_paper)), 'ok');
    perform pg_temp.expect('and its picture', pg_temp.try_as('player', format(v_read, v_picture)), 'ok');
    perform pg_temp.expect('never the document', pg_temp.try_as('player', format(v_read, v_doc)) || pg_temp.try_as('player', format(v_read, v_text)) || pg_temp.try_as('player', format(v_key, v_text)), 'nothingnothingnothing');
    foreach v_name in array array['player2', 'guest', 'stranger'] loop
      perform pg_temp.expect(v_name || ' reads it', pg_temp.try_as(v_name, format(v_read, v_paper)), 'nothing');
      perform pg_temp.expect(v_name || ' gets its key', pg_temp.try_as(v_name, format(v_key, v_paper)), 'nothing');
    end loop;
    perform pg_temp.expect('which document it is stays unsaid', left(pg_temp.try_as('player', 'select 1 from private.shop_papers'), 5), '42501');
    if v_what = 'taken off' then
      perform pg_temp.expect('a customer removes it', pg_temp.try_as('player', format('delete from public.campaign_content where id = %L', v_paper)), 'nothing');
      -- Something else in the shop is no reason to take it away
      perform pg_temp.later(v_camp);
      perform pg_temp.expect('the shelf changes', pg_temp.try_as('dm', pg_temp.save_doc(v_camp, v_shop, 'shop', 'selected', 1, (pg_temp.known(v_shop) ->> 'revision')::integer + 1, null)), 'ok');
      perform pg_temp.expect('it stays', pg_temp.try_as('player', format(v_read, v_paper)), 'ok');
      perform pg_temp.expect(v_what, pg_temp.try_as('dm', format('delete from public.campaign_content where id = %L', v_paper)), 'ok');
    elsif v_what = 'outside changed' then
      perform pg_temp.expect(v_what, pg_temp.try_as('dm', pg_temp.save_paper(v_camp, v_doc, 'document', 'gm', 1, (pg_temp.known(v_doc) ->> 'revision')::integer + 1, array[]::uuid[], null)), 'ok');
    elsif v_what = 'inside changed' then
      perform pg_temp.expect(v_what, pg_temp.try_as('dm', pg_temp.save_paper(v_camp, v_text, 'document_text', 'gm', 1, (pg_temp.known(v_text) ->> 'revision')::integer + 1, array[]::uuid[], null)), 'ok');
    elsif v_what = 'given away' then
      perform pg_temp.expect(v_what, pg_temp.try_as('dm', pg_temp.save_paper(v_camp, v_doc, 'document', 'selected', 2, (pg_temp.known(v_doc) ->> 'revision')::integer + 1, array[]::uuid[], array[v_other])), 'ok');
    elsif v_what = 'sealed' then
      perform pg_temp.expect(v_what, pg_temp.try_as('dm', format('select public.seal_campaign_document(%L, %L)', v_camp, v_text)), 'ok');
    elsif v_what = 'shop for others' then
      perform pg_temp.expect(v_what, pg_temp.try_as('dm', pg_temp.save_doc(v_camp, v_shop, 'shop', 'selected', 2, (pg_temp.known(v_shop) ->> 'revision')::integer + 1, array[v_player, v_other])), 'ok');
    elsif v_what = 'member left' then
      delete from public.campaign_members where campaign_id = v_camp and user_id = v_player;
    elsif v_what = 'shop hidden' then
      perform pg_temp.expect(v_what, pg_temp.try_as('dm', pg_temp.save_doc(v_camp, v_shop, 'shop', 'gm', 5, (pg_temp.known(v_shop) ->> 'revision')::integer + 1, array[]::uuid[])), 'ok');
    else
      perform pg_temp.expect(v_what, pg_temp.try_as('dm', format('delete from public.campaign_content where id = %L', v_doc)), 'ok');
    end if;
    perform pg_temp.expect('gone after: ' || v_what, (select count(*)::text from public.campaign_content where id in (v_paper, v_picture)), '0');
    perform pg_temp.expect('its keys too: ' || v_what, (select count(*)::text from public.campaign_content_key_grants where content_id in (v_paper, v_picture)), '0');

    -- As it was, for the next one
    perform pg_temp.later(v_camp);
    if v_what = 'given away' then
      perform pg_temp.expect('somebody has it', pg_temp.try_as('dm', pg_temp.lay_out(v_camp, pg_temp.known(v_shop), pg_temp.known(v_doc), pg_temp.known(v_text), jsonb_build_array(pg_temp.shelf_row(v_camp, gen_random_uuid(), 'selected', array[v_player])))), '40001 paper_changed');
      perform pg_temp.expect('taken back', pg_temp.try_as('dm', pg_temp.save_paper(v_camp, v_doc, 'document', 'gm', 3, (pg_temp.known(v_doc) ->> 'revision')::integer + 1, array[v_other], array[]::uuid[])), 'ok');
    elsif v_what = 'sealed' then
      delete from public.campaign_document_seals where text_id = v_text;
    elsif v_what in ('shop for others', 'member left') then
      if v_what = 'member left' then
        perform pg_temp.expect('not before the shop has new keys', pg_temp.try_as('dm', pg_temp.lay_out(v_camp, pg_temp.known(v_shop), pg_temp.known(v_doc), pg_temp.known(v_text), jsonb_build_array(pg_temp.shelf_row(v_camp, gen_random_uuid(), 'selected', array[]::uuid[])))), '40001 paper_changed');
        insert into public.campaign_members (campaign_id, user_id, role) values (v_camp, v_player, 'player');
      end if;
      perform pg_temp.expect('the shop for the player alone', pg_temp.try_as('dm', pg_temp.save_doc(v_camp, v_shop, 'shop', 'selected', case v_what when 'member left' then 4 else 3 end, (pg_temp.known(v_shop) ->> 'revision')::integer + 1, array[v_player])), 'ok');
    elsif v_what = 'shop hidden' then
      perform pg_temp.expect('nothing to read in a hidden shop', pg_temp.try_as('dm', pg_temp.lay_out(v_camp, pg_temp.known(v_shop), pg_temp.known(v_doc), pg_temp.known(v_text), jsonb_build_array(pg_temp.shelf_row(v_camp, gen_random_uuid(), 'gm', array[]::uuid[])))), '40001 paper_changed');
      perform pg_temp.expect('the shop opens again', pg_temp.try_as('dm', pg_temp.save_doc(v_camp, v_shop, 'shop', 'selected', 6, (pg_temp.known(v_shop) ->> 'revision')::integer + 1, array[v_player])), 'ok');
    end if;
  end loop;
  perform pg_temp.expect('no note stays behind', (select count(*)::text from private.shop_papers), '0');
  -- An account owns only so many campaigns
  delete from public.campaigns where id = v_camp;
  raise notice 'Papers without a seal are read by those who see the shop, as long as they lie there.';
end
$test$;

-- What is secretly behind text items (plan 06, phases 4 and 7) stays with DM roles
do $test$
declare
  v_owner uuid := pg_temp.uid('dm');
  v_camp uuid;
  v_logs bigint;
  v_insert text;
  v_row text;
begin
  insert into public.campaigns (owner_id, title) values (v_owner, 'Text notes test') returning id into v_camp;
  insert into public.campaign_members (campaign_id, user_id, role) values (v_camp, v_owner, 'dm'), (v_camp, pg_temp.uid('player'), 'player'), (v_camp, pg_temp.uid('guest'), 'guest')
    on conflict do nothing;
  select count(*) into v_logs from public.campaign_logs where campaign_id = v_camp;
  v_insert := $q$insert into public.campaign_content (id, campaign_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
    values (gen_random_uuid(), %L, %L, 'text_item_notes', %L, 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01')$q$;
  begin
    execute format(v_insert, v_camp, v_owner, 'party');
    raise exception 'Notes about text items are stored for the whole party';
  exception when check_violation then null;
  end;
  execute format(v_insert, v_camp, v_owner, 'gm');
  begin
    execute format(v_insert, v_camp, v_owner, 'gm');
    raise exception 'A campaign has two rows of notes about text items';
  exception when unique_violation then null;
  end;
  v_row := format($q$select id from public.campaign_content where campaign_id = %L and kind = 'text_item_notes'$q$, v_camp);
  perform pg_temp.expect('a DM reads the notes', pg_temp.try_as('dm', v_row), 'ok');
  perform pg_temp.expect('a player looks for the notes', pg_temp.try_as('player', v_row), 'nothing');
  perform pg_temp.expect('a guest looks for the notes', pg_temp.try_as('guest', v_row), 'nothing');
  perform pg_temp.expect('the log says nothing', (select count(*) - v_logs from public.campaign_logs where campaign_id = v_camp)::text, '0');
  raise notice 'Notes about text items stay with DM roles.';
end
$test$;

-- The table, its queue and pictures of scenes (plan 20261221_plan_next_stage/07b, step 1):
-- everyone reads the table, DM roles alone write all three and read the rest
do $test$
declare
  v_owner uuid := pg_temp.uid('dm');
  v_camp uuid;
  v_insert text;
  v_kind text;
  v_logs bigint;
  b32 bytea := decode(repeat('00', 32), 'hex');
begin
  -- An account owns only so many
  delete from public.campaigns where owner_id = v_owner and title = 'Text notes test';
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
    values (v_owner, 'Table test', 1, b32, 1, b32, repeat('A', 43) || '=', repeat('A', 1579) || '=') returning id into v_camp;
  insert into public.campaign_members (campaign_id, user_id, role) values (v_camp, v_owner, 'dm'), (v_camp, pg_temp.uid('player'), 'player'), (v_camp, pg_temp.uid('guest'), 'guest')
    on conflict do nothing;
  select count(*) into v_logs from public.campaign_logs where campaign_id = v_camp;
  v_insert := $q$insert into public.campaign_content (id, campaign_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
    values (gen_random_uuid(), %L, %L, %L, %L, 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01')$q$;
  foreach v_kind in array array['scene_picture', 'stage', 'stage_queue', 'picture_albums'] loop
    begin
      execute format(v_insert, v_camp, v_owner, v_kind, case v_kind when 'stage' then 'gm' else 'party' end);
      raise exception '% is stored with the wrong readers', v_kind;
    exception when check_violation then null;
    end;
    perform pg_temp.expect('a player writes ' || v_kind, pg_temp.try_as('player', format(v_insert, v_camp, pg_temp.uid('player'), v_kind, case v_kind when 'stage' then 'party' else 'gm' end)), '42501');
    perform pg_temp.expect('a DM writes ' || v_kind, pg_temp.try_as('dm', format(v_insert, v_camp, v_owner, v_kind, case v_kind when 'stage' then 'party' else 'gm' end)), 'ok');
    perform pg_temp.expect('a player reads ' || v_kind, pg_temp.try_as('player', format('select id from public.campaign_content where campaign_id = %L and kind = %L', v_camp, v_kind)), case v_kind when 'stage' then 'ok' else 'nothing' end);
    perform pg_temp.expect('a player deletes ' || v_kind, pg_temp.try_as('player', format('delete from public.campaign_content where campaign_id = %L and kind = %L', v_camp, v_kind)), 'nothing');
  end loop;
  foreach v_kind in array array['stage', 'stage_queue', 'picture_albums'] loop
    begin
      execute format(v_insert, v_camp, v_owner, v_kind, case v_kind when 'stage' then 'party' else 'gm' end);
      raise exception 'A campaign has two rows of %', v_kind;
    exception when unique_violation then null;
    end;
  end loop;
  perform pg_temp.expect('the log says nothing', (select count(*) - v_logs from public.campaign_logs where campaign_id = v_camp)::text, '0');
  delete from public.campaigns where id = v_camp;
  raise notice 'Pictures and the queue stay with DM roles, the table is for all.';
end
$test$;

-- Drawn maps (plan 20261224_plan_map_drawing.md, step 2): DM roles alone, only in their own campaign
do $test$
declare
  v_owner uuid := pg_temp.uid('dm');
  v_camp uuid;
  v_far uuid;
  v_drawing uuid := gen_random_uuid();
  v_far_drawing uuid := gen_random_uuid();
  v_map uuid := gen_random_uuid();
  v_far_map uuid := gen_random_uuid();
  v_note uuid := gen_random_uuid();
  v_head text := $q$insert into public.campaign_content (id, campaign_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
    values (%L, %L, %L, %L, %L, 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01')$q$;
  v_save text := 'select public.save_map_pieces(%L, %L)';
  v_tidy text := 'select public.tidy_map_files(%L, %s, %L, %L)';
  v_who text;
  v_what text;
  v_seen jsonb;
  v_bytes bigint;
  v_quiet text;
  v_small constant bigint := 1024 + 12;
begin
  -- One piece as the browser sends it
  create function pg_temp.piece(p_slot integer, p_revision integer, p_size integer default 1024) returns jsonb language sql as $f$
    select jsonb_build_object('slot', p_slot, 'revision', p_revision, 'iv', encode(decode(repeat('00', 12), 'hex'), 'base64'), 'ciphertext', translate(encode(decode(repeat('00', p_size), 'hex'), 'base64'), E'\n', ''))
  $f$;
  create function pg_temp.map_room(p_campaign uuid) returns bigint language sql as $f$
    select coalesce((select u.bytes from public.campaign_map_usage u where u.campaign_id = p_campaign), 0)
  $f$;
  create function pg_temp.map_signs(p_campaign uuid) returns text language sql as $f$
    select (select to_jsonb(u)::text from public.storage_usage u where u.subject_type = 'campaign' and u.subject_id = p_campaign) || (select count(*) from realtime.messages m where m.topic = 'campaign:' || p_campaign)
  $f$;
  create function pg_temp.map_rows(p_campaign uuid) returns text language sql as $f$
    select (select count(*) from public.campaign_map_drawings d where d.campaign_id = p_campaign) || ' ' || (select count(*) from public.campaign_map_pieces p where p.campaign_id = p_campaign)
      || ' ' || (select count(distinct k.copy_id) from public.campaign_map_copies k where k.campaign_id = p_campaign)
  $f$;

  -- An account owns only so many campaigns
  delete from public.campaigns where owner_id in (v_owner, pg_temp.uid('stranger'));
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
    values (v_owner, 'Drawings test', 1, decode(repeat('00', 32), 'hex'), 1, decode(repeat('00', 32), 'hex'), repeat('A', 43) || '=', repeat('A', 1579) || '=') returning id into v_camp;
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
    values (pg_temp.uid('stranger'), 'Drawings elsewhere', 1, decode(repeat('00', 32), 'hex'), 1, decode(repeat('00', 32), 'hex'), repeat('A', 43) || '=', repeat('A', 1579) || '=') returning id into v_far;
  insert into public.campaign_members (campaign_id, user_id, role) values
    (v_camp, v_owner, 'dm'), (v_camp, pg_temp.uid('player2'), 'dm'), (v_camp, pg_temp.uid('player'), 'player'), (v_camp, pg_temp.uid('guest'), 'guest'), (v_far, pg_temp.uid('stranger'), 'dm')
    on conflict do nothing;

  -- The head: DM roles only, and never shown
  foreach v_who in array array['player', 'guest', 'stranger'] loop
    perform pg_temp.expect(v_who || ' starts a drawing', pg_temp.try_as(v_who, format(v_head, gen_random_uuid(), v_camp, pg_temp.uid(v_who), 'map_drawing', 'gm')), case v_who when 'stranger' then '23503' else '42501' end);
  end loop;
  foreach v_what in array array['party', 'selected'] loop
    perform pg_temp.expect('a drawing for ' || v_what, left(pg_temp.try_as('dm', format(v_head, gen_random_uuid(), v_camp, v_owner, 'map_drawing', v_what)), 5), '23514');
  end loop;
  -- What everyone who isn't a DM can read of the campaign must not change from here on
  create function pg_temp.map_view(p_name text, p_campaign uuid) returns jsonb language plpgsql as $f$
  declare
    v_view jsonb;
  begin
    perform set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.uid(p_name), 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', pg_temp.uid(p_name)::text, true);
    set local role authenticated;
    select jsonb_build_object(
      'maps', (select count(*) from public.campaign_map_usage u where u.campaign_id = p_campaign), 'files', (select count(*) from public.media_objects m where m.bucket_id = 'campaign-maps' and m.subject_id = p_campaign),
      'content', (select count(*) from public.campaign_content c where c.campaign_id = p_campaign), 'logs', (select count(*) from public.campaign_logs l where l.campaign_id = p_campaign),
      'drawings', (select count(*) from public.campaign_map_drawings d where d.campaign_id = p_campaign), 'pieces', (select count(*) from public.campaign_map_pieces d where d.campaign_id = p_campaign),
      'copies', (select count(*) from public.campaign_map_copies d where d.campaign_id = p_campaign)
    ) into v_view;
    reset role;
    perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
    return v_view;
  end;
  $f$;
  perform pg_temp.expect('a DM starts a drawing', pg_temp.try_as('dm', format(v_head, v_drawing, v_camp, v_owner, 'map_drawing', 'gm')), 'ok');
  perform pg_temp.expect('elsewhere too', pg_temp.try_as('stranger', format(v_head, v_far_drawing, v_far, pg_temp.uid('stranger'), 'map_drawing', 'gm')), 'ok');
  insert into public.campaign_content (id, campaign_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
    select r.id, r.camp, r.author, r.kind, 'gm', 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01'
      from (values (v_map, v_camp, v_owner, 'map'), (v_far_map, v_far, pg_temp.uid('stranger'), 'map'), (v_note, v_camp, v_owner, 'note')) as r(id, camp, author, kind);
  perform pg_temp.expect('every head has its drawing', pg_temp.map_rows(v_camp) || ', ' || pg_temp.map_rows(v_far), '1 0 0, 1 0 0');
  select jsonb_object_agg(r.name, pg_temp.map_view(r.name, v_camp)) into v_seen from unnest(array['player', 'guest', 'stranger']) as r(name);

  -- Every function answers strangers, players and guests the same, for a drawing that exists and one that doesn't
  foreach v_who in array array['player', 'guest', 'stranger'] loop
    foreach v_note in array array[v_drawing, gen_random_uuid()] loop
      perform pg_temp.expect(v_who || ' saves pieces', pg_temp.try_as(v_who, format(v_save, v_note, jsonb_build_array(pg_temp.piece(0, 1)))), '42501');
      perform pg_temp.expect(v_who || ' saves broken pieces', pg_temp.try_as(v_who, format(v_save, v_note, '[]')), '42501');
      perform pg_temp.expect(v_who || ' links a drawing', pg_temp.try_as(v_who, format('select public.link_map_drawing(%L, %L)', v_note, v_map)), '42501');
      perform pg_temp.expect(v_who || ' keeps a copy', pg_temp.try_as(v_who, format('select public.keep_map_copy(%L)', v_note)), '42501');
    end loop;
    perform pg_temp.expect(v_who || ' tidies a map', pg_temp.try_as(v_who, format(v_tidy, v_map, 1, '{a}', '{}')), '42501');
    perform pg_temp.expect(v_who || ' calls a helper', pg_temp.try_as(v_who, format('select private.lock_map_drawing(%L)', v_drawing)), '42501');
  end loop;
  perform pg_temp.expect('null instead of a drawing', pg_temp.try_as('dm', format(v_save, null, '[]')), '42501');
  -- Nobody writes the tables past the functions, not even a DM
  foreach v_what in array array[format('insert into public.campaign_map_drawings (id, campaign_id) values (%L, %L)', v_map, v_camp), 'update public.campaign_map_drawings set map_id = null',
    'delete from public.campaign_map_drawings', 'update public.campaign_map_pieces set revision = 1', 'delete from public.campaign_map_pieces', 'delete from public.campaign_map_copies',
    'truncate public.campaign_map_pieces', 'select * from private.map_action_counts', format('select private.map_file_limit(%L, null)', v_camp), format('select private.charge_map_room(%L, -5, 1)', v_camp), format('select private.tell_map_drawing(%L)', v_camp)] loop
    perform pg_temp.expect('a DM runs ' || left(v_what, 50), pg_temp.try_as('dm', v_what), '42501');
  end loop;

  -- Saving: all pieces or none, only on top of the stored version
  perform pg_temp.expect('first pieces', pg_temp.try_as('dm', format(v_save, v_drawing, jsonb_build_array(pg_temp.piece(0, 1), pg_temp.piece(63, 1, 65536)))), 'ok');
  perform pg_temp.expect('they count as maps', pg_temp.map_room(v_camp)::text, (v_small + 65536 + 12)::text);
  perform pg_temp.expect('another DM goes on', pg_temp.try_as('player2', format(v_save, v_drawing, jsonb_build_array(pg_temp.piece(0, 2)))), 'ok');
  foreach v_what in array array['0 1', '0 2', '0 4', '5 2'] loop
    perform pg_temp.expect('a piece on top of the wrong version: ' || v_what, pg_temp.try_as('dm', format(v_save, v_drawing, jsonb_build_array(pg_temp.piece(7, 1), pg_temp.piece(split_part(v_what, ' ', 1)::integer, split_part(v_what, ' ', 2)::integer)))), '40001 revision_conflict');
  end loop;
  perform pg_temp.expect('a refused save leaves nothing', pg_temp.map_rows(v_camp) || ' ' || pg_temp.map_room(v_camp), '1 2 0 ' || (v_small + 65536 + 12));
  for v_note, v_what in select r.id, r.pieces::text from (values
      (v_drawing, '[]'::jsonb), (v_drawing, '{}'), (v_drawing, 'null'), (v_drawing, '[null]'), (v_drawing, '[[1,2,3,4]]'),
      (v_drawing, jsonb_build_array(pg_temp.piece(64, 1))), (v_drawing, jsonb_build_array(pg_temp.piece(-1, 1))), (v_drawing, jsonb_build_array(pg_temp.piece(1, 0))),
      (v_drawing, jsonb_build_array(pg_temp.piece(1, 1), pg_temp.piece(1, 1))), (v_drawing, jsonb_build_array(pg_temp.piece(1, 1) || '{"campaign_id": "x"}')), (v_drawing, jsonb_build_array(pg_temp.piece(1, 1) - 'iv')),
      (v_drawing, jsonb_build_array(pg_temp.piece(1, 1) || '{"slot": 1.5}')), (v_drawing, jsonb_build_array(pg_temp.piece(1, 1) || '{"slot": "1"}')), (v_drawing, jsonb_build_array(pg_temp.piece(1, 1) || '{"revision": 1e20}')),
      (v_drawing, jsonb_build_array(pg_temp.piece(1, 1) || '{"iv": null}')), (v_drawing, jsonb_build_array(pg_temp.piece(1, 1) || '{"ciphertext": "%%%"}')),
      (v_drawing, (select jsonb_agg(pg_temp.piece(1, 1)) from generate_series(1, 65)))
    ) as r(id, pieces) loop
    perform pg_temp.expect('broken pieces ' || left(v_what, 60), pg_temp.try_as('dm', format(v_save, v_note, v_what)), '22023');
  end loop;
  foreach v_what in array array['0', '1000', '65537', '262144'] loop
    perform pg_temp.expect('a piece of ' || v_what || ' bytes', left(pg_temp.try_as('dm', format(v_save, v_drawing, jsonb_build_array(pg_temp.piece(1, 1, v_what::integer)))), 5), '23514');
  end loop;
  perform pg_temp.expect('a DM saves into another campaign', pg_temp.try_as('dm', format(v_save, v_far_drawing, jsonb_build_array(pg_temp.piece(0, 1)))), '42501');
  perform pg_temp.expect('a DM reads another campaign', pg_temp.try_as('dm', format('select 1 from public.campaign_map_drawings where campaign_id = %L', v_far)), 'nothing');
  foreach v_what in array array['drawings', 'pieces'] loop
    perform pg_temp.expect('a DM reads ' || v_what, pg_temp.try_as('player2', 'select 1 from public.campaign_map_' || v_what), 'ok');
  end loop;

  -- The finished map: one of this campaign, a map, and only once
  perform pg_temp.expect('a map of another campaign', pg_temp.try_as('dm', format('select public.link_map_drawing(%L, %L)', v_drawing, v_far_map)), '22023');
  perform pg_temp.expect('another kind', pg_temp.try_as('dm', format('select public.link_map_drawing(%L, %L)', v_drawing, (select c.id from public.campaign_content c where c.campaign_id = v_camp and c.kind = 'note'))), '22023');
  perform pg_temp.expect('no map', pg_temp.try_as('dm', format('select public.link_map_drawing(%L, null)', v_drawing)), '22023');
  perform pg_temp.expect('a map without a drawing is tidied', pg_temp.try_as('dm', format(v_tidy, v_map, 1, '{a}', '{}')), '42501');
  perform pg_temp.expect('its map', pg_temp.try_as('dm', format('select public.link_map_drawing(%L, %L)', v_drawing, v_map)), 'ok');
  perform pg_temp.expect('its map again', pg_temp.try_as('player2', format('select public.link_map_drawing(%L, %L)', v_drawing, v_map)), 'ok');
  v_note := gen_random_uuid();
  perform pg_temp.expect('a second map', pg_temp.try_as('dm', format(v_head, v_note, v_camp, v_owner, 'map', 'gm')), 'ok');
  perform pg_temp.expect('instead of the first', pg_temp.try_as('dm', format('select public.link_map_drawing(%L, %L)', v_drawing, v_note)), '40001 revision_conflict');

  -- Copies: the last five, none without a change. Neither the campaign's usage nor its topic, which players follow, tells of drawing.
  v_quiet := pg_temp.map_signs(v_camp);
  perform pg_temp.expect('there is something to compare', (v_quiet is not null)::text, 'true');
  for i in 1..7 loop
    perform pg_temp.expect('copy ' || i, pg_temp.try_as('dm', format('select public.keep_map_copy(%L)', v_drawing)), 'ok');
    if i = 1 then
      select k.copy_id into v_note from public.campaign_map_copies k where k.drawing_id = v_drawing limit 1;
      perform pg_temp.expect('the same again', pg_temp.try_as('dm', format('select 1 from public.keep_map_copy(%L) as k(id) where k.id = %L', v_drawing, v_note)), 'ok');
    end if;
    perform pg_temp.expect('change ' || i, pg_temp.try_as('dm', format(v_save, v_drawing, jsonb_build_array(pg_temp.piece(0, 2 + i)))), 'ok');
  end loop;
  perform pg_temp.expect('players notice nothing', pg_temp.map_signs(v_camp), v_quiet);
  perform pg_temp.expect('DM roles hear of it', (select string_agg(u.name, ' ' order by u.name) from t_users u where exists (select 1 from realtime.messages m where m.topic = 'user:' || u.id and m.payload ->> 'table' = 'campaign_map_drawings' and m.payload ->> 'campaign' = v_camp::text)), 'dm player2');
  perform pg_temp.expect('five copies stay, the oldest are gone', pg_temp.map_rows(v_camp) || ' ' || (select min(k.revision) from public.campaign_map_copies k where k.drawing_id = v_drawing and k.slot = 0), '1 2 5 4');
  perform pg_temp.expect('copies count too', pg_temp.map_room(v_camp)::text, (6 * (v_small + 65536 + 12))::text);

  -- Tidying: the files players see stay
  foreach v_what in array array['a', 'b', 'c', 'young'] loop
    perform public.reserve_media(v_owner, 'campaign-maps', v_owner || '/drawn-' || v_what || '.bin', 10, v_camp, v_map);
  end loop;
  perform public.reserve_media(pg_temp.uid('stranger'), 'campaign-maps', pg_temp.uid('stranger') || '/far.bin', 10, v_far, v_far_map);
  update public.media_objects set created_at = now() - interval '2 days' where object_path = v_owner || '/drawn-c.bin';
  update public.campaign_content set revision = 2 where id = v_map;
  foreach v_what in array array['{}', '{NULL}', format('{%s/drawn-a.bin,%s/far.bin}', v_owner, pg_temp.uid('stranger')), format('{%s/none.bin}', v_owner)] loop
    perform pg_temp.expect('tidying with the wrong files ' || left(v_what, 20), pg_temp.try_as('dm', format(v_tidy, v_map, 2, v_what, '{}')), '22023');
  end loop;
  perform pg_temp.expect('kept and replaced', pg_temp.try_as('dm', format(v_tidy, v_map, 2, format('{%s/drawn-a.bin}', v_owner), format('{%s/drawn-a.bin}', v_owner))), '22023');
  perform pg_temp.expect('an old version', pg_temp.try_as('dm', format(v_tidy, v_map, 1, format('{%s/drawn-a.bin}', v_owner), '{}')), '40001 revision_conflict');
  perform pg_temp.expect('nothing is gone yet', (select count(*)::text from public.media_objects m where m.content_id in (v_map, v_far_map)), '5');
  perform pg_temp.expect('tidying', pg_temp.try_as('dm', format(v_tidy, v_map, 2, format('{%s/drawn-a.bin}', v_owner), format('{%s/drawn-b.bin,%s/far.bin}', v_owner, pg_temp.uid('stranger')))), 'ok');
  perform pg_temp.expect('the replaced and the old file go', (select string_agg(split_part(m.object_path, '/', 2), ' ' order by m.object_path) from public.media_objects m where m.content_id = v_map), 'drawn-a.bin drawn-young.bin');
  perform pg_temp.expect('they wait for the bucket', (select count(*)::text from public.media_removals r where r.object_path in (v_owner || '/drawn-b.bin', v_owner || '/drawn-c.bin')), '2');
  perform pg_temp.expect('another campaign keeps its file', (select count(*)::text from public.media_objects m where m.content_id = v_far_map), '1');
  perform pg_temp.expect('no older version names them', (select count(*)::text from public.campaign_content_revisions r where r.content_id = v_map and r.revision < 2), '0');

  -- The nightly check comes to the same sum
  v_bytes := pg_temp.map_room(v_camp);
  update public.campaign_map_usage set bytes = 7 where campaign_id = v_camp;
  perform private.reconcile_media();
  perform pg_temp.expect('the nightly check counts drawings', pg_temp.map_room(v_camp)::text, v_bytes::text);

  -- Limits: room, and how often per minute
  -- A campaign above its room, which was 200 MB before: nothing is lost or locked, only new maps are refused. All of it is taken back.
  begin
    update public.campaign_map_usage set bytes = (private.current_plan_limits()).campaign_map_bytes * 3 / 2 where campaign_id = v_camp;
    begin
      perform public.reserve_media(v_owner, 'campaign-maps', v_owner || '/above.bin', 1, v_camp, gen_random_uuid());
      raise exception 'A campaign above its room stores another map';
    exception when sqlstate 'PT413' then null;
    end;
    begin
      perform public.reserve_media(v_owner, 'campaign-maps', v_owner || '/above.bin', 1, v_camp, v_drawing);
      raise exception 'A file names a drawing to get more room';
    exception when sqlstate 'PT413' then null;
    end;
    begin
      perform public.reserve_media(v_owner, 'campaign-maps', v_owner || '/above.bin', 1, v_camp, v_far_map);
      raise exception 'A file names the map of another campaign to get more room';
    exception when sqlstate 'PT413' then null;
    end;
    -- The new picture of a stored map comes before the old one goes
    perform public.reserve_media(v_owner, 'campaign-maps', v_owner || '/above.bin', 9, v_camp, v_map);
    perform pg_temp.expect('a stored map gets its new picture', pg_temp.map_room(v_camp)::text, ((private.current_plan_limits()).campaign_map_bytes * 3 / 2 + 9)::text);
    perform pg_temp.expect('and loses the old one', pg_temp.try_as('dm', format(v_tidy, v_map, 2, format('{%s/above.bin}', v_owner), format('{%s/drawn-young.bin}', v_owner))), 'ok');
    perform pg_temp.expect('its files are still read', public.can_read_media(v_owner, 'campaign-maps', v_owner || '/drawn-a.bin')::text, 'true');
    perform pg_temp.expect('its drawing changes', pg_temp.try_as('dm', format(v_save, v_drawing, jsonb_build_array(pg_temp.piece(0, 10)))), 'ok');
    perform pg_temp.expect('and grows', pg_temp.try_as('dm', format(v_save, v_drawing, jsonb_build_array(pg_temp.piece(1, 1)))), 'ok');
    perform pg_temp.expect('a copy is kept', pg_temp.try_as('dm', format('select public.keep_map_copy(%L)', v_drawing)), 'ok');
    perform public.release_media('campaign-maps', v_owner || '/drawn-a.bin');
    perform pg_temp.expect('a file goes', (select count(*)::text from public.media_objects m where m.object_path = v_owner || '/drawn-a.bin'), '0');
    -- From twice the room on only what gains nothing is stored
    update public.campaign_map_usage set bytes = (private.current_plan_limits()).campaign_map_bytes * 3 where campaign_id = v_camp;
    begin
      perform public.reserve_media(v_owner, 'campaign-maps', v_owner || '/far-above.bin', 1, v_camp, v_map);
      raise exception 'A stored map fills more than twice the room';
    exception when sqlstate 'PT413' then null;
    end;
    perform pg_temp.expect('the same size far above', pg_temp.try_as('dm', format(v_save, v_drawing, jsonb_build_array(pg_temp.piece(0, 11)))), 'ok');
    raise exception 'taken back' using errcode = 'P0004';
  exception when assert_failure then null;
  end;
  -- From twice the room on drawings don't grow any more
  perform pg_temp.expect('100 MB per campaign', (private.current_plan_limits()).campaign_map_bytes::text, '104857600');
  update public.campaign_map_usage set bytes = 2 * (private.current_plan_limits()).campaign_map_bytes - 100 where campaign_id = v_camp;
  perform pg_temp.expect('no room left', pg_temp.try_as('dm', format(v_save, v_drawing, jsonb_build_array(pg_temp.piece(1, 1)))), 'PT413 campaign_maps');
  update public.campaign_map_usage set bytes = v_bytes where campaign_id = v_camp;
  update private.map_action_counts set amount = 320 where campaign_id = v_camp and action = 'pieces';
  perform pg_temp.expect('too many pieces', pg_temp.try_as('dm', format(v_save, v_drawing, jsonb_build_array(pg_temp.piece(1, 1)))), 'PT429 map_pieces');
  update private.map_action_counts set since = now() - interval '61 seconds' where campaign_id = v_camp;
  perform pg_temp.expect('a minute later', pg_temp.try_as('dm', format(v_save, v_drawing, jsonb_build_array(pg_temp.piece(1, 1)))), 'ok');
  update private.map_action_counts set amount = 1000, since = now() where campaign_id = v_camp;
  perform pg_temp.expect('too many copies', pg_temp.try_as('dm', format('select public.keep_map_copy(%L)', v_drawing)), 'PT429 map_copy');
  perform pg_temp.expect('too many links', pg_temp.try_as('dm', format('select public.link_map_drawing(%L, %L)', v_drawing, v_map)), 'PT429 map_link');
  perform pg_temp.expect('too much tidying', pg_temp.try_as('dm', format(v_tidy, v_map, 2, '{a}', '{}')), 'PT429 map_tidy');
  update private.map_action_counts set amount = 0 where campaign_id = v_camp;

  -- An archived or suspended campaign takes nothing new, and still tells strangers nothing
  foreach v_what in array array['is_archived', 'is_suspended'] loop
    execute format('update public.campaigns set %I = true where id = %L', v_what, v_camp);
    perform pg_temp.expect(v_what || ': saving', pg_temp.try_as('dm', format(v_save, v_drawing, jsonb_build_array(pg_temp.piece(2, 1)))), '23514 campaign_inactive');
    perform pg_temp.expect(v_what || ': a map', pg_temp.try_as('dm', format('select public.link_map_drawing(%L, %L)', v_drawing, v_map)), '23514 campaign_inactive');
    perform pg_temp.expect(v_what || ': a copy', pg_temp.try_as('dm', format('select public.keep_map_copy(%L)', v_drawing)), '23514 campaign_inactive');
    perform pg_temp.expect(v_what || ': tidying', pg_temp.try_as('dm', format(v_tidy, v_map, 2, format('{%s/drawn-a.bin}', v_owner), '{}')), '23514 campaign_inactive');
    perform pg_temp.expect(v_what || ': a stranger', pg_temp.try_as('stranger', format(v_save, v_drawing, '[]')), '42501');
    perform pg_temp.expect(v_what || ': a DM reads', pg_temp.try_as('dm', 'select 1 from public.campaign_map_pieces'), 'ok');
    execute format('update public.campaigns set %I = false where id = %L', v_what, v_camp);
  end loop;
  perform pg_temp.expect('active again', pg_temp.try_as('dm', format(v_save, v_drawing, jsonb_build_array(pg_temp.piece(2, 1)))), 'ok');
  delete from public.campaign_map_pieces where drawing_id = v_drawing and slot = 2;

  -- After all of this nobody else can read anything new
  foreach v_who in array array['player', 'guest', 'stranger'] loop
    perform pg_temp.expect('what ' || v_who || ' can read', pg_temp.map_view(v_who, v_camp)::text, (v_seen -> v_who)::text);
  end loop;
  -- A DM who becomes a player is out at once
  update public.campaign_members set role = 'player' where campaign_id = v_camp and user_id = pg_temp.uid('player2');
  perform pg_temp.expect('a former DM saves', pg_temp.try_as('player2', format(v_save, v_drawing, jsonb_build_array(pg_temp.piece(2, 1)))), '42501');
  perform pg_temp.expect('a former DM reads', pg_temp.try_as('player2', 'select 1 from public.campaign_map_pieces'), 'nothing');

  -- A deleted map leaves its drawing, a deleted drawing takes everything with it but the map
  delete from public.campaign_content where id = v_map;
  perform pg_temp.expect('the drawing stays as a draft', (select d.map_id is null from public.campaign_map_drawings d where d.id = v_drawing)::text || ' ' || pg_temp.map_rows(v_camp), 'true 1 3 5');
  perform pg_temp.expect('a player deletes the drawing', pg_temp.try_as('player', format('delete from public.campaign_content where id = %L', v_drawing)), 'nothing');
  insert into public.campaign_content (id, campaign_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
    values (v_map, v_camp, v_owner, 'map', 'gm', 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01');
  perform pg_temp.expect('it gets a new map', pg_temp.try_as('dm', format('select public.link_map_drawing(%L, %L)', v_drawing, v_map)), 'ok');
  perform pg_temp.expect('a DM deletes the drawing', pg_temp.try_as('dm', format('delete from public.campaign_content where id = %L', v_drawing)), 'ok');
  perform pg_temp.expect('nothing of it is left', pg_temp.map_rows(v_camp) || ' ' || pg_temp.map_room(v_camp) || ' ' || (select count(*) from public.campaign_content c where c.id = v_map), '0 0 0 0 1');

  -- A deleted campaign takes all of it along
  perform pg_temp.expect('a drawing elsewhere', pg_temp.try_as('stranger', format(v_save, v_far_drawing, jsonb_build_array(pg_temp.piece(0, 1)))), 'ok');
  perform pg_temp.expect('with a copy', pg_temp.try_as('stranger', format('select public.keep_map_copy(%L)', v_far_drawing)), 'ok');
  delete from public.campaigns where id = v_far;
  perform pg_temp.expect('nothing of the campaign is left', pg_temp.map_rows(v_far) || ' ' || (select count(*) from public.campaign_map_usage u where u.campaign_id = v_far) || ' ' || (select count(*) from private.map_action_counts n where n.campaign_id = v_far), '0 0 0 0 0');
  delete from public.campaigns where id = v_camp;
  raise notice 'Drawn maps stay with DM roles.';
end
$test$;

-- The first revision of a section comes with its key; grants of an NPC are replaced as a whole (20261226150000)
do $test$
declare
  v_camp uuid;
  v_char uuid;
  v_npc uuid;
  v_save text := 'select public.create_character_section(%L, %L, 1, decode(repeat(''00'', 12), ''hex''), decode(repeat(''00'', 1024), ''hex''), ''\x01'', decode(repeat(''22'', 1181), ''hex''), %L)';
  v_grants text;
begin
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
  values (pg_temp.uid('dm'), 'First save test', 1, decode(repeat('00', 32), 'hex'), 1, decode(repeat('00', 32), 'hex'), repeat('A', 43) || '=', repeat('A', 1579) || '=')
  returning id into v_camp;
  insert into public.campaign_members (campaign_id, user_id, role) values (v_camp, pg_temp.uid('dm'), 'dm'), (v_camp, pg_temp.uid('player'), 'player') on conflict do nothing;
  insert into public.characters (owner_id, campaign_id) values (pg_temp.uid('player'), v_camp) returning id into v_char;
  insert into public.characters (owner_id, campaign_id, kind) values (pg_temp.uid('dm'), v_camp, 'npc') returning id into v_npc;
  insert into public.campaign_npcs (character_id, campaign_id) values (v_npc, v_camp);

  perform pg_temp.expect('a DM stores a player''s section', pg_temp.try_as('dm', format(v_save, v_char, 'sheet', null)), '42501');
  perform pg_temp.expect('a stranger does', pg_temp.try_as('stranger', format(v_save, v_char, 'sheet', null)), '42501');
  perform pg_temp.expect('a player stores a section of an NPC', pg_temp.try_as('player', format(v_save, v_npc, 'sheet', 1)), '42501');
  perform pg_temp.expect('a player character for the DM key alone', pg_temp.try_as('player', format(v_save, v_char, 'sheet', 1)), '23514');
  perform pg_temp.expect('an NPC for its creator alone', pg_temp.try_as('dm', format(v_save, v_npc, 'sheet', null)), '23514');
  -- A key without a section, as an interrupted first save of older releases leaves it
  insert into public.character_key_grants (character_id, owner_id, section, key_version, recipient_kind, recipient_id, wrapped_key)
  values (v_char, pg_temp.uid('player'), 'sheet', 1, 'owner', pg_temp.uid('player'), decode(repeat('11', 1181), 'hex'));
  perform pg_temp.expect('the owner', pg_temp.try_as('player', format(v_save, v_char, 'sheet', null)), 'ok');
  perform pg_temp.expect('one key, the new one', (select string_agg(g.recipient_kind || encode(substring(g.wrapped_key from 1 for 1), 'hex'), ',') from public.character_key_grants g where g.character_id = v_char), 'owner22');
  perform pg_temp.expect('once more', pg_temp.try_as('player', format(v_save, v_char, 'sheet', null)), '40001 revision_conflict');
  perform pg_temp.expect('a DM and an NPC', pg_temp.try_as('dm', format(v_save, v_npc, 'card', 1)), 'ok');

  v_grants := format('select public.replace_npc_grants(%L, %L)', v_npc, jsonb_build_array(jsonb_build_object('section', 'card', 'recipientKind', 'campaign', 'campaignKeyVersion', 1, 'wrappedKey', encode(decode(repeat('22', 61), 'hex'), 'base64'))));
  perform pg_temp.expect('a player replaces grants', pg_temp.try_as('player', v_grants), '42501');
  perform pg_temp.expect('grants of a player character', pg_temp.try_as('player', replace(v_grants, v_npc::text, v_char::text)), '42501');
  perform pg_temp.expect('a DM', pg_temp.try_as('dm', v_grants), 'ok');
  perform pg_temp.expect('a controller nobody appointed', pg_temp.try_as('dm', replace(v_grants, '"campaign"', '"controller"')), '23514');
  perform pg_temp.expect('no grants at all', pg_temp.try_as('dm', format('select public.replace_npc_grants(%L, %L)', v_npc, '[]')), '23514');
  perform pg_temp.expect('a player seals a section anew', pg_temp.try_as('player', format('select public.reseal_npc_section(%L, %L, 1, 2, ''\x01'', ''\x01'', ''\x01'', %L)', v_npc, 'card', '[]')), '42501');
  perform pg_temp.expect('a new key without the DM key', pg_temp.try_as('dm', format('select public.reseal_npc_section(%L, %L, 1, 2, ''\x01'', ''\x01'', ''\x01'', %L)', v_npc, 'card', '[]')), '23514');
  perform pg_temp.expect('the DM key and the campaign key', (select string_agg(g.recipient_kind, ',' order by g.recipient_kind) from public.character_key_grants g where g.character_id = v_npc), 'campaign,campaign_gm');
  delete from public.campaigns where id = v_camp;
  raise notice 'Sections come with their keys.';
end
$test$;

-- Notes of DM roles about an NPC, and the story of a character that became one (20261230095000)
do $test$
declare
  v_camp uuid;
  v_npc uuid;
  v_made uuid;
  v_note text := $q$insert into public.campaign_content (id, campaign_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
    values (gen_random_uuid(), %L, %L, 'npc_secret', %L, 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01')$q$;
  v_read text;
  v_section text;
begin
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
  values (pg_temp.uid('dm'), 'NPC notes test', 1, decode(repeat('00', 32), 'hex'), 1, decode(repeat('00', 32), 'hex'), repeat('A', 43) || '=', repeat('A', 1579) || '=')
  returning id into v_camp;
  insert into public.campaign_members (campaign_id, user_id, role) values (v_camp, pg_temp.uid('dm'), 'dm'), (v_camp, pg_temp.uid('player'), 'player') on conflict do nothing;

  begin
    execute format(v_note, v_camp, pg_temp.uid('dm'), 'party');
    raise exception 'Notes about an NPC are stored for the whole party';
  exception when check_violation then null;
  end;
  execute format(v_note, v_camp, pg_temp.uid('dm'), 'gm');
  v_read := format($q$select id from public.campaign_content where campaign_id = %L and kind = 'npc_secret'$q$, v_camp);
  perform pg_temp.expect('a DM reads the notes', pg_temp.try_as('dm', v_read), 'ok');
  perform pg_temp.expect('a player looks for the notes', pg_temp.try_as('player', v_read), 'nothing');

  insert into public.characters (owner_id, campaign_id, kind) values (pg_temp.uid('dm'), v_camp, 'npc') returning id into v_made;
  insert into public.characters (owner_id, campaign_id, kind, key_version) values (pg_temp.uid('dm'), v_camp, 'npc', 2) returning id into v_npc;
  insert into public.campaign_npcs (character_id, campaign_id, controller_id) values (v_made, v_camp, pg_temp.uid('player')), (v_npc, v_camp, pg_temp.uid('player'));
  perform pg_temp.expect('only the converted one waits', (select string_agg(n.story_checked::text, ' ' order by n.story_checked) from public.campaign_npcs n where n.campaign_id = v_camp), 'false true');
  foreach v_section in array array['card', 'story'] loop
    insert into public.character_sections (character_id, owner_id, section, key_version, revision, iv, ciphertext, owner_signature)
    select c.id, c.owner_id, v_section, c.key_version, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01' from public.characters c where c.id in (v_made, v_npc);
    insert into public.character_key_grants (character_id, owner_id, section, key_version, recipient_kind, recipient_id, wrapped_key)
    select c.id, c.owner_id, v_section, c.key_version, 'controller', pg_temp.uid('player'), decode(repeat('11', 1181), 'hex') from public.characters c where c.id in (v_made, v_npc);
  end loop;

  v_read := 'select revision from public.character_sections where character_id = %L and section = %L';
  perform pg_temp.expect('the story of an NPC made as one', pg_temp.try_as('player', format(v_read, v_made, 'story')), 'ok');
  perform pg_temp.expect('the card of the converted one', pg_temp.try_as('player', format(v_read, v_npc, 'card')), 'ok');
  perform pg_temp.expect('its story waits', pg_temp.try_as('player', format(v_read, v_npc, 'story')), 'nothing');
  perform pg_temp.expect('not for a DM', pg_temp.try_as('dm', format(v_read, v_npc, 'story')), 'ok');
  perform pg_temp.expect('the member confirms it', pg_temp.try_as('player', format('select public.confirm_npc_story(%L, 1)', v_npc)), '42501');
  perform pg_temp.expect('another revision', pg_temp.try_as('dm', format('select public.confirm_npc_story(%L, 2)', v_npc)), '40001');
  perform pg_temp.expect('still waiting', pg_temp.try_as('player', format(v_read, v_npc, 'story')), 'nothing');
  perform pg_temp.expect('a DM confirms it', pg_temp.try_as('dm', format('select public.confirm_npc_story(%L, 1)', v_npc)), 'ok');
  perform pg_temp.expect('the member reads it', pg_temp.try_as('player', format(v_read, v_npc, 'story')), 'ok');
  delete from public.campaigns where id = v_camp;
  raise notice 'Notes about an NPC stay with DM roles.';
end
$test$;

-- Browsers open an NPC by whoever signed it, whatever their role is today
-- (src/lib/npcs/client.ts): so nobody stores a section once the role is gone
do $signer$
declare
  v_camp uuid;
  v_npc uuid;
  v_step text;
  v_save text := $q$update public.character_sections set revision = revision + 1, ciphertext = decode(repeat('01', 1024), 'hex') where character_id = %L and section = %L$q$;
  v_reseal text := $q$select public.reseal_npc_section(%L, 'card', 1, 3, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01', '[]')$q$;
  v_signer text := $q$select concat_ws(' ', s.revision, (select u.name from t_users u where u.id = s.signed_by)) from public.character_sections s where s.character_id = %L and s.section = %L$q$;
  v_got text;
begin
  -- Two saves within a second are refused
  create function pg_temp.long_ago(p_npc uuid) returns void language plpgsql as $f$
  begin
    set local session_replication_role = replica;
    update public.character_sections set updated_at = now() - interval '1 minute' where character_id = p_npc;
    set local session_replication_role = origin;
  end;
  $f$;
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
  values (pg_temp.uid('dm'), 'NPC signer test', 1, decode(repeat('00', 32), 'hex'), 1, decode(repeat('00', 32), 'hex'), repeat('A', 43) || '=', repeat('A', 1579) || '=')
  returning id into v_camp;
  insert into public.campaign_members (campaign_id, user_id, role) values
    (v_camp, pg_temp.uid('dm'), 'dm'), (v_camp, pg_temp.uid('player2'), 'dm'), (v_camp, pg_temp.uid('player'), 'player') on conflict do nothing;
  insert into public.characters (owner_id, campaign_id, kind) values (pg_temp.uid('dm'), v_camp, 'npc') returning id into v_npc;
  insert into public.campaign_npcs (character_id, campaign_id, controller_id, controller_can_play, combat) values (v_npc, v_camp, pg_temp.uid('player'), true, 'build');
  foreach v_step in array array['card', 'state'] loop
    insert into public.character_sections (character_id, owner_id, section, key_version, revision, iv, ciphertext, owner_signature)
    values (v_npc, pg_temp.uid('dm'), v_step, 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01');
    insert into public.character_key_grants (character_id, owner_id, section, key_version, recipient_kind, recipient_id, wrapped_key)
    values (v_npc, pg_temp.uid('dm'), v_step, 1, 'controller', pg_temp.uid('player'), decode(repeat('11', 1181), 'hex'));
    insert into public.character_key_grants (character_id, owner_id, section, key_version, recipient_kind, recipient_id, campaign_key_version, wrapped_key)
    values (v_npc, pg_temp.uid('dm'), v_step, 1, 'campaign_gm', v_camp, 1, decode(repeat('11', 1181), 'hex'));
  end loop;

  -- While they may
  perform pg_temp.long_ago(v_npc);
  perform pg_temp.expect('a DM stores the card', pg_temp.try_as('player2', format(v_save, v_npc, 'card')), 'ok');
  perform pg_temp.expect('the member who plays it its state', pg_temp.try_as('player', format(v_save, v_npc, 'state')), 'ok');
  perform pg_temp.expect('but not the card', pg_temp.try_as('player', format(v_save, v_npc, 'card')), 'nothing');
  execute format(v_signer, v_npc, 'card') into v_got;
  perform pg_temp.expect('signed by the DM', v_got, '2 player2');
  execute format(v_signer, v_npc, 'state') into v_got;
  perform pg_temp.expect('signed by the member', v_got, '2 player');
  perform pg_temp.long_ago(v_npc);
  perform pg_temp.expect('nobody signs for another', pg_temp.try_as('player2', format($q$update public.character_sections set revision = 3, signed_by = %L where character_id = %L and section = 'state'$q$, pg_temp.uid('dm'), v_npc)), 'ok');
  execute format(v_signer, v_npc, 'state') into v_got;
  perform pg_temp.expect('it names who stored it', v_got, '3 player2');

  -- The member may only look now, and later has nothing to do with it
  perform pg_temp.long_ago(v_npc);
  perform pg_temp.expect('a DM takes the play permission back', pg_temp.try_as('dm', format('select public.set_npc_controller(%L, %L, false)', v_npc, pg_temp.uid('player'))), 'ok');
  perform pg_temp.expect('the member stores the state', pg_temp.try_as('player', format(v_save, v_npc, 'state')), 'nothing');
  perform pg_temp.expect('and may not, whatever keys they kept', pg_temp.try_as('player', format('select 1 where private.can_write_npc_section(%L, ''state'')', v_npc)), 'nothing');

  -- The DM is a player now, then gone; what they stored stays theirs
  foreach v_step in array array['a player now', 'gone'] loop
    if v_step = 'gone' then
      delete from public.campaign_members where campaign_id = v_camp and user_id = pg_temp.uid('player2');
    else
      update public.campaign_members set role = 'player' where campaign_id = v_camp and user_id = pg_temp.uid('player2');
    end if;
    perform pg_temp.expect(v_step || ': stores the card', pg_temp.try_as('player2', format(v_save, v_npc, 'card')), 'nothing');
    perform pg_temp.expect(v_step || ': seals it anew', pg_temp.try_as('player2', format(v_reseal, v_npc)), '42501');
    execute format(v_signer, v_npc, 'card') into v_got;
    perform pg_temp.expect(v_step || ': the card is as it was', v_got, '2 player2');
  end loop;
  perform pg_temp.expect('another DM goes on with it', pg_temp.try_as('dm', format(v_save, v_npc, 'card')), 'ok');
  delete from public.campaigns where id = v_camp;
  raise notice 'Sections of an NPC are stored only by those who may, under their own name.';
end;
$signer$;

-- The id of a fight stays free for its report (20261225030000)
do $test$
declare
  v_owner uuid := pg_temp.uid('player2');
  v_camp uuid;
  v_other uuid;
  v_fight uuid;
  v_free uuid := gen_random_uuid();
  v_insert text := $q$insert into public.campaign_content (id, campaign_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
    values (%L, %L, %L, %L, 'party', 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01')$q$;
  v_taken text := '23505';
begin
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
  select t.owner, t.title, 1, decode(repeat('00', 32), 'hex'), 1, decode(repeat('00', 32), 'hex'), repeat('A', 43) || '=', repeat('A', 1579) || '=' from (values (v_owner, 'Fight ids test'), (pg_temp.uid('guest'), 'Fight ids elsewhere')) as t(owner, title);
  select id into v_camp from public.campaigns where owner_id = v_owner and title = 'Fight ids test';
  select id into v_other from public.campaigns where owner_id = pg_temp.uid('guest') and title = 'Fight ids elsewhere';
  insert into public.campaign_members (campaign_id, user_id, role)
  values (v_camp, v_owner, 'dm'), (v_camp, pg_temp.uid('player'), 'player'), (v_other, pg_temp.uid('player'), 'player') on conflict do nothing;
  insert into public.campaign_encounters (campaign_id, status, started_by, tracks_bookings, last_seq) values (v_camp, 'running', v_owner, true, 1) returning id into v_fight;

  perform pg_temp.expect('a comment on the id of a running fight', pg_temp.try_as('player', format(v_insert, v_fight, v_camp, pg_temp.uid('player'), 'journal_comment')), v_taken);
  update public.campaign_encounters set status = 'ended', ended_at = now() where id = v_fight;
  perform pg_temp.expect('a comment on the id of an ended fight', pg_temp.try_as('player', format(v_insert, v_fight, v_camp, pg_temp.uid('player'), 'journal_comment')), v_taken);
  perform pg_temp.expect('the same from another campaign', pg_temp.try_as('player', format(v_insert, v_fight, v_other, pg_temp.uid('player'), 'journal_comment')), v_taken);
  perform pg_temp.expect('a stranger learns nothing', pg_temp.try_as('stranger', format(v_insert, v_fight, v_camp, pg_temp.uid('stranger'), 'journal_comment')), '23503');
  perform pg_temp.expect('a comment with an id of its own', pg_temp.try_as('player', format(v_insert, v_free, v_camp, pg_temp.uid('player'), 'journal_comment')), 'ok');
  begin
    update public.campaign_content set id = v_fight where id = v_free;
    raise exception 'A row moved to the id of a fight';
  exception when unique_violation then null;
  end;
  perform pg_temp.expect('the report itself', pg_temp.try_as('player2', format(v_insert, v_fight, v_camp, v_owner, 'encounter_report')), 'ok');
  perform pg_temp.expect('an id in use answers the same', pg_temp.try_as('player', format(v_insert, v_fight, v_camp, pg_temp.uid('player'), 'journal_comment')), v_taken);
  begin
    update public.campaign_content set kind = 'journal_comment' where id = v_fight;
    raise exception 'A report became something else';
  exception when unique_violation then null;
  end;
  raise notice 'Ids of fights stay free for their reports.';
end
$test$;

-- Requests are decided within their campaign (20261225035000): entries under
-- the same distribution id in another campaign change nothing here
do $test$
declare
  v_camp uuid; v_other uuid;
  v_character uuid := gen_random_uuid(); v_far uuid := gen_random_uuid();
  v_party uuid := gen_random_uuid(); v_far_party uuid := gen_random_uuid();
  v_dist uuid; v_entry uuid; v_name text; v_got text;
  v_offer uuid := gen_random_uuid(); v_from uuid := gen_random_uuid();
  b32 bytea := decode(repeat('00', 32), 'hex'); b64 bytea := decode(repeat('00', 64), 'hex'); b12 bytea := decode(repeat('00', 12), 'hex');
begin
  -- Accounts of its own, the ones above may be gone
  insert into t_users (name) values ('host'), ('asker'), ('giver');
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, last_sign_in_at)
  select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-' || name || '@example.test',
         jsonb_build_object('username', 'rolestest' || name), now(), now()
    from t_users where name in ('host', 'asker', 'giver');
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
  values (pg_temp.uid('host'), 'Requests here', 1, b32, 1, b32, repeat('A', 43) || '=', repeat('A', 1579) || '=') returning id into v_camp;
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
  values (pg_temp.uid('asker'), 'Requests there', 1, b32, 1, b32, repeat('A', 43) || '=', repeat('A', 1579) || '=') returning id into v_other;
  insert into public.campaign_members (campaign_id, user_id, role)
  values (v_camp, pg_temp.uid('host'), 'dm'), (v_camp, pg_temp.uid('asker'), 'player'), (v_camp, pg_temp.uid('giver'), 'player'), (v_other, pg_temp.uid('asker'), 'dm') on conflict do nothing;
  insert into public.characters (id, owner_id, campaign_id)
  values (v_character, pg_temp.uid('asker'), v_camp), (v_from, pg_temp.uid('giver'), v_camp), (v_far, pg_temp.uid('asker'), v_other);
  insert into public.campaign_content (id, campaign_id, author_id, creator_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
  values (v_party, v_camp, pg_temp.uid('host'), pg_temp.uid('host'), 'party', 'party', 1, 1, b12, decode(repeat('00', 1024), 'hex'), b64),
         (v_far_party, v_other, pg_temp.uid('asker'), pg_temp.uid('asker'), 'party', 'party', 1, 1, b12, decode(repeat('00', 1024), 'hex'), b64);
  insert into public.campaign_party_members (party_id, character_id, campaign_id, status) values (v_far_party, v_far, v_other, 'active');
  insert into public.campaign_party_settings (party_id, campaign_id, leader_character_id, leader_source, leader_since)
  values (v_far_party, v_other, v_far, 'dm', now())
    on conflict (party_id) do update set leader_character_id = excluded.leader_character_id, leader_source = 'dm', leader_since = now();

  foreach v_name in array array['withdrawal', 'repair', 'transfer', 'offer'] loop
    v_dist := gen_random_uuid();
    -- The other campaign's entries come first: a party's and a character's
    for i in 1..2 loop
      v_entry := gen_random_uuid();
      insert into public.campaign_inventory_entries (id, campaign_id, distribution_id, author_id, author_role, status, dm_key_version, reader_key_version, dm_wrapped_key, iv, ciphertext, signature, party_id)
      values (v_entry, v_other, v_dist, pg_temp.uid('asker'), 'dm', 'applied', 1, 1, b64, b12, b64, b64, case when i = 1 then v_far_party end);
      insert into public.campaign_inventory_parties (entry_id, campaign_id, party_id, character_id, recipient_id, wrapped_key)
      values (v_entry, v_other, case when i = 1 then v_far_party end, case when i = 2 then v_far end, pg_temp.uid('asker'), b64);
    end loop;

    v_entry := gen_random_uuid();
    insert into public.campaign_inventory_entries (id, campaign_id, distribution_id, author_id, author_role, status, dm_key_version, reader_key_version, dm_wrapped_key, iv, ciphertext, signature, party_id)
    values (v_entry, v_camp, v_dist, pg_temp.uid(case when v_name = 'offer' then 'giver' else 'asker' end), 'owner', case when v_name = 'transfer' then 'applied' else 'pending' end, 1, 1, b64, b12, b64, b64, case when v_name in ('withdrawal', 'transfer') then v_party end);
    insert into public.campaign_inventory_parties (entry_id, campaign_id, character_id, recipient_id, wrapped_key, must_confirm)
    values (v_entry, v_camp, v_character, pg_temp.uid('asker'), b64, v_name = 'offer');
    if v_name in ('withdrawal', 'transfer') then
      insert into public.campaign_inventory_parties (entry_id, campaign_id, party_id, recipient_id, wrapped_key) values (v_entry, v_camp, v_party, pg_temp.uid('asker'), b64);
    end if;
    if v_name = 'transfer' then
      perform set_config('app.inventory_check', 'on', true);
      update public.campaign_inventory_entries set check_state = 'waiting' where id = v_entry;
      perform set_config('app.inventory_check', 'off', true);
    end if;

    if v_name = 'withdrawal' then
      perform pg_temp.expect('a withdrawal, the member who asked', pg_temp.try_as('asker', format('select public.decide_party_request(%L, ''applied'')', v_dist)), '42501');
      perform pg_temp.expect('a withdrawal, the DM', pg_temp.try_as('host', format('select public.decide_party_request(%L, ''applied'')', v_dist)), 'ok');
    elsif v_name = 'repair' then
      perform pg_temp.expect('a repair, the member who asked', pg_temp.try_as('asker', format('select public.decide_condition_request(%L, ''applied'')', v_dist)), '42501');
      perform pg_temp.expect('a repair, the DM', pg_temp.try_as('host', format('select public.decide_condition_request(%L, ''applied'')', v_dist)), 'ok');
    elsif v_name = 'transfer' then
      perform pg_temp.expect('a transfer, the member who gave', pg_temp.try_as('asker', format('select public.check_inventory_transfer(%L, true)', v_dist)), '42501');
      perform pg_temp.expect('a transfer, the DM', pg_temp.try_as('host', format('select public.check_inventory_transfer(%L, true)', v_dist)), 'ok');
    else
      perform pg_temp.expect('an offer, the receiver', pg_temp.try_as('asker', format('select public.decide_character_trade(%L, ''applied'')', v_dist)), 'ok');
    end if;

    select e.status || ' ' || coalesce(e.check_state, '-') into v_got from public.campaign_inventory_entries e where e.id = v_entry;
    perform pg_temp.expect(v_name || ', the entry', v_got, case v_name when 'transfer' then 'applied confirmed' when 'offer' then 'applied waiting' else 'applied -' end);
    if exists (select 1 from public.campaign_inventory_entries e where e.distribution_id = v_dist and e.campaign_id = v_other
                and (e.status <> 'applied' or e.check_state is not null or e.decided_by is not null)) then
      raise exception '%: entries of another campaign changed', v_name;
    end if;
    if exists (select 1 from public.campaign_logs l where l.campaign_id = v_camp and l.character_id = v_far) then
      raise exception '%: the log names a character of another campaign', v_name;
    end if;
  end loop;
  raise notice 'Requests are decided within their campaign.';
end
$test$;

-- Fog on maps: DM roles write, a group's players read their own view and nothing else
do $test$
declare
  v_owner uuid := pg_temp.uid('dm');
  v_camp uuid; v_far uuid; v_char uuid; v_solo uuid;
  v_map uuid := gen_random_uuid(); v_map2 uuid := gen_random_uuid(); v_far_map uuid := gen_random_uuid(); v_note uuid := gen_random_uuid();
  v_a uuid := gen_random_uuid(); v_b uuid := gen_random_uuid(); v_far_view uuid := gen_random_uuid(); v_new uuid;
  v_head text := $q$insert into public.campaign_content (id, campaign_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
    values (%L, %L, %L, 'map_view', %L, 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01')$q$;
  v_show text := $q$update public.campaign_content set visibility = 'selected', key_version = 2, revision = 2 where id = %L$q$;
  v_save text := 'select public.save_map_fog(%L, %L)';
  v_lift text := $q$select public.lift_map_fog(%L, %L, 'party', 2, %s, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01', %L)$q$;
  v_grants text;
  v_hero uuid; v_second uuid; v_step text[] := '{}';
  v_who text; v_what text; v_json jsonb; v_seen text; v_n integer;
  s constant bigint := 1024 + 12;
begin
  -- Every view has a party of its own; everyone reads those
  create function pg_temp.party_of(p_view uuid) returns uuid language sql as $f$ select md5(p_view::text)::uuid $f$;
  create function pg_temp.party(p_view uuid, p_campaign uuid) returns void language sql as $f$
    insert into public.campaign_content (id, campaign_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
    select pg_temp.party_of(p_view), p_campaign, null, 'party', 'party', 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01'
     where p_campaign is not null and not exists (select 1 from public.campaign_content c where c.id = pg_temp.party_of(p_view))
  $f$;
  create function pg_temp.fog(p_view uuid, p_revision integer, p_seen jsonb default 'null', p_size integer default 1024) returns jsonb language sql as $f$
    select pg_temp.party(p_view, (select c.campaign_id from public.campaign_content c where c.id = p_view and c.kind = 'map_view')) where p_revision = 1;
    select jsonb_build_array(jsonb_build_object('view', p_view, 'group', case when p_revision = 1 then 'p:' || pg_temp.party_of(p_view) end, 'revision', p_revision, 'seen', p_seen, 'iv', encode(decode(repeat('00', 12), 'hex'), 'base64'), 'ciphertext', translate(encode(decode(repeat('00', p_size), 'hex'), 'base64'), E'\n', '')))
  $f$;
  create function pg_temp.sees(p_files text[]) returns jsonb language sql as $f$
    select jsonb_build_object('files', to_jsonb(p_files), 'iv', encode(decode(repeat('00', 12), 'hex'), 'base64'), 'ciphertext', translate(encode(decode(repeat('00', 1024), 'hex'), 'base64'), E'\n', ''))
  $f$;
  -- Everything a member can read of maps and signals
  create function pg_temp.fog_view(p_name text, p_campaign uuid) returns text language plpgsql as $f$
  declare v text;
  begin
    perform set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.uid(p_name), 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', pg_temp.uid(p_name)::text, true);
    set local role authenticated;
    select concat_ws(' ', (select count(*) from public.campaign_content c where c.campaign_id = p_campaign), (select count(*) from public.campaign_map_fogs f where f.campaign_id = p_campaign),
      (select count(*) from public.campaign_map_views f where f.campaign_id = p_campaign), (select count(*) from public.campaign_map_usage f where f.campaign_id = p_campaign),
      (select count(*) from public.media_objects f where f.subject_id = p_campaign), (select count(*) from public.campaign_content_key_grants f where f.campaign_id = p_campaign)) into v;
    reset role;
    perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
    return v || ' | ' || (select count(*) from realtime.messages m where m.topic in ('user:' || pg_temp.uid(p_name), 'campaign:' || p_campaign) and m.payload ->> 'campaign' = p_campaign::text);
  end $f$;
  create function pg_temp.can(p_name text, p_path text) returns text language sql as $f$ select public.can_read_media(pg_temp.uid(p_name), 'campaign-maps', p_path)::text $f$;
  create function pg_temp.picture(p_camp uuid, p_view uuid, p_path text, p_age interval default '0') returns void language sql as $f$
    insert into public.media_objects (bucket_id, object_path, subject_type, subject_id, uploaded_by, byte_size, content_id, created_at) values ('campaign-maps', p_path, 'campaign', p_camp, pg_temp.uid('dm'), 100, p_view, now() - p_age)
  $f$;

  insert into t_users (name) values ('fogdm');
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, last_sign_in_at)
    select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-fogdm@example.test', jsonb_build_object('username', 'rolestestfogdm'), now(), now() from t_users where name = 'fogdm';
  delete from public.campaigns where owner_id in (v_owner, pg_temp.uid('stranger'));
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
    values (v_owner, 'Fog test', 1, decode(repeat('00', 32), 'hex'), 1, decode(repeat('00', 32), 'hex'), repeat('A', 43) || '=', repeat('A', 1579) || '=') returning id into v_camp;
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
    values (pg_temp.uid('stranger'), 'Fog elsewhere', 1, decode(repeat('00', 32), 'hex'), 1, decode(repeat('00', 32), 'hex'), repeat('A', 43) || '=', repeat('A', 1579) || '=') returning id into v_far;
  insert into public.campaign_members (campaign_id, user_id, role) values
    (v_camp, v_owner, 'dm'), (v_camp, pg_temp.uid('fogdm'), 'dm'), (v_camp, pg_temp.uid('player'), 'player'), (v_camp, pg_temp.uid('player2'), 'player'), (v_camp, pg_temp.uid('guest'), 'guest'), (v_far, pg_temp.uid('stranger'), 'dm')
    on conflict do nothing;
  insert into public.campaign_content (id, campaign_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
    select r.id, r.camp, r.author, r.kind, r.vis, 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01'
      from (values (v_map, v_camp, v_owner, 'map', 'gm'), (v_map2, v_camp, v_owner, 'map', 'party'), (v_far_map, v_far, pg_temp.uid('stranger'), 'map', 'gm'), (v_note, v_camp, v_owner, 'note', 'gm')) as r(id, camp, author, kind, vis);

  -- Heads
  foreach v_who in array array['player', 'guest', 'stranger'] loop
    perform pg_temp.expect(v_who || ' makes a view', pg_temp.try_as(v_who, format(v_head, gen_random_uuid(), v_camp, pg_temp.uid(v_who), 'gm')), case v_who when 'stranger' then '23503' else '42501' end);
  end loop;
  perform pg_temp.expect('a view for everyone', left(pg_temp.try_as('dm', format(v_head, gen_random_uuid(), v_camp, v_owner, 'party')), 5), '23514');

  perform pg_temp.party(v_a, v_camp), pg_temp.party(v_b, v_camp);
  -- The player's character is in the party of a
  insert into public.characters (owner_id, campaign_id) values (pg_temp.uid('player'), v_camp) returning id into v_hero;
  insert into public.campaign_party_members (party_id, character_id, campaign_id, status) values (pg_temp.party_of(v_a), v_hero, v_camp, 'active');
  delete from realtime.messages where payload ->> 'campaign' = v_camp::text and topic = 'user:' || pg_temp.uid('player') and payload ->> 'table' = 'characters';
  v_seen := pg_temp.fog_view('player2', v_camp) || pg_temp.fog_view('guest', v_camp) || pg_temp.fog_view('stranger', v_camp);
  perform pg_temp.expect('a view shown at once', pg_temp.try_as('dm', format(v_head, v_a, v_camp, v_owner, 'selected')), '23514 map_view_empty');
  perform pg_temp.expect('view a', pg_temp.try_as('dm', format(v_head, v_a, v_camp, v_owner, 'gm')), 'ok');
  perform pg_temp.expect('view b', pg_temp.try_as('dm', format(v_head, v_b, v_camp, v_owner, 'gm')), 'ok');
  perform pg_temp.expect('far view', pg_temp.try_as('stranger', format(v_head, v_far_view, v_far, pg_temp.uid('stranger'), 'gm')), 'ok');

  -- Who may write
  foreach v_who in array array['player', 'guest', 'stranger'] loop
    foreach v_new in array array[v_map, gen_random_uuid(), v_note] loop
      perform pg_temp.expect(v_who || ' uncovers', pg_temp.try_as(v_who, format(v_save, v_new, pg_temp.fog(v_a, 1))), '42501');
    end loop;
  end loop;
  perform pg_temp.expect('null map', pg_temp.try_as('dm', format(v_save, null, pg_temp.fog(v_a, 1))), '42501');
  perform pg_temp.expect('a DM on a map elsewhere', pg_temp.try_as('dm', format(v_save, v_far_map, pg_temp.fog(v_far_view, 1))), '42501');
  perform pg_temp.expect('a view elsewhere', pg_temp.try_as('dm', format(v_save, v_map, pg_temp.fog(v_far_view, 1))), '22023');
  perform pg_temp.expect('a note as view', pg_temp.try_as('dm', format(v_save, v_map, pg_temp.fog(v_note, 1))), '22023');
  perform pg_temp.expect('a map players still see', pg_temp.try_as('dm', format(v_save, v_map2, pg_temp.fog(v_a, 1))), '23514 map_visible');
  foreach v_what in array array['insert into public.campaign_map_views (id, campaign_id, revision, iv, ciphertext) select view_id, campaign_id, 1, iv, ciphertext from public.campaign_map_fogs', 'update public.campaign_map_fogs set revision = 1', 'delete from public.campaign_map_fogs', 'delete from public.campaign_map_views', 'update public.campaign_map_views set revision = 9',
    format('select private.tell_map_fog(%L, null)', v_camp), format('select private.map_row_bytes(%L)', v_camp)] loop
    perform pg_temp.expect(v_what, pg_temp.try_as('dm', v_what), '42501');
  end loop;

  -- Malformed
  for v_json in values ('[]'::jsonb), ('{}'), ('null'), ('[null]'), (pg_temp.fog(v_a, 0)), (pg_temp.fog(v_a, 1) || pg_temp.fog(v_a, 1)),
      (jsonb_build_array(pg_temp.fog(v_a, 1) -> 0 || '{"map": "x"}')), (jsonb_build_array((pg_temp.fog(v_a, 1) -> 0) - 'seen')), (jsonb_build_array((pg_temp.fog(v_a, 1) -> 0) - 'group')), (jsonb_build_array(pg_temp.fog(v_a, 1) -> 0 || '{"group": null}')), (jsonb_build_array(pg_temp.fog(v_a, 1) -> 0 || '{"view": "x"}')),
      (pg_temp.fog(v_a, 1, '{}')), (pg_temp.fog(v_a, 1, '[]')), (pg_temp.fog(v_a, 1, '{"files": ["x"]}')), (pg_temp.fog(v_a, 1, pg_temp.sees('{}'))), (pg_temp.fog(v_a, 1, pg_temp.sees('{nowhere}'))),
      (pg_temp.fog(v_a, 1, '{"files": [1]}')), (pg_temp.fog(v_a, 1, '{"files": [], "x": 1}')), ((select jsonb_agg(pg_temp.fog(gen_random_uuid(), 1) -> 0) from generate_series(1, 13))) loop
    perform pg_temp.expect('malformed ' || left(v_json::text, 60), pg_temp.try_as('dm', format(v_save, v_map, v_json)), '22023');
  end loop;
  perform pg_temp.expect('a fog of odd size', left(pg_temp.try_as('dm', format(v_save, v_map, pg_temp.fog(v_a, 1, 'null', 1000))), 5), '23514');
  perform pg_temp.expect('nothing is stored', (select count(*)::text from public.campaign_map_fogs f where f.campaign_id = v_camp), '0');

  -- First stroke: both groups, only a sees something
  perform pg_temp.picture(v_camp, v_a, 'a1'), pg_temp.picture(v_camp, v_a, 'a2'), pg_temp.picture(v_camp, v_a, 'old', '2 days'), pg_temp.picture(v_camp, v_a, 'running'), pg_temp.picture(v_camp, v_map, 'whole'), pg_temp.picture(v_camp, v_b, 'b1');
  perform pg_temp.expect('pictures of another view', pg_temp.try_as('dm', format(v_save, v_map, pg_temp.fog(v_a, 1, pg_temp.sees('{b1}')))), '22023');
  perform pg_temp.expect('pictures of the map', pg_temp.try_as('dm', format(v_save, v_map, pg_temp.fog(v_a, 1, pg_temp.sees('{whole}')))), '22023');
  delete from realtime.messages where payload ->> 'campaign' = v_camp::text and payload ->> 'table' = 'campaign_content' and topic = 'user:' || pg_temp.uid('player');
  update public.campaign_content set updated_at = now() - interval '1 minute' where id in (v_a, v_b);
  perform pg_temp.expect('shown before anything is uncovered', pg_temp.try_as('dm', format(v_show, v_a)), '23514 map_view_empty');
  perform pg_temp.expect('first stroke', pg_temp.try_as('dm', format(v_save, v_map, pg_temp.fog(v_a, 1, pg_temp.sees('{a1,a2}')) || pg_temp.fog(v_b, 1))), 'ok');
  perform pg_temp.expect('room', (select u.bytes::text from public.campaign_map_usage u where u.campaign_id = v_camp), (3 * s + 600)::text);
  -- The group still can't tell that there is a map
  perform pg_temp.expect('before the head is shown', split_part(pg_temp.fog_view('player', v_camp), ' |', 1) || pg_temp.can('player', 'a1'), '3 0 0 0 0 0false');
  perform pg_temp.expect('b stays covered', pg_temp.try_as('dm', format(v_show, v_b)), '23514 map_view_empty');
  insert into public.campaign_content_key_grants (content_id, campaign_id, key_version, recipient_kind, recipient_id, wrapped_key)
    select v_a, v_camp, 2, 'user', pg_temp.uid('player'), g.wrapped_key from (select decode(repeat('00', 1200), 'hex') as wrapped_key) g;
  perform pg_temp.expect('a is shown', pg_temp.try_as('dm', format(v_show, v_a)), 'ok');
  perform pg_temp.expect('a save deletes only what it replaces', (select string_agg(m.object_path, ' ' order by m.object_path) from public.media_objects m where m.subject_id = v_camp), 'a1 a2 b1 old running whole');
  -- What each one reads: contents, fogs, views, room, files, grants | signals
  perform pg_temp.expect('player', split_part(pg_temp.fog_view('player', v_camp), ' |', 1) || ' ' || (select string_agg(distinct m.payload ->> 'table', ' ') from realtime.messages m where m.topic = 'user:' || pg_temp.uid('player') and m.payload ->> 'campaign' = v_camp::text and m.payload ->> 'table' <> 'campaign_members'), '4 0 1 0 0 1 campaign_content');
  perform pg_temp.expect('others notice nothing', pg_temp.fog_view('player2', v_camp) || pg_temp.fog_view('guest', v_camp) || pg_temp.fog_view('stranger', v_camp), v_seen);
  foreach v_who in array array['player', 'player2', 'guest', 'stranger'] loop
    perform pg_temp.expect(v_who || ' opens files', pg_temp.can(v_who, 'a1') || pg_temp.can(v_who, 'whole') || pg_temp.can(v_who, 'b1') || pg_temp.can(v_who, 'running'), case v_who when 'player' then 'true' else 'false' end || 'falsefalsefalse');
  end loop;
  perform pg_temp.expect('a DM opens files', pg_temp.can('fogdm', 'a1') || pg_temp.can('fogdm', 'whole'), 'truetrue');

  -- The group is asked again at every reading, whatever keys are left: view, picture, keys
  create function pg_temp.sees_a(p_name text) returns text language sql as $f$
    select split_part(pg_temp.fog_view(p_name, (select f.campaign_id from public.campaign_map_fogs f, public.media_objects m where m.object_path = 'a1' and f.view_id = m.content_id)), ' ', 3) || ' ' || pg_temp.can(p_name, 'a1')
      || ' ' || (select count(*) from public.campaign_content_key_grants g, public.media_objects m where m.object_path = 'a1' and g.content_id = m.content_id and g.recipient_id = pg_temp.uid(p_name))
  $f$;
  foreach v_what in array array[
    'complete', $q$update public.characters set status = 'complete' where id = %1$L$q$, '1 true 1',
    'draft', $q$update public.characters set status = 'draft' where id = %1$L$q$, '1 true 1',
    'set inactive', $q$insert into public.campaign_inactive_characters (character_id, campaign_id) values (%1$L, %3$L)$q$, '1 true 1',
    'the whole party inactive', $q$insert into public.campaign_party_settings (party_id, campaign_id, inactive_since) values (%5$L, %3$L, now()) on conflict (party_id) do update set inactive_since = now()$q$, '1 true 1',
    'a second character in another party', $q$insert into public.campaign_party_members (party_id, character_id, campaign_id, status) values (%4$L, %2$L, %3$L, 'active')$q$, '1 true 1',
    'moved to another party', $q$with gone as (delete from public.campaign_party_members where character_id = %1$L) insert into public.campaign_party_members (party_id, character_id, campaign_id, status) values (%4$L, %1$L, %3$L, 'active')$q$, '0 false 1',
    'left the party', $q$delete from public.campaign_party_members where character_id = %1$L$q$, '0 false 1',
    'left with one of two', $q$with gone as (delete from public.campaign_party_members where character_id = %1$L) insert into public.campaign_party_members (party_id, character_id, campaign_id, status) values (%5$L, %2$L, %3$L, 'active')$q$, '1 true 1',
    'only asked to join', $q$with gone as (delete from public.campaign_party_members where character_id = %1$L) insert into public.campaign_party_members (party_id, character_id, campaign_id, status) values (%5$L, %2$L, %3$L, 'requested')$q$, '0 false 1',
    'the character left the campaign', $q$update public.characters set campaign_id = null where id = %1$L$q$, '0 false 1',
    'the character is gone', $q$delete from public.characters where id = %1$L$q$, '0 false 1',
    'the character became an NPC', $q$update public.characters set kind = 'npc' where id = %1$L$q$, '0 false 1'
  ] loop
    -- Three texts each: what, how, and what is read then
    v_step := v_step || v_what;
    continue when cardinality(v_step) < 3;
    begin
      insert into public.characters (owner_id, campaign_id) values (pg_temp.uid('player'), v_camp) returning id into v_second;
      execute format(v_step[2], v_hero, v_second, v_camp, pg_temp.party_of(v_b), pg_temp.party_of(v_a));
      perform pg_temp.expect(v_step[1], pg_temp.sees_a('player'), v_step[3]);
      perform pg_temp.expect('a DM loses nothing', pg_temp.sees_a('fogdm'), '1 true 0');
      raise exception 'undone' using errcode = 'P0999';
    exception when sqlstate 'P0999' then
      v_step := '{}';
    end;
  end loop;
  delete from public.campaign_party_members where character_id = v_hero;
  perform pg_temp.expect('out of the party', pg_temp.sees_a('player'), '0 false 1');
  insert into public.campaign_party_members (party_id, character_id, campaign_id, status) values (pg_temp.party_of(v_a), v_hero, v_camp, 'active');
  perform pg_temp.expect('back in the party', pg_temp.sees_a('player'), '1 true 1');
  -- Groups of one character; a party of somebody else's is none of theirs
  perform pg_temp.expect('one character', private.plays_in_group(v_camp, pg_temp.uid('player'), 'c:' || v_hero) || ' ' || private.plays_in_group(v_camp, pg_temp.uid('player2'), 'c:' || v_hero) || ' ' || private.plays_in_group(v_far, pg_temp.uid('player'), 'c:' || v_hero)
    || ' ' || private.plays_in_group(v_camp, pg_temp.uid('player2'), 'p:' || pg_temp.party_of(v_a)) || ' ' || private.plays_in_group(v_camp, pg_temp.uid('player'), 'p:' || pg_temp.party_of(v_b)), 'true false false false false');
  perform pg_temp.expect('nobody asks for others', pg_temp.try_as('player', format('select private.plays_in_group(%L, %L, %L)', v_camp, pg_temp.uid('player2'), 'c:' || v_hero)), '42501');

  -- Two DMs, and all or nothing
  v_new := gen_random_uuid();
  perform pg_temp.expect('a second view', pg_temp.try_as('fogdm', format(v_head, v_new, v_camp, pg_temp.uid('fogdm'), 'gm')), 'ok');
  perform pg_temp.expect('for the same group', pg_temp.try_as('fogdm', format(v_save, v_map, jsonb_build_array(pg_temp.fog(v_new, 1) -> 0 || jsonb_build_object('group', 'p:' || pg_temp.party_of(v_a))))), '40001 revision_conflict');
  foreach v_what in array array['p:' || gen_random_uuid(), 'c:' || gen_random_uuid(), 'c:' || pg_temp.party_of(v_a), 'p:' || v_note, 'p:' || pg_temp.party_of(v_far_view), 'x', ''] loop
    perform pg_temp.expect('for ' || v_what, pg_temp.try_as('dm', format(v_save, v_map, jsonb_build_array(pg_temp.fog(v_new, 1) -> 0 || jsonb_build_object('group', v_what)))), '23514 map_group_gone');
  end loop;
  perform pg_temp.expect('a view changes its group', pg_temp.try_as('dm', format(v_save, v_map, jsonb_build_array(pg_temp.fog(v_a, 2) -> 0 || jsonb_build_object('group', 'p:' || pg_temp.party_of(v_b))))), '22023');
  delete from public.campaign_content where id = v_new;
  perform pg_temp.expect('second DM', pg_temp.try_as('fogdm', format(v_save, v_map, pg_temp.fog(v_a, 2))), 'ok');
  perform pg_temp.expect('too late', pg_temp.try_as('dm', format(v_save, v_map, pg_temp.fog(v_b, 2) || pg_temp.fog(v_a, 2))), '40001 revision_conflict');
  perform pg_temp.expect('first again', pg_temp.try_as('dm', format(v_save, v_map, pg_temp.fog(v_a, 1))), '40001 revision_conflict');
  perform pg_temp.expect('revisions', (select f.revision || ' ' || w.revision from public.campaign_map_fogs f join public.campaign_map_views w on w.id = f.view_id where f.view_id = v_a) || ' ' || (select f.revision from public.campaign_map_fogs f where f.view_id = v_b), '2 1 1');
  update public.campaign_content set visibility = 'gm' where id = v_map2;
  perform pg_temp.expect('a fog moves to another map', pg_temp.try_as('dm', format(v_save, v_map2, pg_temp.fog(v_a, 3))), '40001 revision_conflict');

  -- Covering again, in a campaign far over its room and with a row that grows; pictures are refused as before, also right after it
  update public.campaign_map_usage set bytes = bytes + 2 * (private.current_plan_limits()).campaign_map_bytes where campaign_id = v_camp;
  perform pg_temp.expect('covering without room', pg_temp.try_as('dm', format(v_save, v_map, pg_temp.fog(v_a, 3, pg_temp.sees('{a1}'), 4096))), 'ok');
  perform pg_temp.expect('counted all the same', (select (u.bytes - 2 * (private.current_plan_limits()).campaign_map_bytes)::text from public.campaign_map_usage u where u.campaign_id = v_camp), (3 * s + 500 + 3072)::text);
  begin
    perform public.reserve_media(v_owner, 'campaign-maps', v_owner || '/full.bin', 100, v_camp, v_a);
    raise exception 'Pictures of views grow past the room';
  exception when sqlstate 'PT413' then null;
  end;
  update public.campaign_map_usage set bytes = bytes - 2 * (private.current_plan_limits()).campaign_map_bytes where campaign_id = v_camp;
  perform pg_temp.expect('covered picture', pg_temp.can('player', 'a1') || pg_temp.can('player', 'a2') || pg_temp.can('dm', 'a2'), 'truefalsefalse');
  perform pg_temp.expect('and queued', (select string_agg(r.object_path, ' ') from public.media_removals r where r.object_path in ('old', 'running', 'a1', 'a2')), 'a2');
  perform pg_temp.expect('one signal', (select count(*)::text from realtime.messages m where m.topic = 'user:' || pg_temp.uid('player') and m.payload ->> 'campaign' = v_camp::text and m.payload ->> 'table' = 'campaign_map_views'), '1');
  perform pg_temp.expect('all covered', pg_temp.try_as('dm', format(v_save, v_map, pg_temp.fog(v_a, 4, '{"files": []}'))), 'ok');
  perform pg_temp.expect('no view', (select count(*)::text from public.campaign_map_views where campaign_id = v_camp) || pg_temp.can('player', 'a1'), '0false');
  perform pg_temp.expect('open again', pg_temp.try_as('dm', format(v_save, v_map, pg_temp.fog(v_a, 5, pg_temp.sees('{running}')))), 'ok');
  perform pg_temp.expect('picture again', pg_temp.can('player', 'running'), 'true');

  -- Nightly totals
  update public.campaign_map_usage set bytes = 1 where campaign_id = v_camp;
  -- Without real files the check would drop the entries, so only its sum is asked here
  perform pg_temp.expect('nightly sum', private.map_row_bytes(v_camp)::text, (3 * s)::text);
  update public.campaign_map_usage set bytes = 3 * s + 300 where campaign_id = v_camp;

  -- The nightly run, with the files these rows name: unnamed pictures and heads without fog go after a day
  insert into storage.objects (bucket_id, name, metadata) select m.bucket_id, m.object_path, jsonb_build_object('size', 100) from public.media_objects m where m.subject_id = v_camp;
  v_new := gen_random_uuid();
  perform pg_temp.expect('a head without fog', pg_temp.try_as('dm', format(v_head, v_new, v_camp, v_owner, 'gm')), 'ok');
  perform private.reconcile_media();
  perform pg_temp.expect('after a night', (select string_agg(m.object_path, ' ' order by m.object_path) from public.media_objects m where m.subject_id = v_camp) || (select count(*) from public.campaign_content c where c.id = v_new), 'b1 running whole1');
  perform pg_temp.expect('queued by night', (select string_agg(r.object_path, ' ' order by r.object_path) from public.media_removals r where r.object_path in ('old', 'running', 'a2', 'b1')), 'a2 old');
  update public.media_objects set created_at = now() - interval '2 days' where subject_id = v_camp;
  update public.campaign_content set created_at = now() - interval '2 days' where campaign_id = v_camp;
  perform private.reconcile_media();
  perform pg_temp.expect('after a day', (select string_agg(m.object_path, ' ' order by m.object_path) from public.media_objects m where m.subject_id = v_camp) || (select count(*) from public.campaign_content c where c.campaign_id = v_camp and c.kind = 'map_view'), 'running whole2');
  perform pg_temp.expect('room after a night', (select u.bytes::text from public.campaign_map_usage u where u.campaign_id = v_camp), (3 * s + 200)::text);

  -- Leaving: the row, the view and the pictures are closed at once
  delete from public.campaign_members where campaign_id = v_camp and user_id = pg_temp.uid('player');
  perform pg_temp.expect('left', split_part(pg_temp.fog_view('player', v_camp), ' |', 1) || pg_temp.can('player', 'running'), '0 0 0 0 0 0false');

  -- Lifting: while there is fog nobody shows the whole map by the usual way; then all at once or nothing
  update public.campaign_content set updated_at = now() - interval '1 minute' where campaign_id = v_camp;
  v_new := gen_random_uuid();
  perform pg_temp.expect('view of the second map', pg_temp.try_as('dm', format(v_head, v_new, v_camp, v_owner, 'gm')), 'ok');
  perform pg_temp.picture(v_camp, v_new, 'c1');
  perform pg_temp.expect('fog on the second map', pg_temp.try_as('dm', format(v_save, v_map2, pg_temp.fog(v_new, 1, pg_temp.sees('{c1}')))), 'ok');
  v_grants := (select jsonb_build_array(jsonb_build_object('recipientKind', 'campaign', 'recipientId', v_camp, 'campaignKeyVersion', 1, 'wrappedKey', translate(encode(decode(repeat('00', 60), 'hex'), 'base64'), E'\n', '')))::text);
  foreach v_what in array array['party', 'selected'] loop
    perform pg_temp.expect('fog and ' || v_what, pg_temp.try_as('dm', format('update public.campaign_content set visibility = %L, key_version = 2, revision = 2 where id = %L', v_what, v_map2)), '23514 map_fog');
  end loop;
  perform pg_temp.expect('a map with fog is still edited', pg_temp.try_as('dm', format('update public.campaign_content set revision = 2 where id = %L', v_map2)), 'ok');
  update public.campaign_content set updated_at = now() - interval '1 minute' where id = v_map2;
  foreach v_who in array array['player2', 'guest', 'stranger'] loop
    perform pg_temp.expect(v_who || ' lifts', pg_temp.try_as(v_who, format(v_lift, v_camp, v_map2, 3, v_grants)), '42501');
  end loop;
  perform pg_temp.expect('lifts elsewhere', pg_temp.try_as('dm', format(v_lift, v_far, v_map2, 3, v_grants)), '42501');
  perform pg_temp.expect('lifts too late', pg_temp.try_as('dm', format(v_lift, v_camp, v_map2, 2, v_grants)), '40001 revision_conflict');
  perform pg_temp.expect('lifts without keys', pg_temp.try_as('dm', format(v_lift, v_camp, v_map2, 3, '[]')), '23514 grants_missing');
  perform pg_temp.expect('nothing lifted', (select count(*)::text from public.campaign_map_views w where w.id = v_new) || (select c.visibility from public.campaign_content c where c.id = v_map2), '1gm');
  perform pg_temp.expect('lifted by another DM', pg_temp.try_as('fogdm', format(v_lift, v_camp, v_map2, 3, v_grants)), 'ok');
  perform pg_temp.expect('no fog left', (select count(*) from public.campaign_content c where c.id = v_new) || ' ' || (select count(*) from public.campaign_map_fogs f where f.map_id = v_map2) || ' ' || (select count(*) from public.media_objects m where m.content_id = v_new)
    || (select c.visibility from public.campaign_content c where c.id = v_map2), '0 0 0party');
  perform pg_temp.expect('other maps keep their fog', (select count(*)::text from public.campaign_map_fogs f where f.map_id = v_map), '2');

  -- At most twelve groups
  for v_n in 1..10 loop
    v_new := gen_random_uuid();
    perform pg_temp.try_as('dm', format(v_head, v_new, v_camp, v_owner, 'gm'));
    perform pg_temp.expect('group ' || v_n, pg_temp.try_as('dm', format(v_save, v_map, pg_temp.fog(v_new, 1))), 'ok');
  end loop;
  v_new := gen_random_uuid();
  perform pg_temp.try_as('dm', format(v_head, v_new, v_camp, v_owner, 'gm'));
  perform pg_temp.expect('group 13', pg_temp.try_as('dm', format(v_save, v_map, pg_temp.fog(v_new, 1))), 'PT413 map_groups');
  update private.map_action_counts set amount = 240 where campaign_id = v_camp and action = 'fog';
  perform pg_temp.expect('too fast', pg_temp.try_as('dm', format(v_save, v_map, pg_temp.fog(v_b, 2))), 'PT429 map_fog');
  update private.map_action_counts set amount = 0 where campaign_id = v_camp;
  update public.campaigns set is_archived = true where id = v_camp;
  perform pg_temp.expect('archived', pg_temp.try_as('dm', format(v_save, v_map, pg_temp.fog(v_b, 2))), '23514 campaign_inactive');
  update public.campaigns set is_archived = false where id = v_camp;

  -- With its party a view is closed at once, also for those who could read it; the others stay
  update public.campaign_content set visibility = 'selected', key_version = 2 where id = v_a and visibility = 'gm';
  insert into public.campaign_members (campaign_id, user_id, role) values (v_camp, pg_temp.uid('player'), 'player') on conflict do nothing;
  insert into public.campaign_content_key_grants (content_id, campaign_id, key_version, recipient_kind, recipient_id, wrapped_key)
    values (v_a, v_camp, 2, 'user', pg_temp.uid('player'), decode(repeat('00', 1200), 'hex')) on conflict do nothing;
  perform pg_temp.expect('back in the campaign, not yet in the party', pg_temp.can('player', 'running'), 'false');
  insert into public.characters (owner_id, campaign_id) values (pg_temp.uid('player'), v_camp) returning id into v_hero;
  insert into public.campaign_party_members (party_id, character_id, campaign_id, status) values (pg_temp.party_of(v_a), v_hero, v_camp, 'active');
  perform pg_temp.expect('before', pg_temp.can('player', 'running'), 'true');
  foreach v_who in array array['player', 'guest', 'stranger'] loop
    perform pg_temp.expect(v_who || ' deletes a party', pg_temp.try_as(v_who, format('delete from public.campaign_content where id = %L', pg_temp.party_of(v_a))), 'nothing');
  end loop;
  v_n := (select count(*) from public.campaign_map_fogs where campaign_id = v_camp);
  perform pg_temp.expect('a DM deletes the party', pg_temp.try_as('dm', format('delete from public.campaign_content where id = %L', pg_temp.party_of(v_a))), 'ok');
  perform pg_temp.expect('its view is closed', (select count(*) from public.campaign_content where id = v_a) || ' ' || (select count(*) from public.campaign_map_views where id = v_a) || ' ' || (select count(*) from public.media_objects where content_id = v_a)
    || pg_temp.can('player', 'running') || (v_n - (select count(*) from public.campaign_map_fogs where campaign_id = v_camp)), '0 0 0false1');

  -- The same with a character of nobody's party
  v_solo := gen_random_uuid();
  insert into public.characters (owner_id, campaign_id, status) values (pg_temp.uid('player2'), v_camp, 'complete') returning id into v_char;
  perform pg_temp.try_as('dm', format(v_head, v_solo, v_camp, v_owner, 'gm'));
  perform pg_temp.expect('fog for a character', pg_temp.try_as('dm', format(v_save, v_map, jsonb_build_array(pg_temp.fog(v_solo, 1) -> 0 || jsonb_build_object('group', 'c:' || v_char)))), 'ok');
  delete from public.characters where id = v_char;
  perform pg_temp.expect('goes with it', (select count(*)::text from public.campaign_content where id = v_solo), '0');

  -- And with one that leaves the campaign, whoever takes it out and however many leave at once
  for v_n in 1..2 loop
    v_solo := gen_random_uuid();
    insert into public.characters (owner_id, campaign_id, status) values (pg_temp.uid('player2'), v_camp, 'complete') returning id into v_char;
    perform pg_temp.try_as('dm', format(v_head, v_solo, v_camp, v_owner, 'gm'));
    perform pg_temp.expect('fog for character ' || v_n, pg_temp.try_as('dm', format(v_save, v_map, jsonb_build_array(pg_temp.fog(v_solo, 1) -> 0 || jsonb_build_object('group', 'c:' || v_char)))), 'ok');
    if v_n = 1 then
      update public.characters set campaign_id = null where id = v_char;
      perform pg_temp.expect('left with its view', (select count(*)::text from public.campaign_map_fogs where group_key = 'c:' || v_char), '0');
    end if;
  end loop;
  v_n := (select count(*) from public.campaign_map_fogs where campaign_id = v_camp and group_key like 'p:%');
  update public.characters set campaign_id = null where campaign_id = v_camp;
  perform pg_temp.expect('all have left', (select string_agg(distinct left(group_key, 2), '') || (count(*) - v_n) from public.campaign_map_fogs where campaign_id = v_camp), 'p:0');
  v_solo := gen_random_uuid();
  perform pg_temp.try_as('dm', format(v_head, v_solo, v_camp, v_owner, 'gm'));
  perform pg_temp.expect('fog for one who left', pg_temp.try_as('dm', format(v_save, v_map, jsonb_build_array(pg_temp.fog(v_solo, 1) -> 0 || jsonb_build_object('group', 'c:' || v_char)))), '23514 map_group_gone');
  delete from public.campaign_content where id = v_solo;

  -- Taking back pictures of a refused save: own ones that no view in force names
  perform pg_temp.picture(v_camp, v_b, 'late');
  perform pg_temp.picture(v_camp, v_b, 'named');
  perform pg_temp.picture(v_camp, v_map, 'drawn');
  update public.campaign_map_fogs set files = files || '{named}' where view_id = v_b;
  v_what := format('select public.take_back_view_files(%L, %L)', v_camp, '{late,named,drawn,nothing}');
  foreach v_who in array array['player2', 'guest', 'stranger'] loop
    perform pg_temp.expect(v_who || ' takes back', pg_temp.try_as(v_who, v_what), '42501');
  end loop;
  perform pg_temp.expect('another DM takes back', pg_temp.try_as('fogdm', v_what), 'ok');
  perform pg_temp.expect('other people''s pictures stay', (select count(*)::text from public.media_objects where object_path in ('late', 'named', 'drawn')), '3');
  perform pg_temp.expect('takes back', pg_temp.try_as('dm', v_what), 'ok');
  perform pg_temp.expect('only what is not in force', (select string_agg(object_path, ' ' order by object_path) from public.media_objects where object_path in ('late', 'named', 'drawn')), 'drawn named');
  perform pg_temp.expect('and it is queued', (select string_agg(object_path, ' ') from public.media_removals where object_path in ('late', 'named', 'drawn')), 'late');

  -- Deleting
  perform pg_temp.expect('a DM deletes the map', pg_temp.try_as('dm', format('delete from public.campaign_content where id = %L', v_map)), 'ok');
  perform pg_temp.expect('views, pictures and room are gone', (select count(*) from public.campaign_map_fogs where campaign_id = v_camp) || ' ' || (select count(*) from public.campaign_map_views where campaign_id = v_camp) || ' '
    || (select count(*) from public.campaign_content where campaign_id = v_camp and kind = 'map_view' and id <> v_new) || ' ' || (select count(*) from public.media_objects where subject_id = v_camp) || ' ' || (select bytes from public.campaign_map_usage where campaign_id = v_camp), '0 0 0 0 0');
  perform pg_temp.expect('fog elsewhere', pg_temp.try_as('stranger', format(v_save, v_far_map, pg_temp.fog(v_far_view, 1))), 'ok');
  delete from public.campaigns where id = v_far;
  perform pg_temp.expect('a deleted campaign', (select count(*)::text from public.campaign_map_fogs where campaign_id = v_far), '0');
  -- A campaign that goes with fog for a character: it leaves and is closed in the same step
  v_map := gen_random_uuid();
  v_solo := gen_random_uuid();
  insert into public.characters (owner_id, campaign_id, status) values (pg_temp.uid('player2'), v_camp, 'complete') returning id into v_char;
  insert into public.campaign_content (id, campaign_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
    select v, v_camp, v_owner, k, 'gm', 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01' from (values (v_map, 'map'), (v_solo, 'map_view')) x (v, k);
  perform pg_temp.expect('fog before the end', pg_temp.try_as('dm', format(v_save, v_map, jsonb_build_array(pg_temp.fog(v_solo, 1) -> 0 || jsonb_build_object('group', 'c:' || v_char)))), 'ok');
  delete from public.campaigns where id = v_camp;
  perform pg_temp.expect('the campaign is gone, the character stays', (select count(*) from public.campaign_map_fogs where campaign_id = v_camp) || ' ' || (select count(*) from public.characters where id = v_char), '0 1');
  raise notice 'Fog stays with its group.';
end
$test$;

-- Figures on maps: DM roles write all, a group's players read their copy and move their own characters, and nothing they
-- can read tells of what stands in the fog. Two groups: `player` leads Mira in A and B, `player2` leads Tom in B.
do $test$
declare
  v_owner uuid := pg_temp.uid('dm');
  v_camp uuid; v_far uuid;
  v_a text; v_b text; v_n integer; v_mv jsonb; v_who text; v_what text; v_json jsonb; v_ok jsonb;
begin
  create temp table t_f (n text primary key, id uuid not null default gen_random_uuid());
  insert into t_f (n) values ('mira'), ('tom'), ('A'), ('B'), ('C'), ('M'), ('W'), ('X'), ('VA'), ('VB'), ('VC'), ('VW'), ('BM'), ('BW'), ('BX'), ('BF'), ('F');
  create function pg_temp.f(p_n text) returns uuid language sql as $f$ select id from t_f where n = p_n $f$;
  create function pg_temp.zeros(p_n integer) returns text language sql immutable as $f$ select translate(encode(decode(repeat('00', p_n), 'hex'), 'base64'), E'\n', '') $f$;
  create function pg_temp.content(p_camp uuid, p_n text, p_kind text, p_vis text) returns text language sql as $f$
    select format($q$insert into public.campaign_content (id, campaign_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
      values (%L, %L, (select auth.uid()), %L, %L, 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01')$q$, pg_temp.f(p_n), p_camp, p_kind, p_vis) $f$;
  -- One step of the fog; `p_g` the group with the first one
  create function pg_temp.stroke(p_v text, p_rev integer, p_g text default null) returns jsonb language sql as $f$
    select jsonb_build_array(jsonb_build_object('view', pg_temp.f(p_v), 'group', 'p:' || pg_temp.f(p_g), 'revision', p_rev, 'seen', null, 'iv', pg_temp.zeros(12), 'ciphertext', pg_temp.zeros(1024))) $f$;
  create function pg_temp.new_copy() returns jsonb language sql as $f$ select jsonb_build_object('key', 0, 'iv', pg_temp.zeros(12), 'ciphertext', pg_temp.zeros(4096)) $f$;
  create function pg_temp.board(p_b text, p_rev integer) returns jsonb language sql as $f$ select jsonb_build_object('id', pg_temp.f(p_b), 'revision', p_rev, 'iv', pg_temp.zeros(12), 'ciphertext', pg_temp.zeros(4096)) $f$;
  create function pg_temp.of_sheet(p_s text, p_fog integer, p_seen jsonb) returns jsonb language sql as $f$ select jsonb_build_array(jsonb_build_object('sheet', pg_temp.f(p_s), 'fog', p_fog, 'seen', p_seen)) $f$;
  create function pg_temp.moves_of(p_s text, p_c text) returns jsonb language sql as $f$
    select coalesce(jsonb_agg(jsonb_build_object('sheet', m.sheet_id, 'character', m.character_id, 'move', m.move_id)), '[]') from public.campaign_map_moves m where m.sheet_id = pg_temp.f(p_s) and m.character_id = pg_temp.f(p_c) $f$;
  create function pg_temp.figures(p_u text, p_m text, p_board jsonb, p_copies jsonb, p_taken jsonb default '[]', p_fog jsonb default null, p_drop boolean default false) returns text language sql as $f$
    select pg_temp.try_as(p_u, format('select public.save_map_board(%L, %L, %L, %L, %L, %L)', pg_temp.f(p_m), p_board, p_copies, p_taken, p_fog, p_drop)) $f$;
  create function pg_temp.move(p_u text, p_s text, p_c text) returns text language sql as $f$
    select pg_temp.try_as(p_u, format($q$select public.move_map_figure(%L, %L, 0, decode(repeat('00', 12), 'hex'), decode(repeat('00', 272), 'hex'))$q$, pg_temp.f(p_s), pg_temp.f(p_c))) $f$;
  create function pg_temp.lift(p_u text, p_m text, p_drop boolean) returns text language sql as $f$
    select pg_temp.try_as(p_u, format($q$select public.lift_map_fog(%L, %L, 'party', 2, %s, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01', %L, %L)$q$, c.campaign_id, c.id, c.revision + 1,
      jsonb_build_array(jsonb_build_object('recipientKind', 'campaign', 'recipientId', c.campaign_id, 'campaignKeyVersion', 1, 'wrappedKey', pg_temp.zeros(60))), p_drop)) from public.campaign_content c where c.id = pg_temp.f(p_m) $f$;
  -- Everything a member reads of figures and content, whole rows with xmin, and every signal
  create function pg_temp.figure_view(p_name text, p_camp uuid) returns text language plpgsql as $f$
  declare v text;
  begin
    perform set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.uid(p_name), 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', pg_temp.uid(p_name)::text, true);
    set local role authenticated;
    select concat_ws(' # ', (select string_agg(g::text || g.xmin::text, ';' order by g.sheet_id) from public.campaign_map_figures g), (select string_agg(m::text, ';' order by m.move_id) from public.campaign_map_moves m),
      (select count(*) from public.campaign_map_boards), (select count(*) from public.campaign_map_fogs), (select count(*) from public.campaign_map_usage), (select string_agg(c::text || c.xmin::text, ';' order by c.id) from public.campaign_content c),
      (select string_agg(u::text, ';' order by u::text) from public.storage_usage u)) into v;
    reset role;
    perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
    return v || ' # ' || (select count(*) from realtime.messages m where m.topic in ('user:' || pg_temp.uid(p_name), 'campaign:' || p_camp));
  end $f$;
  create function pg_temp.sheets(p_name text) returns text language plpgsql as $f$
  declare v uuid[];
  begin
    perform set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.uid(p_name), 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', pg_temp.uid(p_name)::text, true);
    set local role authenticated;
    v := array(select g.sheet_id from public.campaign_map_figures g);
    reset role;
    perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
    return coalesce((select string_agg(i.n, ',' order by i.n) from t_f i where i.id = any (v)), '-');
  end $f$;
  create function pg_temp.heard(p_name text) returns integer language sql as $f$ select count(*)::integer from realtime.messages m where m.topic = 'user:' || pg_temp.uid(p_name) and m.payload ->> 'table' = 'campaign_map_figures' $f$;

  delete from public.campaigns where owner_id in (v_owner, pg_temp.uid('stranger'));
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
    values (v_owner, 'Figures test', 1, decode(repeat('00', 32), 'hex'), 1, decode(repeat('00', 32), 'hex'), repeat('A', 43) || '=', repeat('A', 1579) || '=') returning id into v_camp;
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
    values (pg_temp.uid('stranger'), 'Figures elsewhere', 1, decode(repeat('00', 32), 'hex'), 1, decode(repeat('00', 32), 'hex'), repeat('A', 43) || '=', repeat('A', 1579) || '=') returning id into v_far;
  insert into public.campaign_members (campaign_id, user_id, role) values
    (v_camp, v_owner, 'dm'), (v_camp, pg_temp.uid('fogdm'), 'dm'), (v_camp, pg_temp.uid('player'), 'player'), (v_camp, pg_temp.uid('player2'), 'player'), (v_camp, pg_temp.uid('guest'), 'guest'), (v_far, pg_temp.uid('stranger'), 'dm')
    on conflict do nothing;
  insert into public.characters (id, owner_id, campaign_id) values (pg_temp.f('mira'), pg_temp.uid('player'), v_camp), (pg_temp.f('tom'), pg_temp.uid('player2'), v_camp);
  foreach v_what in array array['A', 'B', 'C'] loop execute pg_temp.content(v_camp, v_what, 'party', 'party'); end loop;
  execute pg_temp.content(v_camp, 'M', 'map', 'gm');
  execute pg_temp.content(v_camp, 'W', 'map', 'party');
  execute pg_temp.content(v_camp, 'X', 'map', 'gm');
  execute pg_temp.content(v_far, 'F', 'map', 'gm');
  execute pg_temp.content(v_far, 'BF', 'map_board', 'gm');
  foreach v_what in array array['VA', 'VB', 'VC', 'VW'] loop execute pg_temp.content(v_camp, v_what, 'map_view', 'gm'); end loop;
  insert into public.campaign_party_members (party_id, character_id, campaign_id, status) values
    (pg_temp.f('A'), pg_temp.f('mira'), v_camp, 'active'), (pg_temp.f('B'), pg_temp.f('mira'), v_camp, 'active'), (pg_temp.f('B'), pg_temp.f('tom'), v_camp, 'active');

  -- Heads: DM roles alone, and players hear nothing of them
  foreach v_who in array array['player', 'guest', 'stranger'] loop
    perform pg_temp.expect(v_who || ' makes a board', pg_temp.try_as(v_who, pg_temp.content(v_camp, 'BM', 'map_board', 'gm')), case v_who when 'stranger' then '23503' else '42501' end);
  end loop;
  perform pg_temp.expect('a board for everyone', left(pg_temp.try_as('dm', pg_temp.content(v_camp, 'BM', 'map_board', 'party')), 5), '23514');
  -- Only the room of the campaign grows, once per map, as with everything a DM role writes
  create function pg_temp.told(p_camp uuid) returns text language sql as $f$ select count(*)::text from realtime.messages m where m.topic in ('user:' || pg_temp.uid('player'), 'user:' || pg_temp.uid('guest'), 'campaign:' || p_camp) $f$;
  v_a := pg_temp.told(v_camp);
  foreach v_what in array array['BM', 'BW', 'BX'] loop perform pg_temp.expect('head ' || v_what, pg_temp.try_as('dm', pg_temp.content(v_camp, v_what, 'map_board', 'gm')), 'ok'); end loop;
  perform pg_temp.expect('nobody hears of heads', pg_temp.told(v_camp), v_a);

  -- What is no step
  v_ok := pg_temp.of_sheet('W', null, pg_temp.new_copy());
  foreach v_json in array array['null', '[]', '{}', pg_temp.board('BW', 1) - 'iv', pg_temp.board('BW', 1) || '{"x": 1}', pg_temp.board('BW', 0), pg_temp.board('BW', 1) || '{"revision": "1"}', pg_temp.board('BW', 1) || '{"revision": 1.5}', pg_temp.board('BW', 1) || '{"id": "x"}', pg_temp.board('BF', 1), pg_temp.board('M', 1)]::jsonb[] loop
    perform pg_temp.expect('board ' || left(v_json::text, 60), pg_temp.figures('dm', 'W', v_json, v_ok), '22023');
  end loop;
  foreach v_json in array array['null', '[]', '{}', '[1]', pg_temp.of_sheet('W', null, '[]'), pg_temp.of_sheet('W', null, pg_temp.new_copy() - 'key'), pg_temp.of_sheet('W', null, pg_temp.new_copy() || '{"key": -1}'), pg_temp.of_sheet('W', null, pg_temp.new_copy() || '{"x": 1}'), pg_temp.of_sheet('W', 0, '{}'),
      jsonb_build_array(v_ok -> 0 || '{"x": 1}'), jsonb_build_array(v_ok -> 0 || '{"sheet": 5}'), (select jsonb_agg(v_ok -> 0) from generate_series(1, 13))]::jsonb[] loop
    perform pg_temp.expect('copies ' || left(v_json::text, 60), pg_temp.figures('dm', 'W', pg_temp.board('BW', 1), v_json), '22023');
  end loop;
  foreach v_json in array array[null, 'null', '{}', '[1]', '[{}]', '[{"sheet": "a", "character": "b", "move": "c"}]', (select jsonb_agg(1) from generate_series(1, 501))]::jsonb[] loop
    perform pg_temp.expect('moves ' || coalesce(left(v_json::text, 60), 'missing'), pg_temp.figures('dm', 'W', pg_temp.board('BW', 1), v_ok, v_json), '22023');
  end loop;
  perform pg_temp.expect('a copy of another size', left(pg_temp.figures('dm', 'W', pg_temp.board('BW', 1), pg_temp.of_sheet('W', null, pg_temp.new_copy() || jsonb_build_object('ciphertext', pg_temp.zeros(1024)))), 5), '23514');
  perform pg_temp.expect('a second revision without a first', pg_temp.figures('dm', 'W', pg_temp.board('BW', 2), v_ok), '40001 revision_conflict');
  perform pg_temp.expect('a copy of another map', pg_temp.figures('dm', 'W', pg_temp.board('BW', 1), pg_temp.of_sheet('X', null, pg_temp.new_copy())), '40001 revision_conflict');
  foreach v_who in array array['player', 'guest', 'stranger'] loop
    perform pg_temp.expect(v_who || ' saves', pg_temp.figures(v_who, 'W', pg_temp.board('BW', 1), v_ok), '42501');
  end loop;
  perform pg_temp.expect('a DM saves elsewhere', pg_temp.figures('dm', 'F', pg_temp.board('BF', 1), pg_temp.of_sheet('F', null, pg_temp.new_copy())), '42501');
  perform pg_temp.expect('nothing is stored', (select count(*) from public.campaign_map_boards) || ' ' || (select count(*) from public.campaign_map_figures), '0 0');

  -- The first fog with the first figures, then a second group by the other DM
  perform pg_temp.expect('first fog', pg_temp.figures('dm', 'M', pg_temp.board('BM', 1), pg_temp.of_sheet('VA', 1, pg_temp.new_copy()), '[]', pg_temp.stroke('VA', 1, 'A')), 'ok');
  perform pg_temp.expect('a group without its copy', pg_temp.figures('fogdm', 'M', pg_temp.board('BM', 2), pg_temp.of_sheet('VA', 1, null), '[]', pg_temp.stroke('VB', 1, 'B')), '40001 revision_conflict');
  perform pg_temp.expect('second group', pg_temp.figures('fogdm', 'M', pg_temp.board('BM', 2), pg_temp.of_sheet('VA', 1, null) || pg_temp.of_sheet('VB', 1, pg_temp.new_copy()), '[]', pg_temp.stroke('VB', 1, 'B')), 'ok');
  perform pg_temp.expect('a DM who does not know of it', pg_temp.figures('dm', 'M', pg_temp.board('BM', 3), pg_temp.of_sheet('VA', 1, pg_temp.new_copy())), '40001 revision_conflict');
  -- As the browser shows the views to their groups
  set local session_replication_role = replica;
  update public.campaign_content set visibility = 'selected', key_version = 2, revision = 2 where id in (pg_temp.f('VA'), pg_temp.f('VB'), pg_temp.f('VC'), pg_temp.f('VW'));
  set local session_replication_role = origin;
  insert into public.campaign_content_key_grants (content_id, campaign_id, key_version, recipient_kind, recipient_id, wrapped_key)
    select pg_temp.f(x.v), v_camp, 2, 'user', pg_temp.uid(x.u), decode(repeat('00', 60), 'hex') from (values ('VA', 'player'), ('VB', 'player'), ('VB', 'player2'), ('VW', 'player')) x(v, u);
  perform pg_temp.expect('who reads', concat_ws(' ', pg_temp.sheets('player'), pg_temp.sheets('player2'), pg_temp.sheets('guest'), pg_temp.sheets('stranger'), pg_temp.sheets('dm')), 'VA,VB VB - - VA,VB');
  foreach v_what in array array['insert into public.campaign_map_figures (sheet_id, campaign_id, revision, iv, ciphertext) select sheet_id, campaign_id, 1, iv, ciphertext from public.campaign_map_figures', 'update public.campaign_map_figures set revision = 1', 'delete from public.campaign_map_figures', 'update public.campaign_map_boards set revision = 1',
      'delete from public.campaign_map_boards', 'delete from public.campaign_map_moves', 'update public.campaign_map_moves set moved_at = now()', 'truncate public.campaign_map_moves', format('select private.tell_map_board(%L, ''{}'')', v_camp)] loop
    foreach v_who in array array['dm', 'player'] loop perform pg_temp.expect(v_who || ': ' || v_what, pg_temp.try_as(v_who, v_what), '42501'); end loop;
  end loop;

  -- What stands in the fog changes: only the board does. Then only A changes.
  v_a := pg_temp.figure_view('player', v_camp) || pg_temp.figure_view('player2', v_camp) || pg_temp.figure_view('guest', v_camp);
  perform pg_temp.expect('hidden step', pg_temp.figures('dm', 'M', pg_temp.board('BM', 3), pg_temp.of_sheet('VA', 1, null) || pg_temp.of_sheet('VB', 1, null)), 'ok');
  perform pg_temp.expect('players notice nothing', (pg_temp.figure_view('player', v_camp) || pg_temp.figure_view('player2', v_camp) || pg_temp.figure_view('guest', v_camp) = v_a)::text, 'true');
  v_b := pg_temp.figure_view('player2', v_camp);
  perform pg_temp.expect('a stroke for A', pg_temp.figures('dm', 'M', pg_temp.board('BM', 4), pg_temp.of_sheet('VA', 2, pg_temp.new_copy()) || pg_temp.of_sheet('VB', 1, null), '[]', pg_temp.stroke('VA', 2)), 'ok');
  perform pg_temp.expect('B notices nothing', (pg_temp.figure_view('player2', v_camp) = v_b)::text, 'true');
  -- An older page stores fog alone: the copy is shut until it is stored again
  perform pg_temp.expect('fog alone', pg_temp.try_as('dm', format('select public.save_map_fog(%L, %L)', pg_temp.f('M'), pg_temp.stroke('VA', 3))), 'ok');
  perform pg_temp.expect('A is shut', pg_temp.sheets('player'), 'VB');
  perform pg_temp.expect('stored again', pg_temp.figures('dm', 'M', pg_temp.board('BM', 5), pg_temp.of_sheet('VA', 3, pg_temp.new_copy()) || pg_temp.of_sheet('VB', 1, null)), 'ok');
  perform pg_temp.expect('A is back', pg_temp.sheets('player'), 'VA,VB');

  -- Moves: only the own character, only on a copy one reads
  perform pg_temp.expect('player in A', pg_temp.move('player', 'VA', 'mira'), 'ok');
  perform pg_temp.expect('player in B', pg_temp.move('player', 'VB', 'mira'), 'ok');
  foreach v_json in array array['["player2", "VB", "mira"]', '["player2", "VA", "tom"]', '["guest", "VB", "tom"]', '["dm", "VB", "tom"]', '["stranger", "VB", "tom"]', '["player", "M", "mira"]', '["player", "BM", "mira"]', '["player", "nowhere", "mira"]']::jsonb[] loop
    perform pg_temp.expect('move ' || v_json::text, pg_temp.move(v_json ->> 0, v_json ->> 1, v_json ->> 2), '42501');
  end loop;
  v_n := pg_temp.heard('player2');
  perform pg_temp.move('player', 'VA', 'mira');
  perform pg_temp.expect('B hears nothing of A', pg_temp.heard('player2')::text, v_n::text);
  perform pg_temp.move('player', 'VB', 'mira');
  perform pg_temp.expect('B hears of B', (pg_temp.heard('player2') - v_n)::text, '1');
  -- Taking over: the moves named, all there still
  v_mv := pg_temp.moves_of('VA', 'mira');
  perform pg_temp.move('player', 'VA', 'mira');
  v_ok := pg_temp.of_sheet('VA', 3, pg_temp.new_copy()) || pg_temp.of_sheet('VB', 1, pg_temp.new_copy());
  perform pg_temp.expect('an older move', pg_temp.figures('dm', 'M', pg_temp.board('BM', 6), v_ok, v_mv), '40001 moves_changed');
  perform pg_temp.expect('both taken over', pg_temp.figures('dm', 'M', pg_temp.board('BM', 6), v_ok, pg_temp.moves_of('VA', 'mira') || pg_temp.moves_of('VB', 'mira')), 'ok');
  perform pg_temp.expect('no moves left', (select count(*)::text from public.campaign_map_moves), '0');
  -- Covering all while a move is open
  perform pg_temp.move('player', 'VA', 'mira');
  v_ok := pg_temp.of_sheet('VA', 4, '{}') || pg_temp.of_sheet('VB', 1, null);
  perform pg_temp.expect('covering, first try', pg_temp.figures('dm', 'M', pg_temp.board('BM', 7), v_ok, '[]', pg_temp.stroke('VA', 4)), '40001 open_moves');
  perform pg_temp.expect('covering, second try', pg_temp.figures('dm', 'M', pg_temp.board('BM', 7), v_ok, '[]', pg_temp.stroke('VA', 4), true), 'ok');
  perform pg_temp.expect('A is covered', pg_temp.sheets('player'), 'VB');
  perform pg_temp.expect('as before, but there is none', pg_temp.figures('dm', 'M', pg_temp.board('BM', 8), pg_temp.of_sheet('VA', 4, null) || pg_temp.of_sheet('VB', 1, null)), '40001 revision_conflict');

  -- A character becomes an NPC, changes hands, leaves the group
  perform pg_temp.move('player2', 'VB', 'tom');
  update public.characters set kind = 'npc' where id = pg_temp.f('tom');
  perform pg_temp.expect('an NPC keeps no move', pg_temp.moves_of('VB', 'tom')::text, '[]');
  perform pg_temp.expect('nor makes one', pg_temp.move('player2', 'VB', 'tom'), '42501');
  update public.characters set kind = 'pc' where id = pg_temp.f('tom');
  perform pg_temp.move('player2', 'VB', 'tom');
  update public.characters set owner_id = pg_temp.uid('guest') where id = pg_temp.f('tom');
  perform pg_temp.expect('handed over', pg_temp.moves_of('VB', 'tom')::text || pg_temp.move('player2', 'VB', 'tom'), '[]42501');
  update public.characters set owner_id = pg_temp.uid('player2') where id = pg_temp.f('tom');
  delete from public.campaign_party_members where party_id = pg_temp.f('B') and character_id = pg_temp.f('mira');
  perform pg_temp.expect('left the group', pg_temp.sheets('player') || pg_temp.move('player', 'VB', 'mira'), '-42501');
  v_n := pg_temp.heard('player');
  perform pg_temp.expect('a step without them', pg_temp.figures('dm', 'M', pg_temp.board('BM', 8), pg_temp.of_sheet('VA', 4, '{}') || pg_temp.of_sheet('VB', 1, pg_temp.new_copy())), 'ok');
  perform pg_temp.expect('they hear nothing', pg_temp.heard('player')::text, v_n::text);
  insert into public.campaign_party_members (party_id, character_id, campaign_id, status) values (pg_temp.f('B'), pg_temp.f('mira'), v_camp, 'active');

  -- A map without fog: everyone who reads the map; then its first fog and the way back
  perform pg_temp.expect('without fog', pg_temp.figures('dm', 'W', pg_temp.board('BW', 1), pg_temp.of_sheet('W', null, pg_temp.new_copy())), 'ok');
  perform pg_temp.expect('who reads the whole map', concat_ws(' ', pg_temp.sheets('player2'), pg_temp.sheets('guest'), pg_temp.sheets('stranger')), 'VB,W W -');
  perform pg_temp.expect('another board for the same map', pg_temp.figures('fogdm', 'W', pg_temp.board('BX', 1), pg_temp.of_sheet('W', null, null)), '40001 revision_conflict');
  perform pg_temp.move('player2', 'W', 'tom');
  -- As the browser does before the first fog
  update public.campaign_content set visibility = 'gm' where id = pg_temp.f('W');
  perform pg_temp.expect('closed with its map', pg_temp.sheets('player2') || pg_temp.move('player2', 'W', 'tom'), 'VB42501');
  v_ok := pg_temp.of_sheet('VW', 1, pg_temp.new_copy());
  perform pg_temp.expect('first fog, a move is open', pg_temp.figures('dm', 'W', pg_temp.board('BW', 2), v_ok, '[]', pg_temp.stroke('VW', 1, 'A')), '40001 open_moves');
  perform pg_temp.expect('first fog, second try', pg_temp.figures('dm', 'W', pg_temp.board('BW', 2), v_ok, '[]', pg_temp.stroke('VW', 1, 'A'), true), 'ok');
  perform pg_temp.expect('the whole copy is gone', (select count(*)::text from public.campaign_map_figures where sheet_id = pg_temp.f('W')), '0');
  perform pg_temp.move('player', 'VW', 'mira');
  update public.campaign_content set updated_at = now() - interval '1 minute' where campaign_id = v_camp;
  perform pg_temp.expect('lifting, a move is open', pg_temp.lift('dm', 'W', false), '40001 open_moves');
  perform pg_temp.expect('lifting', pg_temp.lift('dm', 'W', true), 'ok');
  perform pg_temp.expect('no old copy comes back', pg_temp.sheets('player2'), 'VB');

  -- Room: counted exactly, never refused; and the limits in time
  perform pg_temp.expect('room', (select u.bytes::text from public.campaign_map_usage u where u.campaign_id = v_camp), private.map_row_bytes(v_camp)::text);
  update public.campaign_map_usage set bytes = bytes + (private.current_plan_limits()).campaign_map_bytes where campaign_id = v_camp;
  perform pg_temp.expect('a full campaign: a player moves', pg_temp.move('player2', 'VB', 'tom'), 'ok');
  perform pg_temp.expect('a full campaign: a DM saves', pg_temp.figures('dm', 'M', pg_temp.board('BM', 9), pg_temp.of_sheet('VA', 4, pg_temp.new_copy()) || pg_temp.of_sheet('VB', 1, null)), 'ok');
  update public.campaign_map_usage set bytes = bytes - (private.current_plan_limits()).campaign_map_bytes where campaign_id = v_camp;
  update private.map_action_counts set amount = 60 where campaign_id = v_camp and action = 'move';
  perform pg_temp.expect('too many moves', pg_temp.move('player2', 'VB', 'tom'), 'PT429 map_move');
  update private.map_action_counts set amount = 0 where campaign_id = v_camp;
  update public.campaigns set is_archived = true where id = v_camp;
  perform pg_temp.expect('archived', pg_temp.move('player2', 'VB', 'tom') || pg_temp.figures('dm', 'M', pg_temp.board('BM', 10), pg_temp.of_sheet('VA', 4, null) || pg_temp.of_sheet('VB', 1, null)), '23514 campaign_inactive23514 campaign_inactive');
  update public.campaigns set is_archived = false where id = v_camp;

  -- A former DM is a player, a former member nobody
  update public.campaign_members set role = 'player' where campaign_id = v_camp and user_id = pg_temp.uid('fogdm');
  perform pg_temp.expect('a former DM', pg_temp.sheets('fogdm') || ' ' || pg_temp.try_as('fogdm', 'select 1 from public.campaign_map_boards') || ' ' || pg_temp.figures('fogdm', 'M', pg_temp.board('BM', 10), pg_temp.of_sheet('VA', 4, null) || pg_temp.of_sheet('VB', 1, null)), '- nothing 42501');
  delete from public.campaign_members where campaign_id = v_camp and user_id = pg_temp.uid('player2');
  perform pg_temp.expect('a former member', pg_temp.sheets('player2') || ' ' || pg_temp.moves_of('VB', 'tom')::text || ' ' || pg_temp.move('player2', 'VB', 'tom'), '- [] 42501');

  -- The night: heads without a board go after a day, those in use stay
  update public.campaign_content set created_at = now() - interval '25 hours' where id in (pg_temp.f('BM'), pg_temp.f('BX'));
  perform private.reconcile_media();
  perform pg_temp.expect('after a night', (select string_agg(i.n, ' ' order by i.n) from t_f i join public.campaign_content c on c.id = i.id and c.kind = 'map_board' and c.campaign_id = v_camp), 'BM BW');
  -- With the map all of it goes, and its room
  perform pg_temp.expect('the map is deleted', pg_temp.try_as('dm', format('delete from public.campaign_content where id in (%L, %L)', pg_temp.f('M'), pg_temp.f('W'))), 'ok');
  perform pg_temp.expect('nothing of it is left', (select count(*) from public.campaign_content c where c.campaign_id = v_camp and c.kind in ('map_board', 'map_view') and c.id not in (pg_temp.f('VC'))) || ' ' || (select count(*) from public.campaign_map_boards) || ' ' || (select count(*) from public.campaign_map_figures) || ' ' || (select u.bytes from public.campaign_map_usage u where u.campaign_id = v_camp), '0 0 0 0');
  perform pg_temp.expect('the campaign is deleted', pg_temp.try_as('dm', format('delete from public.campaigns where id = %L', v_camp)), 'ok');
  raise notice 'Figures tell their group what it sees.';
end;
$test$;

-- The number of a party's chest (20261225110000): it changes with everything
-- that counts in the chest and with nothing else, and an old one is refused
do $test$
declare
  v_camp uuid; v_far uuid; v_char uuid := gen_random_uuid();
  v_one uuid := gen_random_uuid(); v_two uuid := gen_random_uuid(); v_far_party uuid := gen_random_uuid();
  v_seal jsonb := jsonb_build_object('dmKeyVersion', 1, 'dmWrappedKey', encode(decode(repeat('00', 32), 'hex'), 'base64'), 'iv', encode(decode(repeat('00', 12), 'hex'), 'base64'),
    'ciphertext', encode(decode(repeat('00', 32), 'hex'), 'base64'), 'signature', translate(encode(decode(repeat('00', 64), 'hex'), 'base64'), E'\n', ''));
  v_key text := encode(decode(repeat('00', 32), 'hex'), 'base64');
  v_side jsonb; v_chest jsonb; v_chest2 jsonb; v_old jsonb; v_dist uuid; v_entry uuid; v_n integer; v_was integer;
  v_give text := 'select * from public.record_inventory_changes(%L, %L, gen_random_uuid(), %L)';
  v_move text := 'select public.record_party_transfer(%L, %L, %L, %L, %s)';
  v_decide text := 'select public.decide_party_request(%L, %L, %s)';
  v_share text := 'select public.share_party_inventory(%L, %L, %L)';
begin
  insert into t_users (name) values ('chest-dm'), ('chest-lead'), ('chest-other');
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, last_sign_in_at)
  select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-' || name || '@example.test',
         jsonb_build_object('username', 'rolestest' || replace(name, '-', '')), now(), now()
    from t_users where name like 'chest-%';
  insert into public.campaigns (owner_id, title) values (pg_temp.uid('chest-dm'), 'Chest here') returning id into v_camp;
  insert into public.campaigns (owner_id, title) values (pg_temp.uid('chest-other'), 'Chest there') returning id into v_far;
  insert into public.campaign_members (campaign_id, user_id, role)
  values (v_camp, pg_temp.uid('chest-dm'), 'dm'), (v_camp, pg_temp.uid('chest-lead'), 'player'), (v_camp, pg_temp.uid('chest-other'), 'player'), (v_far, pg_temp.uid('chest-other'), 'dm') on conflict do nothing;
  insert into public.characters (id, owner_id, campaign_id) values (v_char, pg_temp.uid('chest-lead'), v_camp);
  insert into public.campaign_content (id, campaign_id, author_id, creator_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
  select v.id, v.camp, v.author, v.author, 'party', 'party', 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), decode(repeat('00', 64), 'hex')
    from (values (v_one, v_camp, pg_temp.uid('chest-dm')), (v_two, v_camp, pg_temp.uid('chest-dm')), (v_far_party, v_far, pg_temp.uid('chest-other'))) v (id, camp, author);
  insert into public.campaign_party_members (party_id, character_id, campaign_id, status) values (v_one, v_char, v_camp, 'active');
  insert into public.campaign_party_settings (party_id, campaign_id, leader_character_id, leader_source, leader_since) values (v_one, v_camp, v_char, 'dm', now())
    on conflict (party_id) do update set leader_character_id = excluded.leader_character_id, leader_source = 'dm', leader_since = now();
  create function pg_temp.chest(p_party uuid) returns integer language sql as $f$ select coalesce((select changes from public.campaign_storage_counts where party_id = p_party), 0) $f$;
  create function pg_temp.asked() returns uuid language sql as $f$ select distribution_id from public.campaign_inventory_entries where status = 'pending' and party_id is not null order by created_at desc, id desc limit 1 $f$;
  v_side := v_seal || jsonb_build_object('characterId', v_char, 'ownerWrappedKey', v_key);
  v_chest := v_seal || jsonb_build_object('partyId', v_one, 'recipients', jsonb_build_array(jsonb_build_object('userId', pg_temp.uid('chest-lead'), 'wrappedKey', v_key)));
  v_chest2 := v_seal || jsonb_build_object('partyId', v_two, 'recipients', '[]'::jsonb);

  -- DM roles: raised in every chest that is named, also one nobody has a key of
  perform pg_temp.expect('a distribution without numbers', pg_temp.try_as('chest-dm', format(v_give, v_camp, jsonb_build_array(v_chest, v_chest2, v_side), null)), 'ok');
  perform pg_temp.expect('it raises both chests', (pg_temp.chest(v_one) > 0 and pg_temp.chest(v_two) > 0)::text, 'true');
  perform pg_temp.expect('the entry names its chest', (select count(*)::text from public.campaign_inventory_entries where campaign_id = v_camp and party_id in (v_one, v_two)), '2');
  v_old := jsonb_build_object(v_one, pg_temp.chest(v_one), v_two, pg_temp.chest(v_two));
  perform pg_temp.expect('with the numbers of now', pg_temp.try_as('chest-dm', format(v_give, v_camp, jsonb_build_array(v_chest2, v_side), jsonb_build_object(v_two, pg_temp.chest(v_two)))), 'ok');
  perform pg_temp.expect('only one of two changed', pg_temp.try_as('chest-dm', format(v_give, v_camp, jsonb_build_array(v_chest, v_chest2), v_old)), '40001 storage_changed');
  v_was := pg_temp.chest(v_one);
  perform pg_temp.expect('something for a character', pg_temp.try_as('chest-dm', format(v_give, v_camp, jsonb_build_array(v_side), null)), 'ok');
  perform pg_temp.expect('leaves the chest alone', pg_temp.chest(v_one)::text, v_was::text);
  -- Numbers nobody can use to ask about other chests
  perform pg_temp.expect('a number for a chest not named', pg_temp.try_as('chest-dm', format(v_give, v_camp, jsonb_build_array(v_chest), jsonb_build_object(v_two, 1))), '22023 seen');
  perform pg_temp.expect('a number below zero', pg_temp.try_as('chest-dm', format(v_give, v_camp, jsonb_build_array(v_chest), jsonb_build_object(v_one, -1))), '22023 seen');
  perform pg_temp.expect('a broken number', pg_temp.try_as('chest-dm', format(v_give, v_camp, jsonb_build_array(v_chest), jsonb_build_object(v_one, 1.5))), '22023 seen');
  perform pg_temp.expect('a list', pg_temp.try_as('chest-dm', format(v_give, v_camp, jsonb_build_array(v_chest), '[1]')), '22023 seen');
  perform pg_temp.expect('a chest of another campaign', pg_temp.try_as('chest-dm', format(v_give, v_camp, jsonb_build_array(v_chest || jsonb_build_object('partyId', v_far_party)), null)), '23514 party_not_in_campaign');
  perform pg_temp.expect('a player hands out as a DM', pg_temp.try_as('chest-lead', format(v_give, v_camp, jsonb_build_array(v_chest), null)), '42501');

  -- A withdrawal counts once it is approved
  v_was := pg_temp.chest(v_one);
  perform pg_temp.expect('a request', pg_temp.try_as('chest-lead', format(v_move, v_camp, v_one, 'withdrawal', jsonb_build_array(v_chest, v_side), 'null')), 'ok');
  perform pg_temp.expect('changes nothing yet', pg_temp.chest(v_one)::text, v_was::text);
  v_dist := pg_temp.asked();
  perform pg_temp.expect('approved with an old number', pg_temp.try_as('chest-dm', format(v_decide, v_dist, 'applied', v_was - 1)), '40001 storage_changed');
  perform pg_temp.expect('someone else approves', pg_temp.try_as('chest-other', format(v_decide, v_dist, 'applied', v_was)), '42501');
  perform pg_temp.expect('approved with the number of now', pg_temp.try_as('chest-dm', format(v_decide, v_dist, 'applied', v_was)), 'ok');
  perform pg_temp.expect('raises the chest', (pg_temp.chest(v_one) > v_was)::text, 'true');
  v_was := pg_temp.chest(v_one);
  perform pg_temp.expect('a second request', pg_temp.try_as('chest-lead', format(v_move, v_camp, v_one, 'withdrawal', jsonb_build_array(v_chest, v_side), 'null')), 'ok');
  perform pg_temp.expect('declined with an old number', pg_temp.try_as('chest-dm', format(v_decide, pg_temp.asked(), 'declined', 0)), 'ok');
  perform pg_temp.expect('a third request', pg_temp.try_as('chest-lead', format(v_move, v_camp, v_one, 'withdrawal', jsonb_build_array(v_chest, v_side), 'null')), 'ok');
  perform pg_temp.expect('withdrawn', pg_temp.try_as('chest-lead', format(v_decide, pg_temp.asked(), 'withdrawn', 'null')), 'ok');
  perform pg_temp.expect('neither changes the chest', pg_temp.chest(v_one)::text, v_was::text);

  -- A leader hands out at once
  perform pg_temp.expect('a leader with an old number', pg_temp.try_as('chest-lead', format(v_move, v_camp, v_one, 'leader', jsonb_build_array(v_chest, v_side), v_was - 1)), '40001 storage_changed');
  perform pg_temp.expect('a leader with the number of now', pg_temp.try_as('chest-lead', format(v_move, v_camp, v_one, 'leader', jsonb_build_array(v_chest, v_side), v_was)), 'ok');
  perform pg_temp.expect('raises the chest as well', (pg_temp.chest(v_one) > v_was)::text, 'true');

  -- A deposit counts once a DM browser confirmed it
  foreach v_n in array array[1, 0] loop
    perform pg_temp.expect('a deposit', pg_temp.try_as('chest-lead', format(v_move, v_camp, v_one, 'deposit', jsonb_build_array(v_chest, v_side), 'null')), 'ok');
    select distribution_id into v_dist from public.campaign_inventory_entries where campaign_id = v_camp and party_id = v_one and check_state = 'waiting';
    v_was := pg_temp.chest(v_one);
    perform pg_temp.expect('checked', pg_temp.try_as('chest-dm', format('select public.check_inventory_transfer(%L, %L)', v_dist, v_n = 1)), 'ok');
    perform pg_temp.expect('a confirmed one raises, a declined one doesn''t', (pg_temp.chest(v_one) > v_was)::text, (v_n = 1)::text);
  end loop;

  -- A key for a new member changes nothing that counts, a deleted entry does
  v_was := pg_temp.chest(v_one);
  select id into v_entry from public.campaign_inventory_entries where party_id = v_one and status = 'applied' and check_state is null limit 1;
  update public.campaign_inventory_parties set wrapped_key = decode(repeat('00', 40), 'hex') where entry_id = v_entry;
  update public.campaign_inventory_entries set dm_wrap_broken = true where id = v_entry;
  perform pg_temp.expect('a new key', pg_temp.chest(v_one)::text, v_was::text);
  delete from public.campaign_inventory_entries where id = v_entry;
  perform pg_temp.expect('a deleted entry', (pg_temp.chest(v_one) > v_was)::text, 'true');

  -- Who sees the number, and that nobody writes it
  perform pg_temp.expect('DM roles read it', pg_temp.try_as('chest-dm', format('select 1 from public.campaign_storage_counts where party_id = %L', v_two)), 'ok');
  perform pg_temp.expect('members of the party read it', pg_temp.try_as('chest-lead', format('select 1 from public.campaign_storage_counts where party_id = %L', v_one)), 'ok');
  perform pg_temp.expect('not that of another party', pg_temp.try_as('chest-lead', format('select 1 from public.campaign_storage_counts where party_id = %L', v_two)), 'nothing');
  perform pg_temp.expect('nor someone outside the party', pg_temp.try_as('chest-other', format('select 1 from public.campaign_storage_counts where party_id = %L', v_one)), 'nothing');
  perform pg_temp.expect('a DM writes it', pg_temp.try_as('chest-dm', 'update public.campaign_storage_counts set changes = 0'), '42501');
  perform pg_temp.expect('a DM holds a chest by hand', pg_temp.try_as('chest-dm', format('select private.lock_storages(%L, null, array[%L]::uuid[])', v_camp, v_one)), '42501');

  -- The number of the answer: none while a member lacks a key, DM roles always get it
  perform pg_temp.expect('a member with every key gets the number', pg_temp.try_as('chest-lead', format('select 1 from public.party_storage_counts(%L, array[%L]::uuid[]) where changes = %s', v_camp, v_one, pg_temp.chest(v_one))), 'ok');
  select id into v_entry from public.campaign_inventory_entries where party_id = v_one and status = 'applied' limit 1;
  update public.campaign_inventory_parties set recipient_id = pg_temp.uid('chest-other') where entry_id = v_entry;
  perform pg_temp.expect('one without a key gets none', pg_temp.try_as('chest-lead', format('select 1 from public.party_storage_counts(%L, array[%L]::uuid[]) where changes is null', v_camp, v_one)), 'ok');
  -- Nor does the leader get around it with a number read elsewhere, or none at all
  perform pg_temp.expect('a leader without a key hands out', pg_temp.try_as('chest-lead', format(v_move, v_camp, v_one, 'leader', jsonb_build_array(v_chest, v_side), pg_temp.chest(v_one))), '40001 storage_changed');
  perform pg_temp.expect('without a number', pg_temp.try_as('chest-lead', format(v_move, v_camp, v_one, 'leader', jsonb_build_array(v_chest, v_side), 'null')), '40001 storage_changed');
  perform pg_temp.expect('but asks for something', pg_temp.try_as('chest-lead', format(v_move, v_camp, v_one, 'withdrawal', jsonb_build_array(v_chest, v_side), 'null')), 'ok');
  v_dist := pg_temp.asked();
  perform pg_temp.expect('a leader without a key approves', pg_temp.try_as('chest-lead', format(v_decide, v_dist, 'applied', pg_temp.chest(v_one))), '40001 storage_changed');
  perform pg_temp.expect('approves without a number', pg_temp.try_as('chest-lead', format(v_decide, v_dist, 'applied', 'null')), '40001 storage_changed');
  perform pg_temp.expect('a leader without a key declines', pg_temp.try_as('chest-lead', format(v_decide, v_dist, 'declined', 'null')), 'ok');
  perform pg_temp.expect('a request for the DM', pg_temp.try_as('chest-lead', format(v_move, v_camp, v_one, 'withdrawal', jsonb_build_array(v_chest, v_side), 'null')), 'ok');
  perform pg_temp.expect('a DM approves all the same', pg_temp.try_as('chest-dm', format(v_decide, pg_temp.asked(), 'applied', pg_temp.chest(v_one))), 'ok');
  perform pg_temp.expect('a DM gets it', pg_temp.try_as('chest-dm', format('select 1 from public.party_storage_counts(%L, array[%L]::uuid[]) where changes = %s', v_camp, v_one, pg_temp.chest(v_one))), 'ok');
  perform pg_temp.expect('someone outside the party gets no answer', pg_temp.try_as('chest-other', format('select 1 from public.party_storage_counts(%L, array[%L]::uuid[])', v_camp, v_one)), 'nothing');

  -- An entry all of whose readers are gone still counts: the leader waits, a DM hands out the key
  delete from public.campaign_inventory_parties where entry_id = v_entry;
  perform pg_temp.expect('one without a key nobody has gets none', pg_temp.try_as('chest-lead', format('select 1 from public.party_storage_counts(%L, array[%L]::uuid[]) where changes is null', v_camp, v_one)), 'ok');
  perform pg_temp.expect('and hands out nothing', pg_temp.try_as('chest-lead', format(v_move, v_camp, v_one, 'leader', jsonb_build_array(v_chest, v_side), pg_temp.chest(v_one))), '40001 storage_changed');
  perform pg_temp.expect('a DM hears of it', pg_temp.try_as('chest-dm', format('select 1 from public.party_inventory_missing(%L) where entry_id = %L and user_id = %L', v_one, v_entry, pg_temp.uid('chest-lead'))), 'ok');
  perform pg_temp.expect('the leader shares a key nobody gave them', pg_temp.try_as('chest-lead', format(v_share, v_camp, v_one, jsonb_build_array(jsonb_build_object('entryId', v_entry, 'userId', pg_temp.uid('chest-lead'), 'wrappedKey', v_key)))), '42501');
  perform pg_temp.expect('a DM shares it in another chest', pg_temp.try_as('chest-dm', format(v_share, v_camp, v_two, jsonb_build_array(jsonb_build_object('entryId', v_entry, 'userId', pg_temp.uid('chest-lead'), 'wrappedKey', v_key)))), '42501');
  perform pg_temp.expect('a DM shares it', pg_temp.try_as('chest-dm', format(v_share, v_camp, v_one, jsonb_build_array(jsonb_build_object('entryId', v_entry, 'userId', pg_temp.uid('chest-lead'), 'wrappedKey', v_key)))), 'ok');
  perform pg_temp.expect('then the number is back', pg_temp.try_as('chest-lead', format('select 1 from public.party_storage_counts(%L, array[%L]::uuid[]) where changes = %s', v_camp, v_one, pg_temp.chest(v_one))), 'ok');
  -- What was declined holds nobody up
  delete from public.campaign_inventory_parties p using public.campaign_inventory_entries e where e.id = p.entry_id and e.party_id = v_one and e.status in ('declined', 'withdrawn');
  perform pg_temp.expect('without the key of a declined request', pg_temp.try_as('chest-lead', format('select 1 from public.party_storage_counts(%L, array[%L]::uuid[]) where changes = %s', v_camp, v_one, pg_temp.chest(v_one))), 'ok');
  perform pg_temp.expect('nobody waits for it', pg_temp.try_as('chest-dm', format('select 1 from public.party_inventory_missing(%L)', v_one)), 'nothing');

  delete from public.campaign_content where id = v_one;
  perform pg_temp.expect('it goes with its party', (select count(*)::text from public.campaign_storage_counts where party_id = v_one), '0');
  raise notice 'A chest gives out only on top of its latest change.';
end
$test$;

-- Keys of a campaign whose storage is full, and how many copies each member keeps
do $test$
declare
  v_owner uuid := pg_temp.uid('dm');
  v_player uuid := pg_temp.uid('player');
  v_player2 uuid := pg_temp.uid('player2');
  v_camp uuid;
  v_rotate text;
  v_give text;
  v_used bigint;
  v_n integer;
begin
  -- An account owns only so many
  delete from public.campaigns where owner_id = v_owner and title = 'Text notes test';
  insert into public.campaigns (owner_id, title) values (v_owner, 'Full storage test') returning id into v_camp;
  insert into public.campaign_members (campaign_id, user_id, role) values (v_camp, v_owner, 'dm'), (v_camp, v_player, 'player'), (v_camp, v_player2, 'player') on conflict do nothing;
  v_rotate := format('select public.rotate_campaign_key(%L, ''campaign'', %%s, decode(repeat(''00'', 32), ''hex''), decode(repeat(''00'', 1181), ''hex''))', v_camp);
  v_give := format('insert into public.campaign_keys (campaign_id, user_id, key_kind, key_version, wrapped_key) values (%L, %%L, ''campaign'', %%s, decode(repeat(''00'', %%s), ''hex''))', v_camp);
  perform pg_temp.expect('the first key', pg_temp.try_as('dm', format(v_rotate, 0)), 'ok');
  perform pg_temp.expect('the DM key', pg_temp.try_as('dm', format('select public.rotate_campaign_key(%L, ''dm'', 0, decode(repeat(''00'', 32), ''hex''), decode(repeat(''00'', 1181), ''hex''), %L, %L)',
    v_camp, encode(decode(repeat('00', 32), 'hex'), 'base64'), translate(encode(decode(repeat('00', 1184), 'hex'), 'base64'), E'\n', ''))), 'ok');
  perform pg_temp.expect('for the player', pg_temp.try_as('dm', format(v_give, v_player, 1, 1181)), 'ok');
  perform pg_temp.expect('for the other', pg_temp.try_as('player', format(v_give, v_player2, 1, 1181)), 'ok');

  insert into public.storage_usage (subject_type, subject_id) values ('campaign', v_camp) on conflict do nothing;
  update public.storage_usage set text_bytes = (private.current_plan_limits()).campaign_text_bytes, row_count = (private.current_plan_limits()).max_rows_per_subject
   where subject_type = 'campaign' and subject_id = v_camp returning text_bytes into v_used;
  perform pg_temp.expect('the storage is full', pg_temp.try_as('dm', format($q$insert into public.campaign_content (id, campaign_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
    values (gen_random_uuid(), %L, %L, 'creature', 'party', 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01')$q$, v_camp, v_owner)), 'PT413 campaign_text');

  -- One leaves: the key changes at once and everybody left gets theirs
  delete from public.campaign_members where campaign_id = v_camp and user_id = v_player2;
  perform pg_temp.expect('who left has no key', (select count(*)::text from public.campaign_keys where campaign_id = v_camp and user_id = v_player2), '0');
  perform pg_temp.expect('a change is due', (select campaign_key_rotation_required::text from public.campaigns where id = v_camp), 'true');
  perform pg_temp.expect('a new key', pg_temp.try_as('dm', format(v_rotate, 1)), 'ok');
  perform pg_temp.expect('nobody else yet hands it on', left(pg_temp.try_as('player', format(v_give, v_player, 2, 1181)), 5), '42501');
  perform pg_temp.expect('the player gets it', pg_temp.try_as('dm', format(v_give, v_player, 2, 1181)), 'ok');
  perform pg_temp.expect('not twice', left(pg_temp.try_as('dm', format(v_give, v_player, 2, 1181)), 5), '23505');
  perform pg_temp.expect('who left gets none', left(pg_temp.try_as('dm', format(v_give, v_player2, 2, 1181)), 5), '42501');
  perform pg_temp.expect('nothing larger is kept that way', left(pg_temp.try_as('dm', format(v_give, v_player, 2, 1182)), 5), '23514');
  insert into public.campaign_members (campaign_id, user_id, role) values (v_camp, v_player2, 'player');
  perform pg_temp.expect('who joins gets it', pg_temp.try_as('player', format(v_give, v_player2, 2, 1181)), 'ok');
  perform pg_temp.expect('keys cost no storage', (select (text_bytes <= v_used)::text from public.storage_usage where subject_type = 'campaign' and subject_id = v_camp), 'true');

  delete from public.campaign_members where campaign_id = v_camp and user_id = v_player2;
  perform pg_temp.expect('who left reads no key', pg_temp.try_as('player2', format('select 1 from public.campaign_keys where campaign_id = %L', v_camp)), 'nothing');
  perform pg_temp.expect('nor content', pg_temp.try_as('player2', format('select 1 from public.campaign_content where campaign_id = %L', v_camp)), 'nothing');
  perform pg_temp.expect('nor the campaign', pg_temp.try_as('player2', format('select 1 from public.campaigns where id = %L', v_camp)), 'nothing');

  -- However often the key changes, the next one finds room; each keeps the newest, and one of them the older ones
  for v_n in 3..210 loop
    perform pg_temp.expect('key ' || v_n, pg_temp.try_as('dm', format(v_rotate, v_n - 1)), 'ok');
    perform pg_temp.expect('key ' || v_n || ' for the player', pg_temp.try_as('dm', format(v_give, v_player, v_n, 1181)), 'ok');
  end loop;
  perform pg_temp.expect('the newest of the DM', (select count(*) || ' from ' || min(key_version) || ' to ' || max(key_version) from public.campaign_keys where campaign_id = v_camp and user_id = v_owner and key_kind = 'campaign'), '200 from 11 to 210');
  perform pg_temp.expect('the last copies stay', (select count(*) || ' from ' || min(key_version) from public.campaign_keys where campaign_id = v_camp and user_id = v_player), '210 from 1');
  perform pg_temp.expect('the DM key counts apart', (select string_agg(key_version::text, ',') from public.campaign_keys where campaign_id = v_camp and user_id = v_owner and key_kind = 'dm'), '1');
  -- The current version stays, also behind newer rows
  insert into public.campaign_keys (campaign_id, user_id, key_kind, key_version, wrapped_key)
    select v_camp, v_owner, 'campaign', 1000 + n, decode(repeat('00', 1181), 'hex') from generate_series(1, 201) n;
  perform pg_temp.expect('never the current one', (select count(*)::text from public.campaign_keys where campaign_id = v_camp and user_id = v_owner and key_kind = 'campaign' and key_version = 210), '1');
  raise notice 'Keys of a full campaign hold.';
end
$test$;

-- Copies of campaign keys (20261225060000): the last one stays, whoever goes
do $keys$
declare
  v_camp uuid;
  v_n integer;
begin
  create function pg_temp.copy(p_camp uuid, p_name text, p_kind text, p_version integer) returns void language sql as $f$
    insert into public.campaign_keys (campaign_id, user_id, key_kind, key_version, wrapped_key) values (p_camp, pg_temp.uid(p_name), p_kind, p_version, decode(repeat('00', 1181), 'hex')) $f$;
  create function pg_temp.copies(p_camp uuid, p_name text) returns text language sql as $f$
    select coalesce(string_agg(key_kind || key_version || case when broken_at is null then '' else '!' end, ',' order by key_kind, key_version, broken_at), '') from public.campaign_keys where campaign_id = p_camp and user_id = pg_temp.uid(p_name) $f$;
  create function pg_temp.fresh() returns uuid language plpgsql as $f$
  declare v uuid; begin
    insert into public.campaigns (owner_id, title, campaign_key_version, dm_key_version, campaign_key_check, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem) values (pg_temp.uid('stranger'), 'Keys', 2, 2, decode(repeat('00', 32), 'hex'), decode(repeat('00', 32), 'hex'), rpad('x', 43, 'x') || '=', rpad('y', 1579, 'y') || '=') returning id into v;
    insert into public.campaign_members (campaign_id, user_id, role) values (v, pg_temp.uid('stranger'), 'dm'), (v, pg_temp.uid('dm'), 'dm'), (v, pg_temp.uid('player'), 'player') on conflict do nothing;
    perform pg_temp.copy(v, 'stranger', 'dm', 1), pg_temp.copy(v, 'stranger', 'dm', 2), pg_temp.copy(v, 'stranger', 'campaign', 2);
    return v; end $f$;
  update public.plan_limits set max_owned_campaigns = 1000;

  -- The reported way: appoint, pass the crown on, leave
  v_camp := pg_temp.fresh();
  perform pg_temp.expect('pass and step down', pg_temp.try_as('stranger', format('select public.transfer_campaign_ownership(%L, %L, ''player'')', v_camp, pg_temp.uid('dm'))), '23514 last_key_holder');
  perform pg_temp.expect('pass and stay DM', pg_temp.try_as('stranger', format('select public.transfer_campaign_ownership(%L, %L, ''dm'')', v_camp, pg_temp.uid('dm'))), 'ok');
  perform pg_temp.expect('leave as the last holder', pg_temp.try_as('stranger', format('select public.leave_campaign(%L)', v_camp)), '23514 last_key_holder');
  perform pg_temp.expect('leave by a direct delete', pg_temp.try_as('stranger', format('delete from public.campaign_members where campaign_id = %L and user_id = %L', v_camp, pg_temp.uid('stranger'))), '23514 last_key_holder');
  perform pg_temp.expect('nothing lost', pg_temp.copies(v_camp, 'stranger'), 'campaign2,dm1,dm2');
  -- The new owner demotes and removes the last holder: works, the last copies stay
  perform pg_temp.expect('others see who alone holds', (select pg_temp.try_as('dm', format('select 1 where public.campaign_keys_only_with(%L, %L) = ''{campaign,dm}''', v_camp, pg_temp.uid('stranger')))), 'ok');
  perform pg_temp.expect('a player learns nothing', pg_temp.try_as('player', format('select 1 where public.campaign_keys_only_with(%L, %L) is not null', v_camp, pg_temp.uid('stranger'))), 'nothing');
  perform pg_temp.expect('demote', pg_temp.try_as('dm', format('update public.campaign_members set role = ''player'' where campaign_id = %L and user_id = %L', v_camp, pg_temp.uid('stranger'))), 'ok');
  perform pg_temp.expect('demoted keeps the last', pg_temp.copies(v_camp, 'stranger'), 'campaign2,dm1,dm2');
  perform pg_temp.expect('the demoted one reads no DM key', pg_temp.try_as('stranger', format('select 1 from public.campaign_keys where key_kind = ''dm'' and campaign_id = %L', v_camp)), 'nothing');
  perform pg_temp.expect('remove', pg_temp.try_as('dm', format('delete from public.campaign_members where campaign_id = %L and user_id = %L', v_camp, pg_temp.uid('stranger'))), 'ok');
  perform pg_temp.expect('removed keeps the last', pg_temp.copies(v_camp, 'stranger'), 'campaign2,dm1,dm2');
  perform pg_temp.expect('the removed one reads', pg_temp.try_as('stranger', format('select 1 from public.campaign_keys where campaign_id = %L', v_camp)), 'nothing');
end;
$keys$;

do $keys$
declare v_camp uuid; v_sql text;
begin
  -- With a second holder everything goes on as before
  v_camp := pg_temp.fresh();
  perform pg_temp.copy(v_camp, 'dm', 'dm', 1), pg_temp.copy(v_camp, 'dm', 'dm', 2), pg_temp.copy(v_camp, 'dm', 'campaign', 2);
  perform pg_temp.expect('pass and step down, two holders', pg_temp.try_as('stranger', format('select public.transfer_campaign_ownership(%L, %L, ''player'')', v_camp, pg_temp.uid('dm'))), 'ok');
  perform pg_temp.expect('DM copies gone', pg_temp.copies(v_camp, 'stranger'), 'campaign2');
  perform pg_temp.expect('leave as player', pg_temp.try_as('stranger', format('select public.leave_campaign(%L)', v_camp)), 'ok');
  perform pg_temp.expect('all copies gone', pg_temp.copies(v_camp, 'stranger'), '');

  -- A player as last holder of the campaign key may leave, the copy stays
  v_camp := pg_temp.fresh();
  delete from public.campaign_keys where campaign_id = v_camp and key_kind = 'campaign';
  perform pg_temp.copy(v_camp, 'player', 'campaign', 2);
  perform pg_temp.expect('player leaves', pg_temp.try_as('player', format('select public.leave_campaign(%L)', v_camp)), 'ok');
  perform pg_temp.expect('copy of the player stays', pg_temp.copies(v_camp, 'player'), 'campaign2');

  -- Setting a copy aside
  v_camp := pg_temp.fresh();
  v_sql := format('select 1 where public.set_aside_campaign_key(%L, ''dm'')', v_camp);
  perform pg_temp.expect('the last copy is never set aside', pg_temp.try_as('stranger', v_sql), 'nothing');
  perform pg_temp.copy(v_camp, 'dm', 'dm', 2);
  perform pg_temp.expect('set aside', pg_temp.try_as('dm', v_sql), 'ok');
  perform pg_temp.expect('marked', pg_temp.copies(v_camp, 'dm'), 'dm2!');
  update public.profiles set public_key_x25519 = 'x', public_key_mlkem = 'y' where id = pg_temp.uid('dm');
  perform pg_temp.expect('waits again', pg_temp.try_as('stranger', format('select 1 from public.campaign_key_recipients(%L) r where r.key_kind = ''dm'' and r.user_id = %L', v_camp, pg_temp.uid('dm'))), 'ok');
  perform pg_temp.expect('gets another', pg_temp.try_as('stranger', format('insert into public.campaign_keys (campaign_id, user_id, key_kind, key_version, wrapped_key) values (%L, %L, ''dm'', 2, decode(repeat(''00'', 1181), ''hex''))', v_camp, pg_temp.uid('dm'))), 'ok');
  -- Handing on: only for others or oneself, never marked, and nothing is changed afterwards
  v_sql := 'insert into public.campaign_keys (campaign_id, user_id, key_kind, key_version, wrapped_key, broken_at) values (%L, %L, %L, 2, decode(repeat(''00'', 1181), ''hex''), now())';
  perform pg_temp.expect('a marked copy', pg_temp.try_as('stranger', format(v_sql, v_camp, pg_temp.uid('dm'), 'dm')), '42501');
  perform pg_temp.expect('a marked copy for oneself', pg_temp.try_as('stranger', format(v_sql, v_camp, pg_temp.uid('stranger'), 'campaign')), '42501');
  perform pg_temp.copy(v_camp, 'player', 'campaign', 2);
  perform pg_temp.expect('a marked copy by a player', pg_temp.try_as('player', format(v_sql, v_camp, pg_temp.uid('dm'), 'campaign')), '42501');
  perform pg_temp.expect('marking by an update', pg_temp.try_as('player', format('update public.campaign_keys set broken_at = now() where campaign_id = %L', v_camp)), 'nothing');
  perform pg_temp.expect('marks as before', (select count(*)::text from public.campaign_keys where campaign_id = v_camp and broken_at is not null), '1');
  perform pg_temp.expect('no third usable one', left(pg_temp.try_as('stranger', format('insert into public.campaign_keys (campaign_id, user_id, key_kind, key_version, wrapped_key) values (%L, %L, ''dm'', 2, decode(repeat(''00'', 1181), ''hex''))', v_camp, pg_temp.uid('dm'))), 5), '23505');

  -- A new key over one somebody else holds
  delete from public.campaign_keys where campaign_id = v_camp and user_id = pg_temp.uid('dm');
  v_sql := format('select public.rotate_campaign_key(%L, ''campaign'', 2, decode(repeat(''00'', 32), ''hex''), decode(repeat(''00'', 1181), ''hex''))', v_camp);
  perform pg_temp.expect('rotate without the key', pg_temp.try_as('dm', v_sql), '42501 key_held_by_others');
  perform pg_temp.expect('rotate with it', pg_temp.try_as('stranger', v_sql), 'ok');

  -- A copy that stayed is cleared once a member holds the key again
  v_camp := pg_temp.fresh();
  update public.campaigns set owner_id = pg_temp.uid('dm') where id = v_camp;
  perform pg_temp.expect('remove the last holder', pg_temp.try_as('dm', format('delete from public.campaign_members where campaign_id = %L and user_id = %L', v_camp, pg_temp.uid('stranger'))), 'ok');
  insert into public.campaign_members (campaign_id, user_id, role) values (v_camp, pg_temp.uid('stranger'), 'player');
  perform pg_temp.expect('back as a player: no DM key', pg_temp.try_as('stranger', format('select 1 from public.campaign_keys where key_kind = ''dm'' and campaign_id = %L', v_camp)), 'nothing');
  perform pg_temp.expect('back as a player: the campaign key', pg_temp.try_as('stranger', format('select 1 from public.campaign_keys where key_kind = ''campaign'' and campaign_id = %L', v_camp)), 'ok');
  update public.campaign_members set role = 'dm' where campaign_id = v_camp and user_id = pg_temp.uid('stranger');
  perform pg_temp.expect('back as a DM: hands it on', pg_temp.try_as('stranger', format('insert into public.campaign_keys (campaign_id, user_id, key_kind, key_version, wrapped_key) values (%L, %L, ''dm'', 2, decode(repeat(''00'', 1181), ''hex''))', v_camp, pg_temp.uid('dm'))), 'ok');
  perform pg_temp.expect('the change of keys is due', (select dm_key_rotation_required::text from public.campaigns where id = v_camp), 'true');
  update public.campaign_members set role = 'player' where campaign_id = v_camp and user_id = pg_temp.uid('stranger');
  perform pg_temp.expect('only the last of an earlier version stays now', pg_temp.copies(v_camp, 'stranger'), 'campaign2,dm1');
  -- The left copy goes when somebody else receives the key
  delete from public.campaign_keys where campaign_id = v_camp;
  perform pg_temp.copy(v_camp, 'stranger', 'dm', 1), pg_temp.copy(v_camp, 'stranger', 'dm', 2);
  perform pg_temp.copy(v_camp, 'dm', 'dm', 2);
  perform pg_temp.expect('left copy cleared, older kept', pg_temp.copies(v_camp, 'stranger'), 'dm1');

  -- Setting aside: only the own copy, at most three, gone with the next version
  v_camp := pg_temp.fresh();
  perform pg_temp.expect('a stranger to the campaign', pg_temp.try_as('guest', format('select public.set_aside_campaign_key(%L, ''dm'')', v_camp)), '42501 forbidden');
  for i in 1..5 loop
    if pg_temp.copies(v_camp, 'dm') !~ 'dm2(,|$)' then perform pg_temp.copy(v_camp, 'dm', 'dm', 2); end if;
    perform pg_temp.try_as('dm', format('select public.set_aside_campaign_key(%L, ''dm'')', v_camp));
  end loop;
  perform pg_temp.expect('three at most', (select count(*)::text from public.campaign_keys where campaign_id = v_camp and user_id = pg_temp.uid('dm') and broken_at is not null), '3');
  perform pg_temp.expect('the other one keeps theirs', pg_temp.copies(v_camp, 'stranger'), 'campaign2,dm1,dm2');
  perform pg_temp.expect('rotate the DM key', pg_temp.try_as('stranger', format('select public.rotate_campaign_key(%L, ''dm'', 2, decode(repeat(''11'', 32), ''hex''), decode(repeat(''00'', 1181), ''hex''), rpad(''x'', 43, ''x'') || ''='', rpad(''z'', 1579, ''z'') || ''='')', v_camp)), 'ok');
  perform pg_temp.copy(v_camp, 'dm', 'dm', 3);
  perform pg_temp.expect('gone with the next version', (select count(*)::text from public.campaign_keys where campaign_id = v_camp and user_id = pg_temp.uid('dm') and broken_at is not null), '0');

  -- Nobody holds the key any more
  v_camp := pg_temp.fresh();
  v_sql := format('select public.restart_campaign_key(%L, ''dm'', 2, decode(repeat(''11'', 32), ''hex''), decode(repeat(''00'', 1181), ''hex''), rpad(''x'', 43, ''x'') || ''='', rpad(''z'', 1579, ''z'') || ''='')', v_camp);
  perform pg_temp.expect('no new start while somebody holds it', pg_temp.try_as('dm', v_sql), '42501 key_held_by_others');
  perform pg_temp.expect('no new start by a player', pg_temp.try_as('player', v_sql), '42501 forbidden');
  update public.campaigns set owner_id = pg_temp.uid('dm') where id = v_camp;
  perform pg_temp.try_as('dm', format('delete from public.campaign_members where campaign_id = %L and user_id = %L', v_camp, pg_temp.uid('stranger')));
  perform pg_temp.expect('a page learns it', pg_temp.try_as('dm', format('select 1 where public.campaign_keys_held_by_others(%L) = ''{}''', v_camp)), 'ok');
  perform pg_temp.expect('new start', pg_temp.try_as('dm', v_sql), 'ok');
  perform pg_temp.expect('new key', pg_temp.copies(v_camp, 'dm'), 'dm3');
  perform pg_temp.expect('the old copies stay', pg_temp.copies(v_camp, 'stranger'), 'campaign2,dm1,dm2');
  -- However often their holder comes back and goes again
  for i in 1..2 loop
    insert into public.campaign_members (campaign_id, user_id, role) values (v_camp, pg_temp.uid('stranger'), 'dm');
    perform pg_temp.copy(v_camp, 'stranger', 'dm', 3);
    update public.campaign_members set role = 'player' where campaign_id = v_camp and user_id = pg_temp.uid('stranger');
    perform pg_temp.expect('only the copy others have goes', pg_temp.copies(v_camp, 'stranger'), 'campaign2,dm1,dm2');
    perform pg_temp.try_as('dm', format('delete from public.campaign_members where campaign_id = %L and user_id = %L', v_camp, pg_temp.uid('stranger')));
    perform pg_temp.expect('removed again', pg_temp.copies(v_camp, 'stranger'), 'campaign2,dm1,dm2');
  end loop;

  -- The only copy is there but does not open: its holder starts over, the copy stays
  v_camp := pg_temp.fresh();
  perform pg_temp.expect('new start over the own copy', pg_temp.try_as('stranger', format('select public.restart_campaign_key(%L, ''dm'', 2, decode(repeat(''11'', 32), ''hex''), decode(repeat(''00'', 1181), ''hex''), rpad(''x'', 43, ''x'') || ''='', rpad(''z'', 1579, ''z'') || ''='')', v_camp)), 'ok');
  perform pg_temp.expect('with the old one beside it', pg_temp.copies(v_camp, 'stranger'), 'campaign2,dm1,dm2,dm3');

  -- Deleting works always
  v_camp := pg_temp.fresh();
  delete from public.campaign_members where campaign_id = v_camp and user_id <> pg_temp.uid('stranger');
  perform pg_temp.expect('delete a campaign without other members', pg_temp.try_as('stranger', format('delete from public.campaigns where id = %L', v_camp)), 'ok');
  v_camp := pg_temp.fresh();
  perform pg_temp.expect('delete the campaign as its owner', pg_temp.try_as('stranger', format('delete from public.campaigns where id = %L', v_camp)), 'ok');
  v_camp := pg_temp.fresh();
  update public.campaigns set deputy_owner_id = pg_temp.uid('dm') where id = v_camp;
  perform pg_temp.close_account('stranger');
  perform pg_temp.expect('the crown moved', (select count(*)::text from public.campaigns where id = v_camp and owner_id = pg_temp.uid('dm')), '1');
  perform pg_temp.expect('an account takes its copies', (select count(*)::text from public.campaign_keys where campaign_id = v_camp), '0');
  raise notice 'The last copy of a key stays.';
end;
$keys$;

-- Vaults and the public keys they open are stored together, by the server only (20261227120000)
do $test$
declare
  v_user uuid; v_vault text := '{"ciphertext":"' || repeat('A', 88) || '","iv":"' || repeat('A', 16) || '"}';
  v_salt text := repeat('A', 43) || '='; v_keys jsonb; v_signing jsonb;
  v_call text := 'select public.store_key_vaults(%L, %L, %L)';
begin
  insert into t_users (name) values ('vaults') returning id into v_user;
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, last_sign_in_at)
  values (v_user, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-vaults@example.test', jsonb_build_object('username', 'rolestestvaults'), now(), now());
  v_keys := jsonb_build_object('x25519', v_salt, 'mlkem', repeat('A', 1579) || '=', 'version', 1);
  v_signing := v_keys || jsonb_build_object('ed25519', v_salt, 'mldsa', repeat('A', 2603) || '=');
  create function pg_temp.vault(p_type text, p_envelope text, p_salt text) returns jsonb language sql as $f$
    select jsonb_build_object('type', p_type, 'envelope', p_envelope, 'salt', p_salt, 'iterations', case p_type when 'recovery_seed' then 1 else 3 end)
  $f$;
  -- As the server; answers what was replaced, whether signing keys were new, or the error
  create function pg_temp.store(p_user uuid, p_keys jsonb, p_vaults jsonb) returns text language plpgsql as $f$
  declare v text; v_detail text;
  begin
    set local role service_role;
    begin
      select array_to_string(r.replaced, ',') || ' ' || r.added_signing_keys into v from public.store_key_vaults(p_user, p_keys, p_vaults) r;
    exception when others then
      get stacked diagnostics v_detail = pg_exception_detail;
      v := sqlstate || coalesce(' ' || nullif(v_detail, ''), '');
    end;
    reset role;
    return v;
  end $f$;
  create function pg_temp.vaults_of(p_user uuid) returns text language sql as $f$
    select (p.public_key_x25519 is not null)::text || (p.public_key_ed25519 is not null) || ' ' || (select count(*) from public.user_key_vaults v where v.user_id = p_user) from public.profiles p where p.id = p_user
  $f$;

  perform pg_temp.expect('a member stores vaults', pg_temp.try_as('vaults', format(v_call, v_user, v_keys, jsonb_build_array(pg_temp.vault('recovery_seed', v_vault, v_salt)))), '42501');
  perform pg_temp.expect('a vault without keys', pg_temp.store(v_user, null, jsonb_build_array(pg_temp.vault('recovery_seed', v_vault, v_salt))), '23514');
  perform pg_temp.expect('keys without a vault', pg_temp.store(v_user, v_keys, '[]'), '23514');
  perform pg_temp.expect('keys with a refused vault', left(pg_temp.store(v_user, v_keys, jsonb_build_array(pg_temp.vault('password_argon2id', v_vault, v_salt), pg_temp.vault('recovery_seed', 'broken', v_salt))), 5), '23514');
  perform pg_temp.expect('nothing of it is stored', pg_temp.vaults_of(v_user), 'falsefalse 0');
  perform pg_temp.expect('keys and both vaults', pg_temp.store(v_user, v_keys, jsonb_build_array(pg_temp.vault('password_argon2id', v_vault, v_salt), pg_temp.vault('recovery_seed', v_vault, v_salt))), ' false');
  perform pg_temp.expect('signing keys with a refused vault', left(pg_temp.store(v_user, v_signing, jsonb_build_array(pg_temp.vault('password_argon2id', 'broken', v_salt))), 5), '23514');
  perform pg_temp.expect('no signing keys without their vault', pg_temp.vaults_of(v_user), 'truefalse 2');
  perform pg_temp.expect('signing keys with their vault', pg_temp.store(v_user, v_signing, jsonb_build_array(pg_temp.vault('password_argon2id', v_vault, v_salt))), 'password_argon2id true');
  perform pg_temp.expect('a new seed, without naming the keys', pg_temp.store(v_user, null, jsonb_build_array(pg_temp.vault('recovery_seed', v_vault, v_salt))), 'recovery_seed false');
  perform pg_temp.expect('other keys', pg_temp.store(v_user, v_signing || jsonb_build_object('ed25519', repeat('B', 43) || '='), jsonb_build_array(pg_temp.vault('password_argon2id', v_vault, v_salt))), '23505 identity_exists');
  perform pg_temp.expect('all stored', pg_temp.vaults_of(v_user), 'truetrue 2');

  perform pg_temp.expect('a member reads the own vaults', pg_temp.try_as('vaults', 'select 1 from public.user_key_vaults'), 'ok');
  perform pg_temp.expect('a member writes a vault', pg_temp.try_as('vaults', format('insert into public.user_key_vaults (user_id, vault_type, encrypted_private_key, kdf_salt) values (%L, ''password_argon2id'', %L, %L)', v_user, v_vault, v_salt)), '42501');
  perform pg_temp.expect('a member changes a vault', pg_temp.try_as('vaults', format('update public.user_key_vaults set encrypted_private_key = %L where user_id = %L', v_vault, v_user)), '42501');
  perform pg_temp.expect('a member deletes a vault', pg_temp.try_as('vaults', format('delete from public.user_key_vaults where user_id = %L', v_user)), '42501');

  -- Replacing a vault asks for the second factor (20261230116000)
  create function pg_temp.store_unconfirmed(p_user uuid, p_keys jsonb, p_vaults jsonb, p_used text default null) returns text language plpgsql as $f$
  declare v text; v_detail text;
  begin
    set local role service_role;
    begin
      select array_to_string(r.replaced, ',') || ' ' || r.added_signing_keys into v from public.store_key_vaults(p_user, p_keys, p_vaults, p_used, false) r;
    exception when others then
      get stacked diagnostics v_detail = pg_exception_detail;
      v := sqlstate || coalesce(' ' || nullif(v_detail, ''), '');
    end;
    reset role;
    return v;
  end $f$;
  create function pg_temp.used_of(p_user uuid) returns text language sql as $f$
    select coalesce(v.encrypted_used_passwords, 'none') from public.user_key_vaults v where v.user_id = p_user and v.vault_type = 'password_argon2id'
  $f$;
  perform pg_temp.expect('another vault password without a code', pg_temp.store_unconfirmed(v_user, v_signing, jsonb_build_array(pg_temp.vault('password_argon2id', v_vault, v_salt)), v_vault), '42501 code_needed');
  perform pg_temp.expect('another seed without a code', pg_temp.store_unconfirmed(v_user, null, jsonb_build_array(pg_temp.vault('recovery_seed', v_vault, v_salt))), '42501 code_needed');
  perform pg_temp.expect('nothing was noted with it', pg_temp.used_of(v_user), 'none');
  perform pg_temp.expect('the earlier passwords on their own', pg_temp.store_unconfirmed(v_user, null, '[]', v_vault), ' false');
  perform pg_temp.expect('they are there', pg_temp.used_of(v_user), v_vault);
  perform pg_temp.store_unconfirmed(v_user, null, '[]', replace(v_vault, 'A', 'B'));
  perform pg_temp.expect('without a new vault they are not replaced', pg_temp.used_of(v_user), v_vault);
  perform pg_temp.expect('a vault from the release before keeps them', pg_temp.store(v_user, v_signing, jsonb_build_array(pg_temp.vault('password_argon2id', v_vault, v_salt))) || pg_temp.used_of(v_user), 'password_argon2id false' || v_vault);
  update public.profiles set public_key_ed25519 = null, public_key_mldsa = null where id = v_user;
  perform pg_temp.expect('signing keys and another seed without a code', pg_temp.store_unconfirmed(v_user, v_signing, jsonb_build_array(pg_temp.vault('password_argon2id', v_vault, v_salt), pg_temp.vault('recovery_seed', v_vault, v_salt))), '42501 code_needed');
  perform pg_temp.expect('the keys were not stored either', pg_temp.vaults_of(v_user), 'truefalse 2');
  perform pg_temp.expect('an old account gets its signing keys without one', pg_temp.store_unconfirmed(v_user, v_signing, jsonb_build_array(pg_temp.vault('password_argon2id', v_vault, v_salt))), 'password_argon2id true');

  -- The last five passwords for signing in
  perform pg_temp.expect('a member notes a password', pg_temp.try_as('vaults', format('select public.note_used_password(%L, %L)', v_user, 'x')), '42501');
  perform pg_temp.expect('a member reads the digests', pg_temp.try_as('vaults', 'select digest from public.used_passwords'), '42501');
  set local role service_role;
  for n in 1..7 loop
    perform public.note_used_password(v_user, 'scrypt:1' || n || ':' || repeat('A', 22) || '==:' || repeat('A', 43) || '=');
  end loop;
  perform public.note_used_password(v_user, 'scrypt:19:' || repeat('A', 22) || '==:' || repeat('A', 43) || '=', true);
  reset role;
  perform pg_temp.expect('the newest five stay, a first one comes only first', (select string_agg(substr(u.digest, 8, 2), ',' order by u.created_at) from public.used_passwords u where u.user_id = v_user), '13,14,15,16,17');
  raise notice 'Vaults are stored with their keys.';
end
$test$;

-- Copies of fight events for members who joined after a key change
-- (20261226130000): only DM roles make them, under the current key and for the
-- event's own scope; players read those of public events; a running fight
-- keeps room in the storage; settled fights lose theirs
do $copies$
declare
  v_camp uuid; v_other uuid; v_fight uuid; v_next uuid; v_far uuid;
  v_copy text := $q$select public.copy_encounter_events(%L, %L, %s, %L)$q$;
  v_read text := 'select 1 from public.campaign_encounter_event_copies where campaign_id = %L';
  v_body text := translate(encode(decode(repeat('00', 64), 'hex'), 'base64'), E'\n', '');
  b32 bytea := decode(repeat('00', 32), 'hex');
  v_before bigint;
begin
  create function pg_temp.one(p_seq integer) returns jsonb language sql as $f$
    select jsonb_build_array(jsonb_build_object('seq', p_seq, 'iv', 'AAAAAAAAAAAAAAAA', 'ciphertext', translate(encode(decode(repeat('00', 64), 'hex'), 'base64'), E'\n', '')))
  $f$;
  create function pg_temp.mark(p_seq integer) returns jsonb language sql as $f$ select jsonb_build_array(jsonb_build_object('seq', p_seq, 'iv', null, 'ciphertext', null)) $f$;
  -- What a member is told to copy, and what it reads
  create function pg_temp.seqs(p_name text, p_sql text) returns text language plpgsql as $f$
  declare v_list text;
  begin
    perform set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.uid(p_name), 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', pg_temp.uid(p_name)::text, true);
    set local role authenticated;
    execute p_sql into v_list;
    reset role;
    perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
    return coalesce(v_list, 'none');
  end;
  $f$;
  insert into t_users (name) values ('copyhost'), ('copydm'), ('copyplayer'), ('copyfar');
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, last_sign_in_at)
  select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-' || name || '@example.test',
         jsonb_build_object('username', 'rolestest' || name), now(), now()
    from t_users where name like 'copy%';
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
  values (pg_temp.uid('copyhost'), 'Copies here', 2, b32, 2, b32, repeat('A', 43) || '=', repeat('A', 1579) || '=') returning id into v_camp;
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
  values (pg_temp.uid('copyfar'), 'Copies there', 2, b32, 2, b32, repeat('A', 43) || '=', repeat('A', 1579) || '=') returning id into v_other;
  insert into public.campaign_members (campaign_id, user_id, role)
  values (v_camp, pg_temp.uid('copyhost'), 'dm'), (v_camp, pg_temp.uid('copydm'), 'dm'), (v_camp, pg_temp.uid('copyplayer'), 'player'), (v_other, pg_temp.uid('copyfar'), 'dm') on conflict do nothing;
  insert into public.campaign_encounters (campaign_id, status, started_by, tracks_bookings, last_seq) values (v_camp, 'running', pg_temp.uid('copydm'), true, 5) returning id into v_fight;
  insert into public.campaign_encounters (campaign_id, status, started_by, tracks_bookings, last_seq) values (v_other, 'running', pg_temp.uid('copyfar'), true, 1) returning id into v_far;
  -- 1, 2 and 4 are old, 3 is an old DM event, 5 is new
  insert into public.campaign_encounter_events (encounter_id, campaign_id, seq, author_id, scope, key_version, iv, ciphertext)
  select v_fight, v_camp, e.seq, pg_temp.uid('copydm'), e.scope, e.version, 'AAAAAAAAAAAAAAAA', v_body
    from (values (1, 'all', 1), (2, 'all', 1), (3, 'gm', 1), (4, 'all', 1), (5, 'all', 2)) as e(seq, scope, version);

  -- Who may
  perform pg_temp.expect('a player copies', pg_temp.try_as('copyplayer', format(v_copy, v_fight, 'all', 2, pg_temp.one(1))), '42501');
  perform pg_temp.expect('a DM of another campaign copies', pg_temp.try_as('copyfar', format(v_copy, v_fight, 'all', 2, pg_temp.one(1))), '42501');
  perform pg_temp.expect('a copy past the function', pg_temp.try_as('copydm', format('insert into public.campaign_encounter_event_copies (event_id, encounter_id, campaign_id, key_version) select id, encounter_id, campaign_id, 2 from public.campaign_encounter_events where encounter_id = %L and seq = 1', v_fight)), '42501');
  perform pg_temp.expect('a player asks what is old', pg_temp.seqs('copyplayer', format('select string_agg(seq::text, '','') from public.old_encounter_events(%L)', v_camp)), 'none');
  perform pg_temp.expect('a DM asks what is old', pg_temp.seqs('copydm', format('select string_agg(seq::text, '','') from public.old_encounter_events(%L)', v_camp)), '1,2,3,4');
  perform pg_temp.expect('after a place', pg_temp.seqs('copydm', format('select string_agg(seq::text, '','') from public.old_encounter_events(%L, %L, 2)', v_camp, v_fight)), '3,4');

  -- What
  perform pg_temp.expect('a DM event under the campaign key', pg_temp.try_as('copydm', format(v_copy, v_fight, 'all', 2, pg_temp.one(3))), '22023 copy_mismatch');
  perform pg_temp.expect('a new event', pg_temp.try_as('copydm', format(v_copy, v_fight, 'all', 2, pg_temp.one(5))), '22023 copy_mismatch');
  perform pg_temp.expect('the same event twice', pg_temp.try_as('copydm', format(v_copy, v_fight, 'all', 2, pg_temp.one(1) || pg_temp.one(1))), '22023 copy_mismatch');
  perform pg_temp.expect('the old key', pg_temp.try_as('copydm', format(v_copy, v_fight, 'all', 1, pg_temp.one(1))), '40001 key_version_conflict');
  perform pg_temp.expect('nothing', pg_temp.try_as('copydm', format(v_copy, v_fight, 'all', 2, '[]')), '22023');
  perform pg_temp.expect('two copies and a mark', pg_temp.try_as('copydm', format(v_copy, v_fight, 'all', 2, pg_temp.one(1) || pg_temp.one(2) || pg_temp.mark(4))), 'ok');
  perform pg_temp.expect('the DM event', pg_temp.try_as('copydm', format(v_copy, v_fight, 'gm', 2, pg_temp.one(3))), 'ok');
  perform pg_temp.expect('nothing is left for this DM', pg_temp.seqs('copydm', format('select string_agg(seq::text, '','') from public.old_encounter_events(%L)', v_camp)), 'none');
  perform pg_temp.expect('another DM may open the marked one', pg_temp.seqs('copyhost', format('select string_agg(seq::text, '','') from public.old_encounter_events(%L)', v_camp)), '4');
  select u.text_bytes into v_before from public.storage_usage u where u.subject_type = 'campaign' and u.subject_id = v_camp;
  perform pg_temp.expect('the same copy again', pg_temp.seqs('copydm', format(v_copy, v_fight, 'all', 2, pg_temp.one(1))), '0');
  perform pg_temp.expect('costs nothing', (select (u.text_bytes = v_before)::text from public.storage_usage u where u.subject_type = 'campaign' and u.subject_id = v_camp), 'true');

  -- Who reads them
  perform pg_temp.expect('a player reads the public ones', pg_temp.seqs('copyplayer', format('select count(*)::text from public.campaign_encounter_event_copies where campaign_id = %L', v_camp)), '3');
  perform pg_temp.expect('a DM reads all', pg_temp.seqs('copydm', format('select count(*)::text from public.campaign_encounter_event_copies where campaign_id = %L', v_camp)), '4');
  perform pg_temp.expect('another campaign reads none', pg_temp.try_as('copyfar', format(v_read, v_camp)), 'nothing');

  -- A second change of the key: older copies go once the event has a new one
  set local session_replication_role = replica;
  update public.campaigns set campaign_key_version = 3 where id = v_camp;
  set local session_replication_role = origin;
  perform pg_temp.expect('everything public is old again', pg_temp.seqs('copydm', format('select string_agg(seq::text, '','') from public.old_encounter_events(%L)', v_camp)), '1,2,4,5');
  perform pg_temp.expect('the first anew', pg_temp.try_as('copydm', format(v_copy, v_fight, 'all', 3, pg_temp.one(1))), 'ok');
  perform pg_temp.expect('only its older copy went', (select string_agg(x.seq || ':' || k.key_version, ',' order by x.seq, k.key_version) from public.campaign_encounter_event_copies k join public.campaign_encounter_events x on x.id = k.event_id where k.encounter_id = v_fight), '1:3,2:2,3:2,4:2');

  -- Copies stop while a twentieth of the storage is still free; the fight goes on
  select u.text_bytes into v_before from public.storage_usage u where u.subject_type = 'campaign' and u.subject_id = v_camp;
  update public.storage_usage set text_bytes = (private.current_plan_limits()).campaign_text_bytes - private.copies_reserve_bytes() where subject_type = 'campaign' and subject_id = v_camp;
  perform pg_temp.expect('no copy into the reserve', pg_temp.try_as('copydm', format(v_copy, v_fight, 'all', 3, pg_temp.one(4))), 'PT413 campaign_text');
  insert into public.campaign_encounter_events (encounter_id, campaign_id, seq, author_id, scope, key_version, iv, ciphertext)
  values (v_fight, v_camp, 6, pg_temp.uid('copyplayer'), 'all', 3, 'AAAAAAAAAAAAAAAA', v_body);
  update public.storage_usage set text_bytes = v_before where subject_type = 'campaign' and subject_id = v_camp;

  -- Settled fights: no new copies, and the next fight takes the old ones along
  update public.campaign_encounters set status = 'ended', ended_at = now() where id = v_fight;
  perform pg_temp.expect('a copy for a settled fight', pg_temp.try_as('copydm', format(v_copy, v_fight, 'all', 3, pg_temp.one(4))), '42501 encounter_closed');
  perform pg_temp.expect('the end screen still reads them', pg_temp.try_as('copyplayer', format(v_read, v_camp)), 'ok');
  insert into public.campaign_encounters (campaign_id, status, started_by, tracks_bookings, last_seq) values (v_camp, 'running', pg_temp.uid('copydm'), true, 1) returning id into v_next;
  perform pg_temp.expect('gone with the next fight', (select count(*)::text from public.campaign_encounter_event_copies where campaign_id = v_camp), '0');
  raise notice 'Copies of fight events reach those who joined later.';
end;
$copies$;

-- Checkpoints of a player character (20261228090000): every moment keeps one, in the right order, also with a full storage
do $checkpoints$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_char uuid;
  v_manual uuid;
  v_approved uuid;
  v_id uuid;
  v_name text;
  v_step integer;
  v_before bigint;
begin
  insert into t_users (name, id) values ('cpowner', v_owner), ('cpother', v_other);
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, last_sign_in_at)
  select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-' || name || '@example.test',
         jsonb_build_object('username', 'rolestest' || name), now() - interval '100 days', now()
  from t_users where name in ('cpowner', 'cpother');
  insert into public.characters (owner_id, status) values (v_owner, 'complete') returning id into v_char;
  foreach v_name in array array['card', 'sheet'] loop
    insert into public.character_sections (character_id, owner_id, section, key_version, revision, iv, ciphertext, owner_signature)
    values (v_char, v_owner, v_name, 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01');
  end loop;

  perform pg_temp.expect('somebody else keeps none', pg_temp.try_as('cpother', format('select public.create_character_checkpoint(%L, ''before_change'')', v_char)), '42501');
  perform pg_temp.expect('approved is not the browser''s to say', pg_temp.try_as('cpowner', format('select public.create_character_checkpoint(%L, ''approved'')', v_char)), '22023');
  perform pg_temp.expect('nor is no reason', pg_temp.try_as('cpowner', format('select public.create_character_checkpoint(%L, null)', v_char)), '22023');
  perform pg_temp.expect('before a change', pg_temp.try_as('cpowner', format('select public.create_character_checkpoint(%L, ''before_change'')', v_char)), 'ok');
  perform pg_temp.expect('with both sections', (select string_agg(k.section, ',' order by k.section) from public.character_checkpoint_sections k join public.character_checkpoints c on c.id = k.checkpoint_id where c.character_id = v_char), 'card,sheet');

  -- Approving the kept state names it so; a changed one gets its own
  perform private.create_character_checkpoint(v_char, 'approved');
  perform pg_temp.expect('one, approved', (select string_agg(reason, ',') from public.character_checkpoints where character_id = v_char), 'approved');
  select id into v_approved from public.character_checkpoints where character_id = v_char;
  update public.character_checkpoints set created_at = now() - interval '3 days' where id = v_approved;

  -- The owner's own one and the lasting moments, then many small changes: 20 stay, those among them
  for v_step in 2..26 loop
    set local session_replication_role = replica;
    update public.character_sections set revision = v_step where character_id = v_char and section = 'sheet';
    set local session_replication_role = origin;
    v_id := private.create_character_checkpoint(v_char, case v_step when 2 then 'manual' when 3 then 'completed' when 4 then 'campaign_join' when 5 then 'handover' else 'before_change' end);
    if v_step = 2 then
      v_manual := v_id;
      perform private.create_character_checkpoint(v_char, 'approved');
      perform pg_temp.expect('the owner''s own stays their own', (select reason from public.character_checkpoints where id = v_manual), 'manual');
    end if;
    update public.character_checkpoints set created_at = now() - interval '1 day' + v_step * interval '1 minute' where id = v_id;
  end loop;
  perform pg_temp.expect('twenty stay', (select count(*)::text from public.character_checkpoints where character_id = v_char), '20');
  perform pg_temp.expect('with the own and the approved one', (select count(*)::text from public.character_checkpoints where id in (v_manual, v_approved)), '2');
  perform pg_temp.expect('and the lasting moments', (select string_agg(reason, ',' order by reason) from public.character_checkpoints where character_id = v_char and reason not in ('manual', 'approved', 'before_change')), 'campaign_join,completed,handover');
  perform pg_temp.expect('and the newest', (select max(k.revision)::text from public.character_checkpoint_sections k join public.character_checkpoints c on c.id = k.checkpoint_id where c.character_id = v_char and k.section = 'sheet'), '26');

  -- A full storage: at twenty there is room, because the oldest goes first
  select u.text_bytes into v_before from public.storage_usage u where u.subject_type = 'user' and u.subject_id = v_owner;
  update public.storage_usage set text_bytes = (private.current_plan_limits()).user_text_bytes where subject_type = 'user' and subject_id = v_owner;
  set local session_replication_role = replica;
  update public.character_sections set revision = 27 where character_id = v_char and section = 'sheet';
  set local session_replication_role = origin;
  perform pg_temp.expect('full, with twenty', pg_temp.try_as('cpowner', format('select public.create_character_checkpoint(%L, ''before_change'')', v_char)), 'ok');
  -- With fewer the owner hears about it, a DM role's approval goes on
  update public.storage_usage set text_bytes = v_before where subject_type = 'user' and subject_id = v_owner;
  delete from public.character_checkpoints where character_id = v_char and id not in (v_manual, v_approved);
  update public.storage_usage set text_bytes = (private.current_plan_limits()).user_text_bytes where subject_type = 'user' and subject_id = v_owner;
  perform pg_temp.expect('full, with two', pg_temp.try_as('cpowner', format('select public.create_character_checkpoint(%L, ''before_change'')', v_char)), 'PT413 user_text');
  perform private.try_character_checkpoint(v_char, 'approved');
  perform pg_temp.expect('the approval stores none and does not fail', (select count(*)::text from public.character_checkpoints where character_id = v_char), '2');
  -- With many of their own the last three before a change stay
  update public.storage_usage set text_bytes = v_before where subject_type = 'user' and subject_id = v_owner;
  delete from public.character_checkpoints where character_id = v_char;
  for v_step in 1..24 loop
    insert into public.character_checkpoints (character_id, owner_id, reason, created_at)
    values (v_char, v_owner, case when v_step = 1 then 'approved' when v_step <= 6 then 'before_change' else 'manual' end, now() - interval '2 days' + v_step * interval '1 minute');
  end loop;
  perform private.prune_character_checkpoints(v_char, 19);
  perform pg_temp.expect('three before a change among many own', (select string_agg(n, ',' order by n) from (select reason || ':' || count(*) as n from public.character_checkpoints where character_id = v_char group by reason) r), 'approved:1,before_change:3,manual:15');
  delete from public.character_checkpoints where character_id = v_char;
  update public.storage_usage set text_bytes = (private.current_plan_limits()).user_text_bytes where subject_type = 'user' and subject_id = v_owner;
  perform pg_temp.expect('the owner hears that nothing was kept', pg_temp.try_as('cpowner', format('select 1 where not public.character_state_kept(%L)', v_char)), 'ok');
  perform pg_temp.expect('nobody else asks', pg_temp.try_as('cpother', format('select public.character_state_kept(%L)', v_char)), '42501');
  update public.storage_usage set text_bytes = v_before where subject_type = 'user' and subject_id = v_owner;
  perform private.try_character_checkpoint(v_char, 'approved');
  perform pg_temp.expect('with room it is kept', private.character_state_kept(v_char)::text, 'true');

  -- Overwriting without asking for a checkpoint: a state at rest is kept, once while the saves go on
  delete from public.character_checkpoints where character_id = v_char;
  for v_step in 1..4 loop
    set local session_replication_role = replica;
    update public.character_sections set updated_at = now() - case when v_step in (1, 4) then interval '1 hour' else interval '1 minute' end where character_id = v_char;
    set local session_replication_role = origin;
    if v_step = 4 then
      update public.storage_usage set text_bytes = (private.current_plan_limits()).user_text_bytes - 4096 where subject_type = 'user' and subject_id = v_owner;
      delete from public.character_checkpoints where character_id = v_char;
      update public.storage_usage set text_bytes = (private.current_plan_limits()).user_text_bytes where subject_type = 'user' and subject_id = v_owner;
    end if;
    perform pg_temp.expect('overwriting goes on ' || v_step, pg_temp.try_as('cpowner', format(
      'update public.character_sections set revision = revision + 1 where character_id = %L and section = ''sheet'' returning 1', v_char)), 'ok');
    perform pg_temp.expect('kept after ' || v_step, (select count(*)::text || coalesce(min(k.revision)::text, '') from public.character_checkpoint_sections k join public.character_checkpoints c on c.id = k.checkpoint_id where c.character_id = v_char and k.section = 'sheet'), case when v_step = 4 then '0' else '127' end);
  end loop;
  raise notice 'Checkpoints keep every moment, and the lasting ones and the owner''s own longest.';
end;
$checkpoints$;

create function pg_temp.edit_of(p_character uuid) returns uuid language sql as $$ select id from public.character_edits where character_id = p_character $$;

-- What a DM role changed on a player's character (20261228110000): DM roles write it, the owner alone ends it, and never
-- half; the log names the edit once and not every section
do $edits$
declare
  v_camp uuid;
  v_char uuid;
  v_own uuid;
  v_edit text;
  v_name text;
  v_sections text;
  v_first bigint;
  v_former uuid;
begin
  insert into t_users (name) values ('edowner'), ('eddm'), ('eddm2'), ('edplayer'), ('edother'), ('edstranger');
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, last_sign_in_at)
  select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-' || name || '@example.test',
         jsonb_build_object('username', 'rolestest' || name), now() - interval '100 days', now()
  from t_users where name like 'ed%';
  insert into public.campaigns (owner_id, title) values (pg_temp.uid('edowner'), 'Edits test') returning id into v_camp;
  insert into public.campaign_members (campaign_id, user_id, role) values
    (v_camp, pg_temp.uid('edowner'), 'owner'), (v_camp, pg_temp.uid('eddm'), 'dm'), (v_camp, pg_temp.uid('eddm2'), 'dm'),
    (v_camp, pg_temp.uid('edplayer'), 'player'), (v_camp, pg_temp.uid('edother'), 'player');
  insert into public.characters (owner_id, status) values (pg_temp.uid('edplayer'), 'complete') returning id into v_char;
  insert into public.characters (owner_id, status) values (pg_temp.uid('eddm'), 'complete') returning id into v_own;
  set local session_replication_role = replica;
  update public.characters set campaign_id = v_camp where id in (v_char, v_own);
  foreach v_name in array array['card', 'sheet', 'story'] loop
    insert into public.character_sections (character_id, owner_id, section, key_version, revision, iv, ciphertext, owner_signature)
    values (v_char, pg_temp.uid('edplayer'), v_name, 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), decode(repeat('00', 64), 'hex'));
  end loop;
  set local session_replication_role = origin;

  -- %1$L is the character, %2$L who the row claims wrote it
  v_edit := format('insert into public.character_edits (campaign_id, character_id, author_id, dm_key_version, dm_wrapped_key, owner_wrapped_key, iv, ciphertext, signature, sheet_revision, sheet_hash, sheet_signature) '
    || 'values (%L, %%1$L, %%2$L, 1, %L, %L, %L, %L, %L, 2, %L, %L)', v_camp,
    decode(repeat('00', 64), 'hex'), decode(repeat('00', 64), 'hex'), decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'),
    decode(repeat('00', 3374), 'hex'), decode(repeat('00', 32), 'hex'), decode(repeat('00', 3374), 'hex'));
  foreach v_name in array array['edplayer', 'edother', 'edstranger'] loop
    perform pg_temp.expect(v_name || ' writes no edit', pg_temp.try_as(v_name, format(v_edit, v_char, pg_temp.uid(v_name))), '42501');
  end loop;
  perform pg_temp.expect('nobody edits their own character this way', pg_temp.try_as('eddm', format(v_edit, v_own, pg_temp.uid('eddm'))), '23514 not_editable');
  perform pg_temp.expect('a DM writes one', pg_temp.try_as('eddm', format(v_edit, v_char, pg_temp.uid('eddm2'))), 'ok');
  perform pg_temp.expect('under their own name', (select (author_id = pg_temp.uid('eddm'))::text from public.character_edits where character_id = v_char), 'true');
  perform pg_temp.expect('one per character', left(pg_temp.try_as('eddm2', format(v_edit, v_char, pg_temp.uid('eddm2'))), 5), '23505');
  foreach v_name in array array['edplayer', 'eddm2', 'edowner', 'edother', 'edstranger'] loop
    perform pg_temp.expect(v_name || ' reads', pg_temp.try_as(v_name, format('select * from public.character_edits where character_id = %L', v_char)), case when v_name in ('edother', 'edstranger') then 'nothing' else 'ok' end);
  end loop;
  foreach v_name in array array['edplayer', 'edother', 'edstranger'] loop
    perform pg_temp.expect(v_name || ' changes no edit', pg_temp.try_as(v_name, format('update public.character_edits set iv = iv where character_id = %L', v_char)), 'nothing');
    perform pg_temp.expect(v_name || ' removes no edit', pg_temp.try_as(v_name, format('delete from public.character_edits where character_id = %L', v_char)), 'nothing');
  end loop;
  perform pg_temp.expect('an edit keeps its character', pg_temp.try_as('eddm', format('update public.character_edits set character_id = %L where character_id = %L', v_own, v_char)), '42501');
  perform pg_temp.expect('another DM goes on with it', pg_temp.try_as('eddm2', format('update public.character_edits set iv = iv where character_id = %L and revision = 1', v_char)), 'ok');
  perform pg_temp.expect('as its author, one revision on', (select (author_id = pg_temp.uid('eddm2'))::text || revision from public.character_edits where character_id = v_char), 'true2');
  perform pg_temp.expect('the owner hears about it once', (select count(*)::text from public.notifications where user_id = pg_temp.uid('edplayer') and kind = 'character_edited'), '1');

  -- Ending it is the owner's, with the revision they read
  v_sections := format('[{"section":"sheet","revision":2,"iv":"%s","ciphertext":"%s","signature":"%s"}]',
    encode(decode(repeat('00', 12), 'hex'), 'base64'), replace(encode(decode(repeat('01', 1024), 'hex'), 'base64'), E'\n', ''), replace(encode(decode(repeat('00', 64), 'hex'), 'base64'), E'\n', ''));
  foreach v_name in array array['eddm2', 'edother', 'edstranger'] loop
    perform pg_temp.expect(v_name || ' ends no edit', pg_temp.try_as(v_name, format('select public.settle_character_edit(%L, %L, 2, null)', v_char, pg_temp.edit_of(v_char))), '42501');
  end loop;
  perform pg_temp.expect('not an older revision', pg_temp.try_as('edplayer', format('select public.settle_character_edit(%L, %L, 1, %L)', v_char, pg_temp.edit_of(v_char), v_sections)), '40001 edit_changed');
  perform pg_temp.expect('not other sections', pg_temp.try_as('edplayer', format('select public.settle_character_edit(%L, %L, 2, %L)', v_char, pg_temp.edit_of(v_char), replace(v_sections, '"sheet"', '"play"'))), '22023');
  perform pg_temp.expect('not a skipped revision', case when pg_temp.try_as('edplayer', format('select public.settle_character_edit(%L, %L, 2, %L)', v_char, pg_temp.edit_of(v_char), replace(v_sections, '"revision":2', '"revision":5'))) = 'ok' then 'ok' else 'refused' end, 'refused');
  perform pg_temp.expect('it still waits, nothing is kept', (select count(*)::text from public.character_edits where character_id = v_char) || (select count(*)::text from public.character_checkpoints where character_id = v_char), '10');

  -- A former DM role's edit reaches nobody's character
  update public.campaign_members set role = 'player' where campaign_id = v_camp and user_id = pg_temp.uid('eddm2');
  perform pg_temp.expect('the owner reads nothing of a former DM', pg_temp.try_as('edplayer', format('select * from public.character_edits where character_id = %L', v_char)), 'nothing');
  perform pg_temp.expect('and takes nothing over', pg_temp.try_as('edplayer', format('select public.settle_character_edit(%L, %L, 2, %L)', v_char, pg_temp.edit_of(v_char), v_sections)), '40001 edit_changed');
  update public.campaign_members set role = 'dm' where campaign_id = v_camp and user_id = pg_temp.uid('eddm2');

  set local session_replication_role = replica;
  update public.character_sections set updated_at = now() - interval '1 hour' where character_id = v_char;
  set local session_replication_role = origin;
  v_former := pg_temp.edit_of(v_char);
  select count(*) into v_first from public.campaign_logs where campaign_id = v_camp;
  perform pg_temp.expect('the owner takes it over', pg_temp.try_as('edplayer', format('select public.settle_character_edit(%L, %L, 2, %L, %L, %L)', v_char, pg_temp.edit_of(v_char), v_sections, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'))), 'ok');
  perform pg_temp.expect('the edit is gone', (select count(*)::text from public.character_edits where character_id = v_char), '0');
  perform pg_temp.expect('the sheet is the next one', (select revision::text from public.character_sections where character_id = v_char and section = 'sheet'), '2');
  perform pg_temp.expect('the former state is kept', (select string_agg(c.reason || k.revision, ',' order by k.revision) from public.character_checkpoints c join public.character_checkpoint_sections k on k.checkpoint_id = c.id and k.section = 'sheet' where c.character_id = v_char), 'before_change1,approved2');
  perform pg_temp.expect('approved by its author', (select (approver_id = pg_temp.uid('eddm2'))::text || revision from public.character_approvals where character_id = v_char), 'true2');
  perform pg_temp.expect('one entry in the log', (select count(*)::text from public.campaign_logs where campaign_id = v_camp and event = 'character.edit_taken') || (select count(*) - v_first from public.campaign_logs where campaign_id = v_camp), '11');

  -- Keeping the own character changes nothing, and an edit ends with the campaign it was made in
  perform pg_temp.expect('the next edit', pg_temp.try_as('eddm', format(v_edit, v_char, pg_temp.uid('eddm'))), 'ok');
  -- Its revision counts from one again, so the id tells it from the former edit
  perform pg_temp.expect('an answer to the former edit ends no other', pg_temp.try_as('edplayer', format('select public.settle_character_edit(%L, %L, 1, null)', v_char, v_former)), '40001 edit_changed');
  perform pg_temp.expect('nor does a DM go on from it', pg_temp.try_as('eddm2', format('update public.character_edits set iv = iv where character_id = %L and id = %L and revision = 1', v_char, v_former)), 'nothing');
  perform pg_temp.expect('is declined', pg_temp.try_as('edplayer', format('select public.settle_character_edit(%L, %L, 1, null)', v_char, pg_temp.edit_of(v_char))), 'ok');
  perform pg_temp.expect('the sheet stays', (select revision::text from public.character_sections where character_id = v_char and section = 'sheet'), '2');
  perform pg_temp.expect('one more edit', pg_temp.try_as('eddm', format(v_edit, v_char, pg_temp.uid('eddm'))), 'ok');
  perform pg_temp.expect('its DM takes it back', pg_temp.try_as('eddm2', format('delete from public.character_edits where character_id = %L', v_char)), 'ok');
  perform pg_temp.expect('and another', pg_temp.try_as('eddm', format(v_edit, v_char, pg_temp.uid('eddm'))), 'ok');
  update public.characters set campaign_id = null where id = v_char;
  perform pg_temp.expect('gone with the campaign', (select count(*)::text from public.character_edits where character_id = v_char), '0');
  raise notice 'Edits of DM roles wait for the owner, who alone ends them, and never half.';
end;
$edits$;

-- The second factor of every account (20261230110000_second_factor.sql). now()
-- stands still in here, so rows are made older instead of waiting.
do $second_factor$
declare
  v_user uuid := pg_temp.uid('player');
  v_other uuid := pg_temp.uid('player2');
  v_session uuid := gen_random_uuid();
  v_step integer;
  v_try record;
begin
  -- What the code tries below: a digest made of one letter
  create function pg_temp.dig(p text) returns text language sql as 'select repeat(p, 64)';
  create function pg_temp.older(p_secret text, p_by interval) returns void language sql as $older$
    update public.sign_in_attempts a set created_at = a.created_at - p_by, mailed_at = array(select m - p_by from unnest(a.mailed_at) m) where a.secret_hash = pg_temp.dig(p_secret)
  $older$;

  perform pg_temp.expect('members read none of it', pg_temp.try_as('player', format('select 1 from public.%s', t)), '42501')
  from unnest(array['sign_in_attempts', 'trusted_devices', 'confirmed_sessions', 'mail_code_pauses']) t;
  perform pg_temp.expect('nor call it', pg_temp.try_as('player', format('select public.forget_second_factors(%L)', v_user)), '42501');
  perform pg_temp.expect('nor pause it', pg_temp.try_as('player', format('select public.pause_mail_codes(%L, true)', v_user)), '42501');

  -- A right code, once
  perform pg_temp.expect('opened', public.open_sign_in_attempt(v_user, v_session, false, pg_temp.dig('a'), pg_temp.dig('1'), 'sealed'), 'opened');
  select * into v_try from public.take_sign_in_try(pg_temp.dig('a'), pg_temp.dig('2'));
  perform pg_temp.expect('a wrong code', concat_ws(' ', v_try.state, v_try.tries_left), 'wrong 4');
  select * into v_try from public.take_sign_in_try(pg_temp.dig('a'), pg_temp.dig('1'));
  perform pg_temp.expect('the right code', concat_ws(' ', v_try.state, v_try.sealed_session, v_try.user_id = v_user, v_try.session_id = v_session), 'right sealed t t');
  perform pg_temp.expect('the session is no longer kept', (select count(*)::text from public.sign_in_attempts where sealed_session is not null), '0');
  perform pg_temp.expect('not twice', (select state from public.take_sign_in_try(pg_temp.dig('a'), pg_temp.dig('1'))), 'gone');
  perform pg_temp.expect('no attempt', (select state from public.take_sign_in_try(pg_temp.dig('f'), pg_temp.dig('1'))), 'gone');

  -- Five wrong ones end it, also for the right one; no text counts as a code
  perform public.open_sign_in_attempt(v_user, v_session, false, pg_temp.dig('b'), pg_temp.dig('1'), 'sealed');
  for v_step in 1..5 loop
    select * into v_try from public.take_sign_in_try(pg_temp.dig('b'), '');
  end loop;
  perform pg_temp.expect('the fifth', concat_ws(' ', v_try.state, v_try.tries_left), 'spent 0');
  perform pg_temp.expect('nothing after it', (select state from public.take_sign_in_try(pg_temp.dig('b'), pg_temp.dig('1'))), 'gone');

  -- Another code: a minute apart, three at most, none after a quarter of an hour; each counts ten minutes
  perform public.open_sign_in_attempt(v_other, v_session, false, pg_temp.dig('c'), pg_temp.dig('1'), 'sealed');
  perform pg_temp.expect('too soon', public.add_sign_in_code(pg_temp.dig('c'), pg_temp.dig('2')), 'wait');
  perform pg_temp.older('c', interval '6 minutes');
  perform pg_temp.expect('after a minute', public.add_sign_in_code(pg_temp.dig('c'), pg_temp.dig('2')), 'added');
  perform pg_temp.older('c', interval '5 minutes');
  perform pg_temp.expect('the first is too old', (select state from public.take_sign_in_try(pg_temp.dig('c'), pg_temp.dig('1'))), 'wrong');
  perform pg_temp.expect('a third', public.add_sign_in_code(pg_temp.dig('c'), pg_temp.dig('3')), 'added');
  perform pg_temp.older('c', interval '2 minutes');
  perform pg_temp.expect('no fourth', public.add_sign_in_code(pg_temp.dig('c'), pg_temp.dig('4')), 'enough');
  perform pg_temp.expect('the second still counts', (select state from public.take_sign_in_try(pg_temp.dig('c'), pg_temp.dig('2'))), 'right');
  perform public.open_sign_in_attempt(v_other, v_session, false, pg_temp.dig('d'), pg_temp.dig('1'), 'sealed');
  perform pg_temp.older('d', interval '10 minutes');
  perform pg_temp.expect('ten minutes are over', (select state from public.take_sign_in_try(pg_temp.dig('d'), pg_temp.dig('1'))), 'gone');
  perform pg_temp.expect('nor another code', public.add_sign_in_code(pg_temp.dig('d'), pg_temp.dig('2')), 'gone');

  -- An app's code is counted here and checked elsewhere
  perform public.open_sign_in_attempt(v_other, v_session, false, pg_temp.dig('e'), null, 'sealed');
  for v_step in 1..5 loop
    select * into v_try from public.take_sign_in_try(pg_temp.dig('e'), '');
    perform pg_temp.expect('app try ' || v_step, concat_ws(' ', v_try.state, v_try.sealed_session), 'taken sealed');
  end loop;
  perform pg_temp.expect('no sixth', (select state from public.take_sign_in_try(pg_temp.dig('e'), '')), 'gone');
  for v_step in 1..5 loop
    insert into public.sign_in_attempts (user_id, session_id, needs, known_device, secret_hash, tries) values (v_other, v_session, 'app', false, md5(v_step::text) || md5('x'), 5);
  end loop;
  perform public.open_sign_in_attempt(v_other, v_session, false, md5('strange') || md5('x'), null, 'sealed');
  perform public.open_sign_in_attempt(v_other, v_session, true, md5('known') || md5('x'), null, 'sealed');
  perform pg_temp.expect('thirty a day from strange devices', (select state from public.take_sign_in_try(md5('strange') || md5('x'), '')), 'too_many');
  perform pg_temp.expect('never the owner''s own', (select state from public.take_sign_in_try(md5('known') || md5('x'), '')), 'taken');

  -- Six mails an hour, twenty a day, known devices apart
  delete from public.sign_in_attempts;
  for v_step in 1..22 loop
    v_try := row(public.open_sign_in_attempt(v_user, v_session, false, md5(v_step::text) || md5('m'), pg_temp.dig('1'), 'sealed'));
    if v_step = 7 then
      perform pg_temp.expect('six an hour', (select count(*)::text from public.sign_in_attempts), '6');
      perform pg_temp.expect('the owner''s device gets its own', public.open_sign_in_attempt(v_user, v_session, true, md5('own') || md5('m'), pg_temp.dig('1'), 'sealed'), 'opened');
    end if;
    if v_step % 7 = 0 then
      update public.sign_in_attempts a set created_at = a.created_at - interval '2 hours', mailed_at = array(select m - interval '2 hours' from unnest(a.mailed_at) m);
    end if;
  end loop;
  perform pg_temp.expect('eighteen after three hours', (select count(*)::text from public.sign_in_attempts where not known_device), '19');
  perform public.open_sign_in_attempt(v_user, v_session, false, md5('20') || md5('n'), pg_temp.dig('1'), 'sealed');
  perform pg_temp.expect('twenty a day', public.open_sign_in_attempt(v_user, v_session, false, md5('21') || md5('n'), pg_temp.dig('1'), 'sealed'), 'too_many');

  -- A mail that never got out counts for nothing; after thirty we stop trying
  delete from public.sign_in_attempts;
  perform public.open_sign_in_attempt(v_user, v_session, false, pg_temp.dig('a'), pg_temp.dig('1'), 'sealed');
  perform public.take_back_sign_in_code(pg_temp.dig('a'), pg_temp.dig('2'));
  perform pg_temp.expect('only the last code', (select cardinality(code_hashes) || ' ' || unsent from public.sign_in_attempts), '1 0');
  perform public.take_back_sign_in_code(pg_temp.dig('a'), pg_temp.dig('1'));
  perform pg_temp.expect('no code is left', (select state from public.take_sign_in_try(pg_temp.dig('a'), pg_temp.dig('1'))), 'wrong');
  for v_step in 2..30 loop
    perform pg_temp.expect('no minute to wait', public.add_sign_in_code(pg_temp.dig('a'), pg_temp.dig('1')), 'added');
    perform public.take_back_sign_in_code(pg_temp.dig('a'), pg_temp.dig('1'));
  end loop;
  perform pg_temp.expect('thirty', public.add_sign_in_code(pg_temp.dig('a'), pg_temp.dig('1')), 'unsent');
  perform pg_temp.expect('nor a new attempt', public.open_sign_in_attempt(v_user, v_session, false, pg_temp.dig('b'), pg_temp.dig('1'), 'sealed'), 'unsent');
  perform pg_temp.expect('the owner''s device apart', public.open_sign_in_attempt(v_user, v_session, true, pg_temp.dig('b'), pg_temp.dig('1'), 'sealed'), 'opened');
  perform pg_temp.older('a', interval '1 hour');
  perform pg_temp.expect('an hour later', public.open_sign_in_attempt(v_user, v_session, false, pg_temp.dig('c'), pg_temp.dig('1'), 'sealed'), 'opened');

  -- An app's code somewhere else ends no session of a remembered device, everything else does
  insert into auth.sessions (id, user_id, aal) select gen_random_uuid(), v_user, 'aal1' from generate_series(1, 2);
  insert into public.confirmed_sessions (session_id, user_id, method) select s.id, v_user, case when row_number() over () = 1 then 'app-device' else 'mail-device' end from auth.sessions s where s.user_id = v_user;
  insert into auth.sessions (id, user_id, aal) values (v_session, v_user, 'aal2');
  delete from auth.sessions where user_id = v_user and aal = 'aal1' and id in (select session_id from public.confirmed_sessions where method = 'mail-device');
  insert into auth.sessions (id, user_id, aal) values (gen_random_uuid(), v_user, 'aal1');
  insert into auth.mfa_amr_claims (id, session_id, created_at, updated_at, authentication_method) values (gen_random_uuid(), v_session, now(), now(), 'totp');
  delete from auth.sessions where user_id = v_user and aal < 'aal2';
  perform pg_temp.expect('the remembered one stays', (select string_agg(c.method, ',') from auth.sessions s join public.confirmed_sessions c on c.session_id = s.id where s.user_id = v_user), 'app-device');
  perform pg_temp.expect('no other', (select count(*)::text from auth.sessions where user_id = v_user), '2');
  delete from auth.mfa_amr_claims where session_id = v_session;
  delete from auth.sessions where user_id = v_user;
  perform pg_temp.expect('without the app''s code it ends', (select count(*)::text from auth.sessions where user_id = v_user), '0');
  delete from public.confirmed_sessions where user_id = v_user;

  -- Whatever fails while it looks, the session ends: nobody is kept from signing out, and nobody stays in
  insert into auth.sessions (id, user_id, aal) values (gen_random_uuid(), v_user, 'aal1');
  insert into public.confirmed_sessions (session_id, user_id, method) select s.id, v_user, 'app-device' from auth.sessions s where s.user_id = v_user;
  insert into auth.sessions (id, user_id, aal) values (v_session, v_user, 'aal2');
  insert into auth.mfa_amr_claims (id, session_id, created_at, updated_at, authentication_method) values (gen_random_uuid(), v_session, now(), now(), 'totp');
  alter table public.confirmed_sessions rename column method to another_name;
  delete from auth.sessions where user_id = v_user and aal < 'aal2';
  alter table public.confirmed_sessions rename column another_name to method;
  perform pg_temp.expect('an error ends the remembered one, too', (select string_agg(aal::text, ',') from auth.sessions where user_id = v_user), 'aal2');
  delete from auth.sessions where user_id = v_user;
  delete from public.confirmed_sessions where user_id = v_user;

  -- What ends a device, and what stays
  delete from public.sign_in_attempts;
  insert into auth.sessions (id, user_id, aal) values (v_session, v_user, 'aal1');
  insert into public.confirmed_sessions (session_id, user_id, method) values (v_session, v_user, 'mail'), (gen_random_uuid(), v_user, 'mail-device'), (gen_random_uuid(), v_user, 'app-device');
  insert into public.trusted_devices (user_id, kind, factor, secret_hash) values (v_user, 'browser', 'mail', pg_temp.dig('a')), (v_user, 'assistant', 'app', pg_temp.dig('b')), (v_other, 'browser', 'mail', pg_temp.dig('a'));
  perform public.open_sign_in_attempt(v_user, v_session, false, pg_temp.dig('a'), pg_temp.dig('1'), 'sealed');
  perform public.forget_second_factors(v_user);
  perform pg_temp.expect('the other account keeps its own', (select count(*)::text || bool_and(user_id = v_other) from public.trusted_devices), '1true');
  perform pg_temp.expect('sessions with a code stay', (select string_agg(method, ',') from public.confirmed_sessions where user_id = v_user), 'mail');
  perform pg_temp.expect('codes on their way end', (select state from public.take_sign_in_try(pg_temp.dig('a'), pg_temp.dig('1'))), 'gone');

  -- Nothing stays longer than the privacy policy says
  perform public.open_sign_in_attempt(v_user, v_session, false, pg_temp.dig('c'), pg_temp.dig('1'), 'sealed');
  perform pg_temp.older('c', interval '10 minutes');
  perform private.purge_sign_ins();
  perform pg_temp.expect('an old one is closed', (select (finished_at is not null and sealed_session is null)::text from public.sign_in_attempts where secret_hash = pg_temp.dig('c')), 'true');
  perform pg_temp.older('c', interval '24 hours');
  perform pg_temp.older('a', interval '1 hour');
  update public.trusted_devices set created_at = now() - interval '30 days', expires_at = now();
  delete from auth.sessions where id = v_session;
  perform private.purge_sign_ins();
  perform pg_temp.expect('a day later it is gone', (select count(*)::text from public.sign_in_attempts), '1');
  perform pg_temp.expect('devices after 30 days', (select count(*)::text from public.trusted_devices), '0');
  perform pg_temp.expect('notes with their session', (select count(*)::text from public.confirmed_sessions where user_id = v_user), '0');
  begin
    insert into public.trusted_devices (user_id, kind, factor, secret_hash, expires_at) values (v_user, 'browser', 'mail', pg_temp.dig('a'), now() + interval '31 days');
    raise exception 'no device for longer than 30 days';
  exception when check_violation then null;
  end;

  -- The pause: an admin, one at a time, 24 hours, always in the log
  begin
    perform public.pause_mail_codes(v_user, true);
    raise exception 'only admins pause the codes';
  exception when insufficient_privilege then null;
  end;
  update public.profiles set is_admin = true where id = v_user;
  delete from public.admin_audit_logs;
  perform pg_temp.expect('paused', (public.pause_mail_codes(v_user, true, '192.0.2.1') = now() + interval '24 hours')::text, 'true');
  perform public.pause_mail_codes(v_user, true);
  insert into auth.sessions (id, user_id, aal) values (v_session, v_user, 'aal1');
  insert into public.confirmed_sessions (session_id, user_id, method) values (v_session, v_user, 'pause');
  perform private.purge_sign_ins();
  perform pg_temp.expect('counts while it runs', (select count(*)::text from public.confirmed_sessions where method = 'pause'), '1');
  perform pg_temp.expect('one at a time', (select count(*)::text from public.mail_code_pauses), '1');
  perform pg_temp.expect('ended', coalesce(public.pause_mail_codes(v_user, false)::text, 'none'), 'none');
  perform pg_temp.expect('then a code is needed', (select count(*)::text from public.confirmed_sessions where method = 'pause'), '0');
  perform public.pause_mail_codes(v_user, false);
  perform public.pause_mail_codes(v_user, true);
  insert into public.confirmed_sessions (session_id, user_id, method) values (v_session, v_user, 'pause');
  update public.mail_code_pauses set started_at = started_at - interval '24 hours', ends_at = ends_at - interval '24 hours' where ended_at is null;
  perform private.purge_sign_ins();
  perform private.purge_sign_ins();
  perform pg_temp.expect('also when it ends by itself', (select count(*)::text from public.confirmed_sessions where method = 'pause'), '0');
  perform pg_temp.expect('in the log', (select string_agg(action, ',' order by action) from public.admin_audit_logs), 'mail_code_pause_ended,mail_code_pause_expired,mail_code_pause_started,mail_code_pause_started');

  -- How long a sign-in lasts (20261230115000_stay_signed_in.sql)
  delete from auth.sessions where user_id = v_user;
  delete from public.confirmed_sessions;
  perform pg_temp.expect('nobody notes a use', pg_temp.try_as('player', format('select public.note_sign_in_use(%L, %L)', v_user, v_session)), '42501');
  -- As if the notes began 60 days ago
  create or replace function private.sign_ins_noted_since() returns timestamptz language sql immutable set search_path = '' as $f$ select now() - interval '60 days' $f$;
  for v_step in 1..10 loop
    insert into auth.sessions (id, user_id, aal, created_at, refreshed_at) values (
      ('0190a000-0000-7000-8000-00000000000' || to_hex(v_step))::uuid, v_user, case when v_step in (7, 8) then 'aal2' else 'aal1' end::auth.aal_level, now() - case v_step when 6 then interval '2 days' else interval '90 days' end,
      (now() - case when v_step in (8, 10) then interval '31 days' else interval '1 day' end) at time zone 'utc');
  end loop;
  insert into public.confirmed_sessions (session_id, user_id, method, stays, used_at, browser, system, country)
  select ('0190a000-0000-7000-8000-00000000000' || v.n)::uuid, v_user, 'mail', v.stays, now() - v.unused, 'Firefox', 'Linux', 'DE'
  from (values (1, true, interval '29 days'), (2, true, interval '30 days'), (3, false, interval '23 hours'), (4, false, interval '24 hours'), (5, true, interval '20 hours')) v (n, stays, unused);
  insert into public.account_devices (user_id, device_hash, last_seen_at) values (v_user, pg_temp.dig('a'), now() - interval '29 days'), (v_user, pg_temp.dig('b'), now() - interval '31 days'), (v_other, pg_temp.dig('a'), now() - interval '29 days');
  perform public.note_sign_in_use(v_user, c.session_id, pg_temp.dig('a')) from public.confirmed_sessions c where c.user_id = v_user;
  perform public.note_sign_in_use(v_other, '0190a000-0000-7000-8000-000000000005', pg_temp.dig('c'));
  perform pg_temp.expect('a use counts once a day, never for one that is over', (select string_agg(right(session_id::text, 1), '' order by session_id) from public.confirmed_sessions where used_at = now()), '13');
  perform private.end_unused_sign_ins();
  -- 6 never showed a second factor; 7 and 8 have an app and no note, 9 and 10 are from before the notes
  perform pg_temp.expect('the unused ones end', (select string_agg(right(id::text, 1), '' order by id) from auth.sessions where user_id = v_user), '13579');
  perform private.purge_account_devices();
  perform pg_temp.expect('devices with the use, for one account only', (select string_agg(left(device_hash, 1) || (user_id = v_user) || (last_seen_at = now()), ',' order by user_id = v_user) from public.account_devices where user_id in (v_user, v_other)), 'afalsefalse,atruetrue');
  -- What ran out is remembered for 30 days, until everything of the account is ended on purpose
  perform private.purge_sign_ins();
  perform pg_temp.expect('kept as run out', (select string_agg(right(session_id::text, 1) || (ran_out_at is not null), ',' order by session_id) from public.confirmed_sessions where user_id = v_user), '1false,2true,3false,4true,5false');
  perform pg_temp.expect('without where and when it was used', (select string_agg(right(session_id::text, 1), '' order by session_id) from public.confirmed_sessions where user_id = v_user and used_at is null and browser is null and system is null and country is null and confirmed_at = 'epoch' and not stays), '24');
  perform pg_temp.expect('the others know it still', (select string_agg(right(session_id::text, 1), '' order by session_id) from public.confirmed_sessions where user_id = v_user and used_at is not null and browser = 'Firefox' and system = 'Linux' and country = 'DE' and confirmed_at > 'epoch'), '135');
  -- The server noted it, but the sign-in service did not end it
  insert into auth.sessions (id, user_id, aal, created_at, refreshed_at) values ('0190a000-0000-7000-8000-000000000004', v_user, 'aal1', now() - interval '90 days', now() at time zone 'utc');
  perform private.end_unused_sign_ins();
  perform pg_temp.expect('the next run does', (select count(*)::text from auth.sessions where id = '0190a000-0000-7000-8000-000000000004'), '0');
  update public.confirmed_sessions set ran_out_at = now() - interval '31 days' where session_id = '0190a000-0000-7000-8000-000000000002';
  perform private.purge_sign_ins();
  perform pg_temp.expect('not for longer', (select string_agg(right(session_id::text, 1), '' order by session_id) from public.confirmed_sessions where user_id = v_user), '1345');
  perform public.forget_second_factors(v_user);
  perform pg_temp.expect('nor after an end on purpose', (select string_agg(right(session_id::text, 1), '' order by session_id) from public.confirmed_sessions where user_id = v_user), '135');
  delete from auth.sessions where user_id = v_user;

  -- Where the account is signed in and what changed about it (20261230130000_devices_and_history.sql)
  delete from public.confirmed_sessions where user_id = v_user;
  perform pg_temp.expect('nobody lists devices', pg_temp.try_as('player', format('select * from public.list_account_sessions(%L)', v_user)), '42501');
  perform pg_temp.expect('nobody ends one', pg_temp.try_as('player', format('select public.end_account_session(%L, %L)', v_user, v_session)), '42501');
  perform pg_temp.expect('nobody replaces codes', pg_temp.try_as('player', format('select public.replace_recovery_codes(%L, array[''a''])', v_user)), '42501');
  perform pg_temp.expect('nobody reads the history', pg_temp.try_as('player', 'select 1 from public.account_events'), '42501');
  for v_step in 1..5 loop
    insert into auth.sessions (id, user_id, aal, created_at) values (('0190a000-0000-7000-8000-00000000000' || v_step)::uuid, v_user, case v_step when 4 then 'aal2' else 'aal1' end::auth.aal_level, now() - v_step * interval '1 hour');
  end loop;
  -- 3 never showed a second factor, 4 has an app and no note, 5 ran out
  insert into public.confirmed_sessions (session_id, user_id, method, used_at, browser) values
    ('0190a000-0000-7000-8000-000000000001', v_user, 'mail', now() - interval '2 days', 'Assistant'),
    ('0190a000-0000-7000-8000-000000000002', v_user, 'mail', now(), 'Firefox'),
    ('0190a000-0000-7000-8000-000000000005', v_user, 'mail', now() - interval '31 days', 'Chrome');
  perform pg_temp.expect('the sign-ins that count, last used first', (select string_agg(right(session_id::text, 1) || coalesce(browser, ''), ',') from public.list_account_sessions(v_user)), '2Firefox,4,1Assistant');
  perform pg_temp.expect('nobody else''s', (select count(*)::text from public.list_account_sessions(v_other)), '0');
  insert into public.trusted_devices (user_id, kind, factor, secret_hash) values (v_user, 'assistant', 'mail', pg_temp.dig('e'));
  perform pg_temp.expect('not from another account', public.end_account_session(v_other, '0190a000-0000-7000-8000-000000000002')::text, 'false');
  perform pg_temp.expect('one ends', public.end_account_session(v_user, '0190a000-0000-7000-8000-000000000002')::text, 'true');
  perform pg_temp.expect('with its note, the others stay', (select string_agg(right(session_id::text, 1), '' order by session_id) from public.confirmed_sessions where user_id = v_user), '15');
  perform pg_temp.expect('the assistant is still remembered', (select count(*)::text from public.trusted_devices where user_id = v_user), '1');
  perform public.end_account_session(v_user, '0190a000-0000-7000-8000-000000000001');
  perform pg_temp.expect('until its own ends', (select count(*)::text from public.trusted_devices where user_id = v_user), '0');
  perform pg_temp.expect('twice is no error', public.end_account_session(v_user, '0190a000-0000-7000-8000-000000000001')::text, 'false');
  perform public.replace_recovery_codes(v_user, array(select repeat(md5(v_round || n::text), 2) from generate_series(1, 8) n)) from generate_series(1, 2) v_round;
  perform pg_temp.expect('eight codes, never more', (select count(*)::text from public.user_recovery_codes where user_id = v_user), '8');
  insert into public.account_events (user_id, event, created_at) values (v_user, 'passwordChanged', now() - interval '179 days'), (v_user, 'appOn', now() - interval '181 days'), (v_other, 'newDevice', now());
  perform private.purge_account_events();
  perform pg_temp.expect('changes for 180 days', (select string_agg(event, ',' order by created_at) from public.account_events), 'passwordChanged,newDevice');
  delete from auth.sessions where user_id = v_user;
  delete from public.confirmed_sessions where user_id = v_user;

  -- Everything goes with the account
  insert into public.trusted_devices (user_id, kind, factor, secret_hash) values (v_other, 'browser', 'mail', pg_temp.dig('a'));
  insert into public.confirmed_sessions (session_id, user_id, method) values (gen_random_uuid(), v_other, 'mail');
  perform public.open_sign_in_attempt(v_other, v_session, false, pg_temp.dig('d'), pg_temp.dig('1'), 'sealed');
  perform pg_temp.close_account(v_other);
  perform pg_temp.expect('nothing of a deleted account', ((select count(*) from public.trusted_devices where user_id = v_other) + (select count(*) from public.confirmed_sessions where user_id = v_other) + (select count(*) from public.sign_in_attempts where user_id = v_other) + (select count(*) from public.account_events where user_id = v_other))::text, '0');
  raise notice 'A second factor for every account: codes, devices, their ends and the pause.';
end;
$second_factor$;

-- Answers to a proposal wait until a DM role has opened them (20261229180000): only DM roles mark, only answers that
-- are there, with the server's time; a new answer or a new version of the proposal starts over
do $answers$
declare
  v_camp uuid;
  v_char uuid;
  v_name text;
  v_answer text;
  v_mark text;
  v_seen text;
begin
  insert into t_users (name) values ('anowner'), ('andm'), ('anplayer'), ('another'), ('anguest');
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, last_sign_in_at)
  select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-' || name || '@example.test',
         jsonb_build_object('username', 'rolestest' || name), now() - interval '100 days', now()
  from t_users where name in ('anowner', 'andm', 'anplayer', 'another', 'anguest');
  insert into public.campaigns (owner_id, title) values (pg_temp.uid('anowner'), 'Answers test') returning id into v_camp;
  insert into public.campaign_members (campaign_id, user_id, role) values
    (v_camp, pg_temp.uid('anowner'), 'owner'), (v_camp, pg_temp.uid('andm'), 'dm'), (v_camp, pg_temp.uid('anplayer'), 'player'),
    (v_camp, pg_temp.uid('another'), 'player'), (v_camp, pg_temp.uid('anguest'), 'guest');
  insert into public.characters (owner_id, status) values (pg_temp.uid('anplayer'), 'complete') returning id into v_char;
  set local session_replication_role = replica;
  update public.characters set campaign_id = v_camp, rekey_required = false where id = v_char;
  set local session_replication_role = origin;
  perform pg_temp.expect('a DM proposes', pg_temp.try_as('andm', format(
    'insert into public.character_proposals (campaign_id, character_id, author_id, status, dm_key_version, dm_wrapped_key, owner_wrapped_key, dm_iv, dm_ciphertext, dm_signature) values (%L, %L, %L, ''sent'', 1, %L, %L, %L, %L, %L)',
    v_camp, v_char, pg_temp.uid('andm'), decode(repeat('00', 64), 'hex'), decode(repeat('00', 64), 'hex'), decode(repeat('00', 12), 'hex'), decode(repeat('00', 64), 'hex'), decode(repeat('00', 64), 'hex'))), 'ok');

  v_mark := format('update public.character_proposals set answers_seen_at = ''2020-01-01'' where character_id = %L', v_char);
  v_seen := format('select coalesce((answers_seen_at = now())::text, ''open'') from public.character_proposals where character_id = %L', v_char);
  -- %1$s is the revision, %2$L a byte that tells the answers apart
  v_answer := format('update public.character_proposals set player_revision = %%1$s, player_iv = %L, player_ciphertext = decode(repeat(%%2$L, 64), ''hex''), player_signature = %L, answers_seen_at = now() where character_id = %L',
    decode(repeat('00', 12), 'hex'), decode(repeat('00', 64), 'hex'), v_char);
  perform pg_temp.try_as('andm', v_mark);
  execute v_seen into v_name;
  perform pg_temp.expect('nothing to mark before an answer', v_name, 'open');
  perform pg_temp.expect('the owner answers', pg_temp.try_as('anplayer', format(v_answer, 1, '01')), 'ok');
  execute v_seen into v_name;
  perform pg_temp.expect('an answer waits, whatever it claims', v_name, 'open');
  perform pg_temp.expect('the owner marks nothing', pg_temp.try_as('anplayer', v_mark), '42501');
  foreach v_name in array array['another', 'anguest', 'stranger'] loop
    perform pg_temp.expect(v_name || ' marks nothing', pg_temp.try_as(v_name, v_mark), 'nothing');
  end loop;
  perform pg_temp.expect('a DM role marks', pg_temp.try_as('anowner', v_mark), 'ok');
  execute v_seen into v_name;
  perform pg_temp.expect('with the server''s time', v_name, 'true');
  perform pg_temp.expect('the revision and its author stay', (select status || revision || (author_id = pg_temp.uid('andm'))::text from public.character_proposals where character_id = v_char), 'answered1true');
  perform pg_temp.expect('the owner answers anew', pg_temp.try_as('anplayer', format(v_answer, 1, '02')), 'ok');
  execute v_seen into v_name;
  perform pg_temp.expect('new answers wait again', v_name, 'open');
  perform pg_temp.try_as('andm', v_mark);
  perform pg_temp.expect('a new version', pg_temp.try_as('andm', format('update public.character_proposals set status = ''sent'', dm_ciphertext = %L where character_id = %L', decode(repeat('01', 64), 'hex'), v_char)), 'ok');
  execute v_seen into v_name;
  perform pg_temp.expect('starts over', v_name, 'open');
  raise notice 'Answers to proposals wait until a DM role has opened them.';
end;
$answers$;

-- The loot of an ended fight is handed out or skipped (20261230090000), and handing out always wins. What two devices
-- do at the same moment stands in scripts/db-once.sh
do $loot$
declare
  v_camp uuid;
  v_far uuid;
  v_fight uuid;
  v_running uuid;
  v_first uuid := gen_random_uuid();
  v_second uuid := gen_random_uuid();
  v_skip text;
  v_hand text := 'select 1 where public.distribute_encounter_loot(%L, %L, %L, %L, ''[]'')';
  v_row text;
  v_name text;
begin
  insert into t_users (name) values ('lootowner'), ('lootdm'), ('lootplayer'), ('lootguest'), ('lootfar');
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, last_sign_in_at)
  select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-' || name || '@example.test',
         jsonb_build_object('username', 'rolestest' || name), now() - interval '100 days', now()
  from t_users where name like 'loot%';
  insert into public.campaigns (owner_id, title) values (pg_temp.uid('lootowner'), 'Loot test') returning id into v_camp;
  insert into public.campaigns (owner_id, title) values (pg_temp.uid('lootfar'), 'Far loot test') returning id into v_far;
  insert into public.campaign_members (campaign_id, user_id, role) values
    (v_camp, pg_temp.uid('lootowner'), 'owner'), (v_camp, pg_temp.uid('lootdm'), 'dm'), (v_camp, pg_temp.uid('lootplayer'), 'player'),
    (v_camp, pg_temp.uid('lootguest'), 'guest'), (v_far, pg_temp.uid('lootfar'), 'owner');
  insert into public.campaign_encounters (campaign_id, status, started_by, ended_at) values (v_camp, 'ended', pg_temp.uid('lootdm'), now()) returning id into v_fight;
  insert into public.campaign_encounters (campaign_id, status, started_by) values (v_camp, 'running', pg_temp.uid('lootdm')) returning id into v_running;
  v_skip := format('select 1 where public.skip_encounter_loot(%L, %L)', v_camp, v_fight);
  v_row := format('select (skipped)::text || (distribution_id = %L)::text || (distribution_id = %L)::text from public.campaign_encounter_loot where encounter_id = %L', v_first, v_second, v_fight);

  foreach v_name in array array['lootplayer', 'lootguest', 'lootfar', 'stranger'] loop
    perform pg_temp.expect(v_name || ' skips nothing', pg_temp.try_as(v_name, v_skip), '42501');
  end loop;
  perform pg_temp.expect('a fight of another campaign', pg_temp.try_as('lootfar', format('select public.skip_encounter_loot(%L, %L)', v_far, v_fight)), 'P0002 encounter_not_found');
  perform pg_temp.expect('a running fight', pg_temp.try_as('lootdm', format('select public.skip_encounter_loot(%L, %L)', v_camp, v_running)), 'P0002 encounter_not_found');
  perform pg_temp.expect('a DM role skips', pg_temp.try_as('lootdm', v_skip), 'ok');
  perform pg_temp.expect('a second time changes nothing', pg_temp.try_as('lootowner', v_skip), 'nothing');
  execute v_row into v_name;
  perform pg_temp.expect('it says skipped', v_name, 'truefalsefalse');
  perform pg_temp.expect('nobody else reads it', pg_temp.try_as('lootplayer', 'select 1 from public.campaign_encounter_loot'), 'nothing');
  perform pg_temp.expect('nobody writes it past the functions', pg_temp.try_as('lootdm', format('update public.campaign_encounter_loot set skipped = false where encounter_id = %L', v_fight)), '42501');
  perform pg_temp.expect('handed out after all', pg_temp.try_as('lootowner', format(v_hand, v_camp, v_fight, v_first, null)), 'ok');
  execute v_row into v_name;
  perform pg_temp.expect('it is no longer skipped', v_name, 'falsetruefalse');
  perform pg_temp.expect('handed out, so nobody skips it', pg_temp.try_as('lootdm', v_skip), '40001 loot_distributed');
  perform pg_temp.expect('nor hands it out again unknowing', pg_temp.try_as('lootdm', format(v_hand, v_camp, v_fight, v_second, null)), '40001 loot_distributed');
  execute v_row into v_name;
  perform pg_temp.expect('the first one stays', v_name, 'falsetruefalse');
  perform pg_temp.expect('more on purpose', pg_temp.try_as('lootdm', format(v_hand, v_camp, v_fight, v_second, v_first)), 'ok');
  raise notice 'The loot of a fight is handed out once or skipped, and handing out wins.';
end;
$loot$;

-- Rows a member can open (20261230095500): editors of wiki entries and acceptances of quests with their entry, storage
-- and the list of files for DM roles and for one's own; files themselves open as before
do $opens$
declare
  v_camp uuid;
  v_far uuid;
  v_entry uuid := gen_random_uuid();
  v_quest uuid := gen_random_uuid();
  v_char uuid;
  v_name text;
  v_seen text;
  v_got text;
  v_editors text;
  v_quests text;
  v_file text;
begin
  insert into t_users (name) values ('openowner'), ('opendm'), ('openplayer'), ('openother'), ('openguest'), ('openfar');
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, last_sign_in_at)
  select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-' || name || '@example.test',
         jsonb_build_object('username', 'rolestest' || name), now() - interval '100 days', now()
  from t_users where name like 'open%';
  insert into public.campaigns (owner_id, title) values (pg_temp.uid('openowner'), 'Open test') returning id into v_camp;
  insert into public.campaigns (owner_id, title) values (pg_temp.uid('openfar'), 'Far open test') returning id into v_far;
  insert into public.campaign_members (campaign_id, user_id, role) values
    (v_camp, pg_temp.uid('openowner'), 'owner'), (v_camp, pg_temp.uid('opendm'), 'dm'), (v_camp, pg_temp.uid('openplayer'), 'player'),
    (v_camp, pg_temp.uid('openother'), 'player'), (v_camp, pg_temp.uid('openguest'), 'guest'), (v_far, pg_temp.uid('openfar'), 'owner');
  insert into public.characters (owner_id, campaign_id) values (pg_temp.uid('openplayer'), v_camp) returning id into v_char;
  insert into public.campaign_content (id, campaign_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
  select e.id, v_camp, pg_temp.uid('opendm'), e.kind, 'party', 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), '\x01'
  from (values (v_entry, 'wiki'), (v_quest, 'quest')) as e (id, kind);
  insert into public.wiki_editors (campaign_id, content_id, character_id) values (v_camp, v_entry, v_char);
  insert into public.campaign_quest_acceptances (quest_id, campaign_id, character_id, accepted_by) values (v_quest, v_camp, v_char, pg_temp.uid('openplayer'));
  v_editors := format('select 1 from public.wiki_editors where content_id = %L', v_entry);
  v_quests := format('select 1 from public.campaign_quest_acceptances where quest_id = %L', v_quest);

  foreach v_seen in array array['party', 'gm', 'selected', 'selected for the player', 'selected before'] loop
    update public.campaign_content set visibility = split_part(v_seen, ' ', 1), key_version = key_version + 1, revision = revision + 1 where id in (v_entry, v_quest);
    if v_seen = 'selected for the player' then
      insert into public.campaign_content_key_grants (content_id, campaign_id, key_version, recipient_kind, recipient_id, wrapped_key)
      select c.id, v_camp, c.key_version, 'user', pg_temp.uid('openplayer'), '\x01' from public.campaign_content c where c.id in (v_entry, v_quest);
    end if;
    v_got := '';
    foreach v_name in array array['openowner', 'opendm', 'openplayer', 'openother', 'openguest', 'openfar'] loop
      perform pg_temp.expect('editors and acceptances go together: ' || v_seen || ' ' || v_name, pg_temp.try_as(v_name, v_editors), pg_temp.try_as(v_name, v_quests));
      if pg_temp.try_as(v_name, v_editors) = 'ok' then v_got := v_got || ' ' || substr(v_name, 5); end if;
    end loop;
    perform pg_temp.expect('who opens the rows: ' || v_seen, v_got, case v_seen when 'party' then ' owner dm player other guest' when 'selected for the player' then ' owner dm player' else ' owner dm' end);
  end loop;
  perform pg_temp.expect('a DM role takes the right to write', pg_temp.try_as('opendm', format('delete from public.wiki_editors where content_id = %L', v_entry)), 'ok');
  perform pg_temp.expect('and gives it again', pg_temp.try_as('opendm', format('insert into public.wiki_editors (campaign_id, content_id, character_id) values (%L, %L, %L) returning id', v_camp, v_entry, v_char)), 'ok');

  insert into public.storage_usage (subject_type, subject_id) values ('campaign', v_camp), ('user', pg_temp.uid('openplayer')), ('user', pg_temp.uid('openother')) on conflict do nothing;
  v_file := v_camp || '/open-';
  insert into public.media_objects (bucket_id, object_path, subject_type, subject_id, uploaded_by, byte_size) values
    ('campaign-assets-secure', v_file || 'dm.bin', 'campaign', v_camp, pg_temp.uid('opendm'), 5),
    ('campaign-assets-secure', v_file || 'player.bin', 'campaign', v_camp, pg_temp.uid('openplayer'), 5),
    ('user-avatars', pg_temp.uid('openother') || '/open.webp', 'user', pg_temp.uid('openother'), pg_temp.uid('openother'), 5);
  foreach v_name in array array['openowner', 'opendm', 'openplayer', 'openother', 'openguest', 'openfar'] loop
    v_seen := case when v_name in ('openowner', 'opendm') then 'ok' else 'nothing' end;
    perform pg_temp.expect('storage of the campaign: ' || v_name, pg_temp.try_as(v_name, format('select 1 from public.storage_usage where subject_id = %L', v_camp)), v_seen);
    perform pg_temp.expect('its parts: ' || v_name, pg_temp.try_as(v_name, format('select * from public.campaign_storage_breakdown(%L)', v_camp)), case v_seen when 'ok' then 'ok' else '42501' end);
    perform pg_temp.expect('a file of a DM role: ' || v_name, pg_temp.try_as(v_name, format('select 1 from public.media_objects where object_path = %L', v_file || 'dm.bin')), v_seen);
    perform pg_temp.expect('a file of a player: ' || v_name, pg_temp.try_as(v_name, format('select 1 from public.media_objects where object_path = %L', v_file || 'player.bin')), case v_name when 'openplayer' then 'ok' else v_seen end);
    perform pg_temp.expect('a picture of an account: ' || v_name, pg_temp.try_as(v_name, format('select 1 from public.media_objects where object_path like %L', '%/open.webp')), case v_name when 'openother' then 'ok' else 'nothing' end);
    perform pg_temp.expect('the file itself opens for members: ' || v_name, public.can_read_media(pg_temp.uid(v_name), 'campaign-assets-secure', v_file || 'dm.bin')::text, (v_name <> 'openfar')::text);
  end loop;
  perform pg_temp.expect('one''s own storage', pg_temp.try_as('openplayer', format('select 1 from public.storage_usage where subject_id = %L', pg_temp.uid('openplayer'))), 'ok');
  perform pg_temp.expect('nobody else''s', pg_temp.try_as('openplayer', format('select 1 from public.storage_usage where subject_id = %L', pg_temp.uid('openother'))), 'nothing');
  raise notice 'Editors, acceptances, storage and files are listed for whoever can open them.';
end;
$opens$;

-- The group rests together (20261230120000): DM roles lead it, each player answers for their own characters, an answer
-- counts for the terms it was given to, and a started rest waits for everyone it is for
do $rests$
declare
  v_camp uuid;
  v_char uuid;
  v_other uuid;
  v_npc uuid;
  v_rest uuid := gen_random_uuid();
  v_second uuid := gen_random_uuid();
  v_iv text := repeat('00', 12);
  v_sealed text := repeat('00', 1024);
  v_open text;
  v_place text;
  v_name text;
begin
  insert into t_users (name) values ('reowner'), ('redm'), ('replayer'), ('reother'), ('restranger');
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, last_sign_in_at)
  select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-' || name || '@example.test',
         jsonb_build_object('username', 'rolestest' || name), now() - interval '100 days', now()
  from t_users where name in ('reowner', 'redm', 'replayer', 'reother', 'restranger');
  insert into public.campaigns (owner_id, title) values (pg_temp.uid('reowner'), 'Rests test') returning id into v_camp;
  insert into public.campaign_members (campaign_id, user_id, role) values
    (v_camp, pg_temp.uid('reowner'), 'owner'), (v_camp, pg_temp.uid('redm'), 'dm'),
    (v_camp, pg_temp.uid('replayer'), 'player'), (v_camp, pg_temp.uid('reother'), 'player');
  insert into public.characters (owner_id, status) values (pg_temp.uid('replayer'), 'complete') returning id into v_char;
  insert into public.characters (owner_id, status) values (pg_temp.uid('reother'), 'complete') returning id into v_other;
  insert into public.characters (owner_id, status) values (pg_temp.uid('redm'), 'complete') returning id into v_npc;
  set local session_replication_role = replica;
  update public.characters set campaign_id = v_camp where id in (v_char, v_other);
  update public.characters set campaign_id = v_camp, kind = 'npc' where id = v_npc;
  set local session_replication_role = origin;

  v_open := format('select public.open_campaign_rest(%L, %%L, 1, decode(%L, ''hex''), decode(%L, ''hex''))', v_camp, v_iv, v_sealed);
  -- %1$L is the character, %2$L the place, %3$s the terms
  v_place := format('select public.place_rest_character(%L, %%1$L, %%2$L, %%3$s)', v_rest);

  foreach v_name in array array['replayer', 'restranger'] loop
    perform pg_temp.expect(v_name || ' opens no rest', pg_temp.try_as(v_name, format(v_open, v_rest)), '42501');
  end loop;
  perform pg_temp.expect('a DM opens a rest', pg_temp.try_as('redm', format(v_open, v_rest)), 'ok');
  perform pg_temp.expect('one at a time', pg_temp.try_as('reowner', format(v_open, v_second)), '40001 rest_changed');
  perform pg_temp.expect('members read it', pg_temp.try_as('replayer', 'select 1 from public.campaign_rests'), 'ok');
  perform pg_temp.expect('nobody else does', pg_temp.try_as('restranger', 'select 1 from public.campaign_rests'), 'nothing');
  perform pg_temp.expect('nobody writes past the functions', pg_temp.try_as('redm', 'update public.campaign_rests set terms = 9'), '42501');
  perform pg_temp.expect('nor the characters', pg_temp.try_as('replayer', 'delete from public.campaign_rest_characters'), '42501');

  perform pg_temp.expect('a player joins', pg_temp.try_as('replayer', format(v_place, v_char, 'waiting', 1)), 'ok');
  perform pg_temp.expect('and is ready', pg_temp.try_as('replayer', format(v_place, v_char, 'ready', 1)), 'ok');
  perform pg_temp.expect('not for somebody else', pg_temp.try_as('replayer', format(v_place, v_other, 'ready', 1)), '42501');
  perform pg_temp.expect('no DM says so either', pg_temp.try_as('redm', format(v_place, v_char, 'ready', 1)), '42501');
  perform pg_temp.expect('a player takes nobody along', pg_temp.try_as('replayer', format(v_place, v_other, 'added', 1)), '42501');
  perform pg_temp.expect('a stranger does nothing', pg_temp.try_as('restranger', format(v_place, v_char, 'ready', 1)), '42501');
  perform pg_temp.expect('NPCs are not on the list', pg_temp.try_as('redm', format(v_place, v_npc, 'added', 1)), '42501');
  perform pg_temp.expect('a DM takes somebody along', pg_temp.try_as('redm', format(v_place, v_other, 'added', 1)), 'ok');
  perform pg_temp.expect('or leaves them out', pg_temp.try_as('redm', format(v_place, v_other, 'out', 1)), 'ok');
  perform pg_temp.expect('which stands', pg_temp.try_as('reother', format(v_place, v_other, 'waiting', 1)), '40001 rest_left_out');
  perform pg_temp.expect('until a DM changes it', pg_temp.try_as('redm', format(v_place, v_other, 'added', 1)), 'ok');

  perform pg_temp.expect('no player changes the length', pg_temp.try_as('replayer', format('select public.revise_campaign_rest(%L, 1, true, 1, decode(%L, ''hex''), decode(%L, ''hex''))', v_rest, v_iv, v_sealed)), '42501');
  perform pg_temp.expect('a longer one', pg_temp.try_as('redm', format('select public.revise_campaign_rest(%L, 1, false, 1, decode(%L, ''hex''), decode(%L, ''hex''))', v_rest, v_iv, v_sealed)), 'ok');
  perform pg_temp.expect('leaves them ready', (select state from public.campaign_rest_characters where character_id = v_char), 'ready');
  perform pg_temp.expect('not from an old state', pg_temp.try_as('reowner', format('select public.revise_campaign_rest(%L, 1, true, 1, decode(%L, ''hex''), decode(%L, ''hex''))', v_rest, v_iv, v_sealed)), '40001 rest_changed');
  perform pg_temp.expect('a Long Rest instead of a Short one', pg_temp.try_as('redm', format('select public.revise_campaign_rest(%L, 2, true, 1, decode(%L, ''hex''), decode(%L, ''hex''))', v_rest, v_iv, v_sealed)), 'ok');
  perform pg_temp.expect('takes it back', (select string_agg(state, ' ' order by state) from public.campaign_rest_characters where rest_id = v_rest), 'added waiting');
  perform pg_temp.expect('an answer to the former one is refused', pg_temp.try_as('replayer', format(v_place, v_char, 'ready', 1)), '40001 rest_changed');

  perform pg_temp.expect('nothing to take over yet', pg_temp.try_as('replayer', format('select public.take_campaign_rests(%L, array[%L]::uuid[])', v_char, v_rest)), 'ok');
  perform pg_temp.expect('as nobody rested', (select count(taken_at)::text from public.campaign_rest_characters where rest_id = v_rest), '0');
  perform pg_temp.expect('no player starts it', pg_temp.try_as('replayer', format('select public.start_campaign_rest(%L, 3)', v_rest)), '42501');
  perform pg_temp.expect('a DM starts it', pg_temp.try_as('redm', format('select public.start_campaign_rest(%L, 3)', v_rest)), 'ok');
  perform pg_temp.expect('once', pg_temp.try_as('redm', format('select public.start_campaign_rest(%L, 3)', v_rest)), '40001 rest_changed');
  perform pg_temp.expect('it is not called off any more', pg_temp.try_as('redm', format('select public.cancel_campaign_rest(%L)', v_rest)), '40001 rest_changed');
  perform pg_temp.expect('nobody joins later', pg_temp.try_as('replayer', format(v_place, v_char, 'waiting', 2)), '40001 rest_changed');
  perform pg_temp.expect('nobody takes it over for another', pg_temp.try_as('reother', format('select public.take_campaign_rests(%L, array[%L]::uuid[])', v_char, v_rest)), '42501');
  perform pg_temp.expect('the owner does', pg_temp.try_as('replayer', format('select public.take_campaign_rests(%L, array[%L]::uuid[])', v_char, v_rest)), 'ok');
  perform pg_temp.expect('for their character alone', (select count(taken_at)::text from public.campaign_rest_characters where rest_id = v_rest), '1');

  update public.campaign_rests set started_at = started_at - interval '1 hour' where id = v_rest;
  perform private.purge_campaign_rests();
  perform pg_temp.expect('it waits for the other', (select count(*)::text from public.campaign_rests where id = v_rest), '1');
  update public.characters set kind = 'npc' where id = v_other;
  perform private.purge_campaign_rests();
  perform pg_temp.expect('then it goes', (select count(*)::text from public.campaign_rests where id = v_rest), '0');

  perform pg_temp.expect('the next one opens', pg_temp.try_as('reowner', format(v_open, v_second)), 'ok');
  perform pg_temp.expect('and is called off', pg_temp.try_as('redm', format('select public.cancel_campaign_rest(%L)', v_second)), 'ok');
  perform pg_temp.expect('without a trace', (select count(*)::text from public.campaign_rests where campaign_id = v_camp), '0');

  -- The hourly job keeps what is not yet 30 days old at its next run
  insert into public.campaign_rests (id, campaign_id, status, key_version, iv, ciphertext, started_at)
  values (v_second, v_camp, 'started', 1, decode(v_iv, 'hex'), decode(v_sealed, 'hex'), now() - interval '30 days' + interval '61 minutes');
  insert into public.campaign_rest_characters (rest_id, character_id, campaign_id, state) values (v_second, v_char, v_camp, 'ready');
  perform private.purge_campaign_rests();
  perform pg_temp.expect('one nobody took over waits', (select count(*)::text from public.campaign_rests where id = v_second), '1');
  update public.campaign_rests set started_at = started_at - interval '2 minutes' where id = v_second;
  perform private.purge_campaign_rests();
  perform pg_temp.expect('at most 30 days', (select count(*)::text from public.campaign_rests where id = v_second), '0');
  perform pg_temp.expect('and taking it over late changes nothing', pg_temp.try_as('replayer', format('select public.take_campaign_rests(%L, array[%L]::uuid[])', v_char, v_second)), 'ok');
end;
$rests$;

-- A new address nobody confirmed goes within 48 hours, with its links (20261231080000); the account stays as it was.
-- The time runs from when the links were sent last
do $addresses$
declare
  v_old uuid;
  v_new uuid;
  v_before text;
  v_state text := 'select concat_ws('' '', nullif(u.email_change, ''''), nullif(u.email_change_token_new, ''''), nullif(u.email_change_token_current, ''''), nullif(u.email_change_confirm_status, 0), u.email_change_sent_at) from auth.users u where u.id = %L';
  v_text text;
begin
  insert into t_users (name) values ('adold'), ('adnew');
  v_old := pg_temp.uid('adold');
  v_new := pg_temp.uid('adnew');
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at,
    email_change, email_change_token_new, email_change_token_current, email_change_confirm_status, email_change_sent_at)
  select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-' || name || '@example.test', 'hash', now() - interval '99 days',
         jsonb_build_object('username', 'rolestest' || name), now() - interval '100 days', 'roles-other-' || name || '@example.test', 'new-' || id, 'current-' || id, 1,
         now() - case name when 'adold' then interval '47 hours 1 minute' else interval '46 hours 59 minutes' end
  from t_users where name in ('adold', 'adnew');
  insert into auth.one_time_tokens (id, user_id, token_type, token_hash, relates_to)
  select gen_random_uuid(), u.id, t.kind::auth.one_time_token_type, t.kind || u.id, u.email_change
  from auth.users u, unnest(array['email_change_token_new', 'email_change_token_current', 'recovery_token']) t (kind) where u.id in (v_old, v_new);
  select concat_ws(' ', u.email, u.encrypted_password, u.email_confirmed_at) into v_before from auth.users u where u.id = v_old;

  perform private.purge_unconfirmed_addresses();
  execute format(v_state, v_old) into v_text;
  perform pg_temp.expect('nothing is left of the address', v_text, '');
  perform pg_temp.expect('nor of its links, others count on', (select string_agg(token_type::text, ' ') from auth.one_time_tokens where user_id = v_old), 'recovery_token');
  perform pg_temp.expect('the account stays', (select concat_ws(' ', u.email, u.encrypted_password, u.email_confirmed_at) from auth.users u where u.id = v_old), v_before);
  perform pg_temp.expect('a younger one waits', (select email_change_token_new from auth.users where id = v_new), 'new-' || v_new);
  perform pg_temp.expect('with its links', (select count(*)::text from auth.one_time_tokens where user_id = v_new), '3');

  -- Without a time nobody can tell how old it is
  update auth.users set email_change_sent_at = null where id = v_new;
  perform private.purge_unconfirmed_addresses();
  execute format(v_state, v_new) into v_text;
  perform pg_temp.expect('one without a time goes', v_text, '');
end;
$addresses$;

-- Ties of organizations, persons and characters: what DM roles keep to themselves leaves no trace for others (src/lib/world/ties.ts)
do $ties$
declare
  v_camp uuid;
  v_party uuid := gen_random_uuid();
  v_gm uuid := gen_random_uuid();
  v_name text;
  v_before text;
begin
  -- One key copy, for the campaign or for its DM roles
  create function pg_temp.save_ties(p_camp uuid, p_id uuid, p_kind text, p_visibility text, p_revision integer) returns text language sql as $f$
    select format('select public.save_campaign_content(%L, %L, %L, %L, 1, %s, decode(repeat(''00'', 12), ''hex''), decode(repeat(''00'', 1024), ''hex''), decode(repeat(''00'', 3500), ''hex''), %L)',
      p_camp, p_id, p_kind, p_visibility, p_revision,
      jsonb_build_array(jsonb_build_object('recipientKind', case p_visibility when 'party' then 'campaign' else 'campaign_gm' end, 'recipientId', p_camp, 'campaignKeyVersion', 1, 'wrappedKey', 'AAAA')))
  $f$;
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
  select pg_temp.uid('dm'), 'Ties test', 1, c.campaign_key_check, 1, c.dm_key_check, c.dm_public_key_x25519, c.dm_public_key_mlkem
    from public.campaigns c where c.campaign_key_version > 0 and c.owner_id in (select id from t_users) limit 1
  returning id into strict v_camp;
  insert into public.campaign_members (campaign_id, user_id, role) values
    (v_camp, pg_temp.uid('dm'), 'dm'), (v_camp, pg_temp.uid('player'), 'player'), (v_camp, pg_temp.uid('guest'), 'guest')
    on conflict do nothing;

  perform pg_temp.expect('for selected members', left(pg_temp.try_as('dm', pg_temp.save_ties(v_camp, v_party, 'world_ties', 'selected', 1)), 5), '23514');
  perform pg_temp.expect('a DM stores a row for all', pg_temp.try_as('dm', pg_temp.save_ties(v_camp, v_party, 'world_ties', 'party', 1)), 'ok');
  select string_agg(l.event, ',' order by l.id) into v_before from public.campaign_logs l where l.campaign_id = v_camp;
  perform pg_temp.expect('and one for DM roles', pg_temp.try_as('dm', pg_temp.save_ties(v_camp, v_gm, 'world_ties', 'gm', 1)), 'ok');
  perform pg_temp.expect('the log says nothing of it', (select string_agg(l.event, ',' order by l.id) from public.campaign_logs l where l.campaign_id = v_camp), v_before);
  foreach v_name in array array['player', 'guest'] loop
    perform pg_temp.expect(v_name || ' reads the row for all', pg_temp.try_as(v_name, format('select 1 from public.campaign_content where id = %L', v_party)), 'ok');
    perform pg_temp.expect(v_name || ' reads the other', pg_temp.try_as(v_name, format('select 1 from public.campaign_content where id = %L', v_gm)), 'nothing');
    perform pg_temp.expect(v_name || ' reads its versions', pg_temp.try_as(v_name, format('select 1 from public.campaign_content_revisions where content_id = %L', v_gm)), 'nothing');
    perform pg_temp.expect(v_name || ' reads its keys', pg_temp.try_as(v_name, format('select 1 from public.campaign_content_key_grants where content_id = %L', v_gm)), 'nothing');
    perform pg_temp.expect(v_name || ' reads how much is stored', pg_temp.try_as(v_name, format('select 1 from public.storage_usage where subject_id = %L', v_camp)), 'nothing');
    -- The answer is the same whether there is such a row or not
    perform pg_temp.expect(v_name || ' takes its id', pg_temp.try_as(v_name, pg_temp.save_ties(v_camp, v_gm, 'world_ties', 'party', 1)), pg_temp.try_as(v_name, pg_temp.save_ties(v_camp, gen_random_uuid(), 'world_ties', 'party', 1)));
    perform pg_temp.expect(v_name || ' writes the row for all', pg_temp.try_as(v_name, pg_temp.save_ties(v_camp, v_party, 'world_ties', 'party', 2)), '42501');
    perform pg_temp.expect(v_name || ' deletes it', pg_temp.try_as(v_name, format('delete from public.campaign_content where id = %L', v_party)), 'nothing');
  end loop;
  delete from public.campaigns where id = v_camp;
end;
$ties$;

-- Feedback goes with the account that sent it; anonymous feedback stays (20270101130000)
do $feedback$
declare
  v_leaves uuid := gen_random_uuid();
  v_stays uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at)
  select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-feedback-' || u.name || '@example.test',
         jsonb_build_object('username', 'rolesfeedback' || u.name), now()
    from (values (v_leaves, 'leaves'), (v_stays, 'stays')) u (id, name);
  insert into public.feedback_reports (kind, message, contact, user_id) values
    ('idea', 'roles-feedback with contact', 'a word', v_leaves),
    ('idea', 'roles-feedback without contact', null, v_leaves),
    ('idea', 'roles-feedback anonymous', null, null),
    ('idea', 'roles-feedback of another', 'a word', v_stays);

  perform pg_temp.close_account(v_leaves);
  perform pg_temp.expect('its feedback too, the rest stays',
    (select string_agg(message, ', ' order by message) from public.feedback_reports where message like 'roles-feedback %'),
    'roles-feedback anonymous, roles-feedback of another');
end;
$feedback$;

-- An account that goes leaves the campaigns of others in order (20270101130100, 20270105120000)
do $goes$
declare
  v_goes uuid := gen_random_uuid();
  v_host uuid := gen_random_uuid();
  v_camp uuid;
  v_own uuid;
  v_npc uuid;
  v_played uuid;
  v_given uuid;
  v_taken uuid;
  v_entry uuid;
  v_quest uuid := gen_random_uuid();
  v_ours uuid := gen_random_uuid();
  v_party uuid := gen_random_uuid();
  v_asked uuid := gen_random_uuid();
  v_joint uuid := gen_random_uuid();
  v_left uuid := gen_random_uuid();
  v_wiki uuid := gen_random_uuid();
  v_chest uuid;
  v_before text;
  v_text text;
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at)
  select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-' || u.name || '@example.test',
         jsonb_build_object('username', 'roles' || u.name), now()
    from (values (v_goes, 'goes'), (v_host, 'goeshost')) u (id, name);
  insert into t_users (name, id) values ('goeshost', v_host);
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
  select v_host, 'Goes test', 1, c.campaign_key_check, 1, c.dm_key_check, c.dm_public_key_x25519, c.dm_public_key_mlkem
    from public.campaigns c where c.campaign_key_version > 0 and c.owner_id in (select id from t_users) limit 1
  returning id into strict v_camp;
  insert into public.campaign_members (campaign_id, user_id, role) values (v_camp, v_goes, 'dm');

  insert into public.characters (owner_id, campaign_id) values (v_goes, v_camp) returning id into v_own;
  insert into public.characters (owner_id, campaign_id, kind) values (v_goes, v_camp, 'npc') returning id into v_npc;
  insert into public.characters (owner_id, campaign_id, kind) values (v_host, v_camp, 'npc') returning id into v_played;
  insert into public.campaign_npcs (character_id, campaign_id, controller_id, controller_can_play) values
    (v_npc, v_camp, null, false), (v_played, v_camp, v_goes, true);
  insert into public.character_sections (character_id, owner_id, section, key_version, revision, iv, ciphertext, owner_signature, signed_by)
  select c.id, c.owner_id, 'card', c.key_version, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), decode(repeat('00', 3500), 'hex'), v_goes
    from public.characters c where c.id in (v_own, v_npc, v_played);
  insert into public.character_key_grants (character_id, owner_id, section, key_version, recipient_kind, recipient_id, campaign_key_version, wrapped_key)
  select c.id, c.owner_id, 'card', c.key_version, 'campaign_gm', v_camp, 1, decode(repeat('00', 1181), 'hex') from public.characters c where c.id = v_npc;
  -- The picture of an NPC is a file of the campaign
  insert into public.media_objects (bucket_id, object_path, subject_type, subject_id, byte_size, uploaded_by) values ('character-avatars', v_npc || '/goes.webp', 'campaign', v_camp, 1000, v_goes);
  -- Handovers under way, to them and from them
  insert into public.characters (owner_id, campaign_id, handover_from, rekey_required) values (v_goes, v_camp, v_host, true) returning id into v_taken;
  insert into public.characters (owner_id, campaign_id, handover_from, rekey_required) values (v_host, v_camp, v_goes, true) returning id into v_given;
  -- An entry they decided and checked
  perform set_config('app.inventory_check', 'on', true);
  insert into public.campaign_inventory_entries (campaign_id, author_id, author_role, status, dm_key_version, dm_wrapped_key, iv, ciphertext, signature, decided_by, decided_at, check_state, checked_by, checked_at)
  values (v_camp, v_host, 'owner', 'applied', 1, decode(repeat('00', 1181), 'hex'), decode(repeat('00', 12), 'hex'), decode(repeat('00', 256), 'hex'), decode(repeat('00', 3375), 'hex'), v_goes, now(), 'confirmed', v_goes, now())
  returning id into v_entry;
  -- What the NPC they play has is wrapped for them alone
  insert into public.campaign_inventory_parties (entry_id, campaign_id, character_id, recipient_id, wrapped_key) values (v_entry, v_camp, v_played, v_goes, decode(repeat('00', 1181), 'hex'));
  perform set_config('app.inventory_check', 'off', true);
  select string_agg(md5(s.ciphertext) || md5(s.owner_signature) || s.revision || s.updated_at, ' ' order by s.character_id),
         string_agg(md5(s.ciphertext) || s.revision || s.updated_at, ' ' order by s.character_id) into v_before, v_text
    from public.character_sections s where s.character_id in (v_npc, v_played);
  perform pg_temp.expect('nobody empties the signer by hand', (pg_temp.try_as('goeshost', format('update public.character_sections set signed_by = null where character_id = %L', v_played)) = 'ok')::text, 'false');

  -- Quests accepted alone and for a party, by the owner of the campaign
  insert into public.campaign_content (id, campaign_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
  select q.id, v_camp, v_host, q.kind, 'party', 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), decode('00', 'hex')
    from (values (v_quest, 'quest'), (v_ours, 'quest'), (v_asked, 'quest'), (v_joint, 'quest'), (v_party, 'party')) q (id, kind);
  insert into public.campaign_quest_acceptances (quest_id, campaign_id, character_id, party_id, accepted_by) values
    (v_quest, v_camp, v_own, null, v_host), (v_ours, v_camp, v_own, v_party, v_host),
    -- Accepted by them: for the character of somebody else, and for the party
    (v_asked, v_camp, v_given, null, v_goes), (v_joint, v_camp, v_own, v_party, v_goes);

  update public.campaign_inventory_entries set check_state = null, checked_by = null where id = v_entry;
  perform pg_temp.expect('a check stays while its account does', (select concat_ws(' ', e.check_state, e.checked_by) from public.campaign_inventory_entries e where e.id = v_entry), 'confirmed ' || v_goes);

  perform pg_temp.close_account(v_goes, interval '32 days');
  perform pg_temp.expect('with its own character', (select count(*)::text from public.characters where id = v_own), '0');
  perform pg_temp.expect('its NPC stays with the owner', (select string_agg(c.owner_id::text, ',') from public.characters c where c.id = v_npc), v_host::text);
  perform pg_temp.expect('with the key for DM roles', (select string_agg(g.recipient_kind, ',') from public.character_key_grants g where g.character_id = v_npc), 'campaign_gm');
  perform pg_temp.expect('and its picture', (select count(*)::text from public.media_objects m where m.object_path = v_npc || '/goes.webp' and m.uploaded_by is null), '1');
  perform pg_temp.expect('nobody controls the other', (select concat_ws(' ', coalesce(n.controller_id::text, 'nobody'), n.controller_can_play) from public.campaign_npcs n where n.character_id = v_played), 'nobody f');
  perform pg_temp.expect('their sections are as they were',
    (select string_agg(md5(s.ciphertext) || md5(s.owner_signature) || s.revision || s.updated_at, ' ' order by s.character_id) from public.character_sections s where s.character_id in (v_npc, v_played)), v_before);
  perform private.forget_account(v_goes);
  perform pg_temp.expect('the account is gone', (select count(*)::text from auth.users where id = v_goes), '0');
  perform pg_temp.expect('the NPC and its picture are still there', (select count(*)::text from public.characters c join public.media_objects m on m.object_path = c.id || '/goes.webp' where c.id = v_npc), '1');
  perform pg_temp.expect('sections keep their content, version and time',
    (select string_agg(md5(s.ciphertext) || s.revision || s.updated_at, ' ' order by s.character_id) from public.character_sections s where s.character_id in (v_npc, v_played)), v_text);
  perform pg_temp.expect('what their NPC has is for the owner, to be wrapped anew', (select concat_ws(' ', p.recipient_id, p.wrap_anew) from public.campaign_inventory_parties p where p.entry_id = v_entry), v_host || ' t');
  perform pg_temp.expect('their browser learns it', pg_temp.try_as('goeshost', format('select 1 from public.npc_inventory_to_take(%L) where entry_id = %L', v_camp, v_entry)), 'ok');
  update public.campaign_inventory_entries set dm_wrap_broken = true where id = v_entry;
  perform pg_temp.expect('nobody asks it to open them before', pg_temp.try_as('goeshost', format('select 1 from public.inventory_dm_stale(%L) where entry_id = %L', v_camp, v_entry)), 'nothing');
  perform pg_temp.expect('it wraps them', pg_temp.try_as('goeshost', format('select public.share_npc_inventory(%L, %L)', v_played, jsonb_build_array(jsonb_build_object('entryId', v_entry, 'wrappedKey', encode(decode(repeat('00', 1181), 'hex'), 'base64'))))), 'ok');
  perform pg_temp.expect('and then for the DM key', pg_temp.try_as('goeshost', format('select 1 from public.inventory_dm_stale(%L) where entry_id = %L', v_camp, v_entry)), 'ok');
  perform pg_temp.expect('and is done', pg_temp.try_as('goeshost', format('select 1 from public.npc_inventory_to_take(%L)', v_camp)), 'nothing');
  perform pg_temp.expect('without a signer', (select count(s.signed_by)::text from public.character_sections s where s.character_id in (v_npc, v_played)), '0');
  perform pg_temp.expect('the quest of the character is open again, the one of the party is not', (select string_agg(a.quest_id::text, ',') from public.campaign_quest_acceptances a where a.quest_id in (v_quest, v_ours)), v_ours::text);
  perform pg_temp.expect('what they accepted for others stays, by nobody', (select count(*) || ' ' || count(a.accepted_by) from public.campaign_quest_acceptances a where a.quest_id in (v_asked, v_joint)), '2 0');
  perform pg_temp.expect('a character just handed to them goes', (select count(*)::text from public.characters where id = v_taken), '0');
  perform pg_temp.expect('one they gave stays', (select concat_ws(' ', c.owner_id, coalesce(c.handover_from::text, 'nobody')) from public.characters c where c.id = v_given), v_host || ' nobody');
  perform pg_temp.expect('the entry stays confirmed, by nobody', (select concat_ws(' ', e.status, e.check_state, coalesce(e.checked_by, e.decided_by)::text) from public.campaign_inventory_entries e where e.id = v_entry), 'applied confirmed');
  -- A character is removed by its player, quest and all
  update public.characters set handover_from = null, rekey_required = false where id = v_given;
  insert into public.campaign_quest_acceptances (quest_id, campaign_id, character_id, accepted_by) values (v_quest, v_camp, v_given, v_host);
  perform pg_temp.expect('a player deletes a character with a quest', pg_temp.try_as('goeshost', format('delete from public.characters where id = %L', v_given)), 'ok');
  perform pg_temp.expect('which is open again', (select count(*)::text from public.campaign_quest_acceptances a where a.quest_id = v_quest), '0');
  -- The owner reads it and stores the next revision, signed by them
  set local session_replication_role = replica;
  update public.character_sections set updated_at = now() - interval '1 minute' where character_id = v_npc;
  set local session_replication_role = origin;
  perform pg_temp.expect('the owner reads it', pg_temp.try_as('goeshost', format('select 1 from public.character_sections where character_id = %L', v_npc)), 'ok');
  perform pg_temp.expect('and its key', pg_temp.try_as('goeshost', format('select 1 from public.character_key_grants where character_id = %L', v_npc)), 'ok');
  perform pg_temp.expect('and stores it anew', pg_temp.try_as('goeshost', format('update public.character_sections set revision = 2 where character_id = %L', v_npc)), 'ok');
  perform pg_temp.expect('as its signer', (select s.signed_by::text from public.character_sections s where s.character_id = v_npc), v_host::text);

  -- Somebody who left the campaign first and deletes the account later: what they wrote for the others stays, without a name
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at)
  values (v_left, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-goesleft@example.test', jsonb_build_object('username', 'rolesgoesleft'), now());
  insert into t_users (name, id) values ('goesleft', v_left);
  insert into public.campaign_members (campaign_id, user_id, role) values (v_camp, v_left, 'player');
  insert into public.campaign_content (id, campaign_id, author_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
  values (v_wiki, v_camp, v_left, 'wiki', 'party', 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), decode(repeat('00', 3374), 'hex'));
  insert into public.campaign_inventory_entries (campaign_id, author_id, author_role, party_id, status, dm_key_version, dm_wrapped_key, iv, ciphertext, signature)
  values (v_camp, v_left, 'leader', v_party, 'applied', 1, decode(repeat('00', 1181), 'hex'), decode(repeat('00', 12), 'hex'), decode(repeat('00', 256), 'hex'), decode(repeat('00', 3375), 'hex'))
  returning id into v_chest;
  perform pg_temp.expect('they leave', pg_temp.try_as('goesleft', format('select public.leave_campaign(%L)', v_camp)), 'ok');
  perform pg_temp.expect('and are no member any more', (select count(*)::text from public.campaign_members m where m.campaign_id = v_camp and m.user_id = v_left), '0');
  perform pg_temp.close_account(v_left, interval '32 days');
  perform pg_temp.expect('their signature waits for the check', (select string_agg(f.target, ' ' order by f.target) from public.former_rows_to_check(100) f where f.author_id = v_left), 'content entry');
  perform private.forget_account(v_left);
  perform pg_temp.expect('this account is gone too', (select count(*)::text from auth.users where id = v_left), '0');
  perform pg_temp.expect('their text stays, by nobody', (select concat_ws(' ', c.author_id is null, c.revision, octet_length(c.ciphertext), octet_length(c.signature)) from public.campaign_content c where c.id = v_wiki), 't 1 1024 0');
  perform pg_temp.expect('and what they put into the chest', (select concat_ws(' ', e.author_id is null, e.status, e.party_id = v_party) from public.campaign_inventory_entries e where e.id = v_chest), 't applied t');
  perform pg_temp.expect('the others read both', pg_temp.try_as('goeshost', format('select 1 from public.campaign_content c join public.campaign_inventory_entries e on e.id = %L where c.id = %L', v_chest, v_wiki)), 'ok');
  delete from t_users where name = 'goesleft';
  delete from public.campaigns where id = v_camp;
end;
$goes$;

-- Means of travel of a campaign: players learn nothing of one that is not for them, and one taken back is gone for them at once (src/lib/maps/travel/means.ts)
do $means$
declare
  v_camp uuid;
  v_shown uuid := gen_random_uuid();
  v_kept uuid := gen_random_uuid();
  v_name text;
  v_before text;
begin
  -- One key copy, for the campaign or for its DM roles
  create function pg_temp.save_means(p_camp uuid, p_id uuid, p_visibility text, p_key integer, p_revision integer) returns text language sql as $f$
    select format('select public.save_campaign_content(%L, %L, ''travel_means'', %L, %s, %s, decode(repeat(''00'', 12), ''hex''), decode(repeat(''00'', 1024), ''hex''), decode(repeat(''00'', 3500), ''hex''), %L)',
      p_camp, p_id, p_visibility, p_key, p_revision,
      jsonb_build_array(jsonb_build_object('recipientKind', case p_visibility when 'party' then 'campaign' else 'campaign_gm' end, 'recipientId', p_camp, 'campaignKeyVersion', 1, 'wrappedKey', 'AAAA')))
  $f$;
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
  select pg_temp.uid('dm'), 'Means test', 1, c.campaign_key_check, 1, c.dm_key_check, c.dm_public_key_x25519, c.dm_public_key_mlkem
    from public.campaigns c where c.campaign_key_version > 0 and c.owner_id in (select id from t_users) limit 1
  returning id into strict v_camp;
  insert into public.campaign_members (campaign_id, user_id, role) values
    (v_camp, pg_temp.uid('dm'), 'dm'), (v_camp, pg_temp.uid('player'), 'player'), (v_camp, pg_temp.uid('guest'), 'guest')
    on conflict do nothing;

  select string_agg(l.event, ',' order by l.id) into v_before from public.campaign_logs l where l.campaign_id = v_camp;
  perform pg_temp.expect('means for selected members', left(pg_temp.try_as('dm', pg_temp.save_means(v_camp, v_kept, 'selected', 1, 1)), 5), '23514');
  perform pg_temp.expect('a DM stores means for DM roles', pg_temp.try_as('dm', pg_temp.save_means(v_camp, v_kept, 'gm', 1, 1)), 'ok');
  perform pg_temp.expect('and others', pg_temp.try_as('dm', pg_temp.save_means(v_camp, v_shown, 'gm', 1, 1)), 'ok');
  foreach v_name in array array['player', 'guest'] loop
    perform pg_temp.expect(v_name || ' reads means before they are shared', pg_temp.try_as(v_name, format('select 1 from public.campaign_content where campaign_id = %L', v_camp)), 'nothing');
    perform pg_temp.expect(v_name || ' makes up means', pg_temp.try_as(v_name, pg_temp.save_means(v_camp, gen_random_uuid(), 'party', 1, 1)), '42501');
  end loop;

  -- A row is stored at most once a second
  update public.campaign_content set updated_at = now() - interval '1 minute' where id = v_shown;
  perform pg_temp.expect('a DM shares them', pg_temp.try_as('dm', pg_temp.save_means(v_camp, v_shown, 'party', 2, 2)), 'ok');
  foreach v_name in array array['player', 'guest'] loop
    perform pg_temp.expect(v_name || ' reads shared means', pg_temp.try_as(v_name, format('select 1 from public.campaign_content where id = %L', v_shown)), 'ok');
    perform pg_temp.expect(v_name || ' reads their key', pg_temp.try_as(v_name, format('select 1 from public.campaign_content_key_grants where content_id = %L', v_shown)), 'ok');
    perform pg_temp.expect(v_name || ' reads older versions', pg_temp.try_as(v_name, format('select 1 from public.campaign_content_revisions where campaign_id = %L', v_camp)), 'nothing');
    perform pg_temp.expect(v_name || ' reads the others', pg_temp.try_as(v_name, format('select 1 from public.campaign_content where id = %L', v_kept)), 'nothing');
    perform pg_temp.expect(v_name || ' reads the key of the others', pg_temp.try_as(v_name, format('select 1 from public.campaign_content_key_grants where content_id = %L', v_kept)), 'nothing');
    -- The answer is the same whether there is such a row or not
    perform pg_temp.expect(v_name || ' takes the id of the others', pg_temp.try_as(v_name, pg_temp.save_means(v_camp, v_kept, 'party', 1, 1)), pg_temp.try_as(v_name, pg_temp.save_means(v_camp, gen_random_uuid(), 'party', 1, 1)));
    perform pg_temp.expect(v_name || ' changes shared means', pg_temp.try_as(v_name, pg_temp.save_means(v_camp, v_shown, 'party', 3, 3)), '42501');
    perform pg_temp.expect(v_name || ' deletes them', pg_temp.try_as(v_name, format('delete from public.campaign_content where id = %L', v_shown)), 'nothing');
  end loop;

  -- A row is stored at most once a second
  update public.campaign_content set updated_at = now() - interval '1 minute' where id = v_shown;
  perform pg_temp.expect('a DM takes them back', pg_temp.try_as('dm', pg_temp.save_means(v_camp, v_shown, 'gm', 3, 3)), 'ok');
  foreach v_name in array array['player', 'guest'] loop
    perform pg_temp.expect(v_name || ' reads means taken back', pg_temp.try_as(v_name, format('select 1 from public.campaign_content where campaign_id = %L', v_camp)), 'nothing');
    perform pg_temp.expect(v_name || ' reads a key of them', pg_temp.try_as(v_name, format('select 1 from public.campaign_content_key_grants where campaign_id = %L', v_camp)), 'nothing');
    perform pg_temp.expect(v_name || ' reads a version of them', pg_temp.try_as(v_name, format('select 1 from public.campaign_content_revisions where campaign_id = %L', v_camp)), 'nothing');
  end loop;
  perform pg_temp.expect('the key of the campaign is gone', (select count(*)::text from public.campaign_content_key_grants g where g.content_id = v_shown and g.recipient_kind = 'campaign'), '0');
  perform pg_temp.expect('the log says nothing of means', (select string_agg(l.event, ',' order by l.id) from public.campaign_logs l where l.campaign_id = v_camp), v_before);
  delete from public.campaigns where id = v_camp;
end;
$means$;

-- Deleting an account (20270105120000, plan 20261225_plan_account_deletion.md)
insert into t_users (name) values ('lea'), ('max'), ('pia'), ('ben'), ('gus'), ('ada');
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, last_sign_in_at)
select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-' || name || '@example.test',
       jsonb_build_object('username', 'rolestest' || name), now() - interval '100 days', now()
from t_users where name in ('lea', 'max', 'pia', 'ben', 'gus', 'ada');

create function pg_temp.fails(p_sql text) returns text language plpgsql as $$
declare v_detail text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail;
  return sqlstate || coalesce(' ' || nullif(v_detail, ''), '');
end;
$$;
create function pg_temp.closing_zeros(p_bytes integer) returns bytea language sql as $$ select decode(repeat('00', p_bytes), 'hex') $$;
-- A campaign with its keys: lea owns it, max is DM, pia and ben play, gus is a guest
create function pg_temp.table_of(p_owner text, p_dm text) returns uuid language plpgsql as $$
declare v_camp uuid;
begin
  insert into public.campaigns (owner_id, title, campaign_key_version, dm_key_version, campaign_key_check, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
  values (pg_temp.uid(p_owner), 'Closing', 1, 1, pg_temp.closing_zeros(32), pg_temp.closing_zeros(32), rpad('x', 43, 'x') || '=', rpad('y', 1579, 'y') || '=') returning id into v_camp;
  insert into public.campaign_members (campaign_id, user_id, role, joined_at)
  select distinct on (m.name) v_camp, pg_temp.uid(m.name), m.role, now() - interval '90 days'
    from (values (1, p_owner, 'dm'), (2, p_dm, 'dm'), (3, 'pia', 'player'), (4, 'ben', 'player'), (5, 'gus', 'guest')) as m (place, name, role) where pg_temp.uid(m.name) is not null
   order by m.name, m.place
  on conflict (campaign_id, user_id) do update set joined_at = excluded.joined_at, role = excluded.role;
  insert into public.campaign_keys (campaign_id, user_id, key_kind, key_version, wrapped_key) values (v_camp, pg_temp.uid('pia'), 'campaign', 1, pg_temp.closing_zeros(1181));
  return v_camp;
end;
$$;
create function pg_temp.closing_content(p_camp uuid, p_author text, p_kind text, p_visibility text) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into public.campaign_content (campaign_id, author_id, creator_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
  values (p_camp, pg_temp.uid(p_author), pg_temp.uid(p_author), p_kind, p_visibility, 1, 1, pg_temp.closing_zeros(12), pg_temp.closing_zeros(1024), pg_temp.closing_zeros(3374)) returning id into v_id;
  insert into public.campaign_content_key_grants (content_id, campaign_id, key_version, recipient_kind, recipient_id, campaign_key_version, wrapped_key)
  values (v_id, p_camp, 1, case p_visibility when 'gm' then 'campaign_gm' else 'campaign' end, p_camp, 1, pg_temp.closing_zeros(case p_visibility when 'gm' then 1181 else 61 end));
  return v_id;
end;
$$;
create function pg_temp.entry(p_camp uuid, p_dist uuid, p_status text, p_check text, p_author text, p_char uuid, p_party uuid, p_reader text) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  perform set_config('app.inventory_check', 'on', true);
  insert into public.campaign_inventory_entries (campaign_id, distribution_id, author_id, author_role, status, check_state, checked_by, decided_by, party_id, dm_key_version, reader_key_version, dm_wrapped_key, iv, ciphertext, signature)
  values (p_camp, p_dist, pg_temp.uid(p_author), 'dm', p_status, p_check, case when p_check = 'confirmed' then pg_temp.uid(p_author) end, case when p_status = 'applied' then pg_temp.uid(p_author) end,
          p_party, 1, 1, pg_temp.closing_zeros(40), pg_temp.closing_zeros(12), pg_temp.closing_zeros(1024), pg_temp.closing_zeros(3374)) returning id into v_id;
  perform set_config('app.inventory_check', 'off', true);
  insert into public.campaign_inventory_parties (entry_id, campaign_id, character_id, party_id, recipient_id, wrapped_key)
  values (v_id, p_camp, p_char, p_party, pg_temp.uid(p_reader), pg_temp.closing_zeros(40));
  return v_id;
end;
$$;
create function pg_temp.state_of(p_entry uuid) returns text language sql as $$
  select coalesce((select status || coalesce('/' || check_state, '') from public.campaign_inventory_entries where id = p_entry), 'gone')
$$;
-- Everything the last step may touch, without the columns it may empty
create function pg_temp.kept(p_camp uuid) returns table (place text, content jsonb) language sql as $$
  select 'content ' || c.id, to_jsonb(c) - array['author_id', 'creator_id', 'signature'] from public.campaign_content c where c.campaign_id = p_camp
  union all select 'revision ' || r.content_id || r.revision, to_jsonb(r) - array['author_id', 'signature'] from public.campaign_content_revisions r where r.campaign_id = p_camp
  union all select 'entry ' || e.id, to_jsonb(e) - array['author_id', 'signature', 'former_author', 'decided_by', 'former_decider', 'checked_by'] from public.campaign_inventory_entries e where e.campaign_id = p_camp
  union all select 'goods ' || p.id, to_jsonb(p) - array['recipient_id', 'wrap_anew'] from public.campaign_inventory_parties p where p.campaign_id = p_camp and p.character_id is not null
  union all select 'approval ' || a.id, to_jsonb(a) - array['approver_id', 'signature'] from public.character_approvals a where a.campaign_id = p_camp
  union all select 'section ' || s.character_id || s.section, to_jsonb(s) - array['signed_by', 'owner_signature'] from public.character_sections s join public.characters c on c.id = s.character_id where c.campaign_id = p_camp
  union all select 'character ' || c.id, to_jsonb(c) - array['handover_from'] from public.characters c where c.campaign_id = p_camp
  union all select 'event ' || v.id, to_jsonb(v) - array['author_id', 'former_author'] from public.campaign_encounter_events v join public.campaign_encounters e on e.id = v.encounter_id where e.campaign_id = p_camp
  union all select 'log ' || l.id, to_jsonb(l) from public.campaign_logs l where l.campaign_id = p_camp
$$;
create function pg_temp.stored_bytes(p_camp uuid) returns bigint language sql as $$
  select coalesce((select sum(octet_length(c.signature)) from public.campaign_content c where c.campaign_id = p_camp), 0)
       + coalesce((select sum(octet_length(r.signature)) from public.campaign_content_revisions r where r.campaign_id = p_camp), 0)
       + coalesce((select sum(octet_length(e.signature)) from public.campaign_inventory_entries e where e.campaign_id = p_camp), 0)
       + coalesce((select sum(octet_length(p.wrapped_key) + private.row_overhead_bytes()) from public.campaign_inventory_parties p where p.campaign_id = p_camp), 0)
       + coalesce((select sum(octet_length(a.signature)) from public.character_approvals a where a.campaign_id = p_camp), 0)
$$;
create function pg_temp.used_bytes(p_camp uuid) returns bigint language sql as $$
  select u.text_bytes from public.storage_usage u where u.subject_type = 'campaign' and u.subject_id = p_camp
$$;
create function pg_temp.origin(p_target text, p_id uuid, p_state text, p_revision integer default null, p_section text default null, p_bytes integer default 1024) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('target', p_target, 'id', p_id, 'section', p_section, 'revision', p_revision, 'state', p_state,
    'contentHash', encode(case when p_target = 'approval' then pg_temp.closing_zeros(p_bytes) else sha256(pg_temp.closing_zeros(p_bytes)) end, 'base64'), 'messageHash', encode(pg_temp.closing_zeros(32), 'base64'),
    'signature', case when p_state in ('confirmed', 'vouched') then encode(pg_temp.closing_zeros(3374), 'base64') end)))
$$;

-- Role of a member and how many copies of the DM key they have
create function pg_temp.closing_heir(p_camp uuid, p_name text) returns text language sql as $$
  select coalesce((select m.role from public.campaign_members m where m.campaign_id = p_camp and m.user_id = pg_temp.uid(p_name)), 'none') || ' '
    || (select count(*) from public.campaign_keys k where k.campaign_id = p_camp and k.user_id = pg_temp.uid(p_name) and k.key_kind = 'dm')
$$;
do $closing$
declare
  v_sql text;
  v_camp uuid := pg_temp.table_of('lea', 'max');
  v_lea uuid := pg_temp.uid('lea');
  v_wiki uuid; v_secret uuid; v_party uuid; v_quest uuid; v_own uuid;
  v_npc uuid; v_given uuid; v_pia uuid; v_hero uuid; v_fight uuid; v_old uuid;
  d1 uuid := gen_random_uuid(); d2 uuid := gen_random_uuid(); d3 uuid := gen_random_uuid();
  a1 uuid; b1 uuid; a2 uuid; b2 uuid; a3 uuid; b3 uuid; v_goods uuid; v_chest uuid;
  v_approval uuid; v_used bigint; v_stored bigint; v_bad text; v_n bigint; v_ids uuid[]; v_shown jsonb; v_heir jsonb; v_before jsonb; v_session uuid; v_kept timestamptz;
  r record;
begin
  alter table public.campaign_content disable trigger limit_campaign_content_inserts;
  -- max plays elsewhere too; this campaign is lea's, who is also DM in max's
  v_wiki := pg_temp.closing_content(v_camp, 'lea', 'wiki', 'party');
  v_quest := pg_temp.closing_content(v_camp, 'lea', 'wiki', 'party');
  v_secret := pg_temp.closing_content(v_camp, 'lea', 'plan_entry', 'gm');
  v_party := pg_temp.closing_content(v_camp, 'lea', 'party', 'party');
  v_own := pg_temp.closing_content(v_camp, 'max', 'wiki', 'party');
  -- An earlier version
  update public.campaign_content set revision = 2, author_id = v_lea where id = v_quest;
  insert into public.characters (owner_id, campaign_id) values (v_lea, v_camp) returning id into v_hero;
  insert into public.characters (owner_id, campaign_id, status) values (pg_temp.uid('pia'), v_camp, 'complete') returning id into v_pia;
  insert into public.characters (owner_id, campaign_id, kind, created_at) values (v_lea, v_camp, 'npc', now() - interval '40 days') returning id into v_npc;
  insert into public.campaign_npcs (character_id, campaign_id) values (v_npc, v_camp) on conflict do nothing;
  insert into public.character_sections (character_id, owner_id, section, key_version, revision, iv, ciphertext, owner_signature, signed_by)
  values (v_npc, v_lea, 'sheet', 1, 1, pg_temp.closing_zeros(12), pg_temp.closing_zeros(1024), pg_temp.closing_zeros(3374), v_lea),
         (v_hero, v_lea, 'sheet', 1, 1, pg_temp.closing_zeros(12), pg_temp.closing_zeros(1024), pg_temp.closing_zeros(3374), v_lea);
  insert into public.character_approvals (character_id, campaign_id, approver_id, revision, sheet_hash, signature, key_version, snapshot_iv, snapshot)
  values (v_pia, v_camp, v_lea, 1, pg_temp.closing_zeros(32), pg_temp.closing_zeros(3374), 1, pg_temp.closing_zeros(12), pg_temp.closing_zeros(1024)) returning id into v_approval;
  -- One of every kind, so that no rule of a kind stands in the way of forgetting; a sheet's allowance needs its character
  for r in select k[1] as kind from pg_constraint n, regexp_matches(pg_get_constraintdef(n.oid), '''([a-z_]+)''', 'g') k
            where n.conrelid = 'public.campaign_content'::regclass and n.conname = 'campaign_content_kind_check' and k[1] not in ('encounter_report', 'sheet_allowance') order by 1
  loop
    begin
      v_ids := v_ids || pg_temp.closing_content(v_camp, 'lea', r.kind, 'party');
    exception when check_violation then
      v_ids := v_ids || pg_temp.closing_content(v_camp, 'lea', r.kind, 'gm');
    end;
  end loop;
  if cardinality(v_ids) < 40 then raise exception 'only % kinds', cardinality(v_ids); end if;
  insert into public.character_edits (campaign_id, character_id, author_id, dm_key_version, dm_wrapped_key, owner_wrapped_key, iv, ciphertext, signature)
  values (v_camp, v_pia, v_lea, 1, pg_temp.closing_zeros(1181), pg_temp.closing_zeros(1181), pg_temp.closing_zeros(12), pg_temp.closing_zeros(1024), pg_temp.closing_zeros(3374));
  insert into public.campaign_rests (id, campaign_id, created_by, key_version, iv, ciphertext) values (gen_random_uuid(), v_camp, v_lea, 1, pg_temp.closing_zeros(12), pg_temp.closing_zeros(1024));
  insert into public.used_passwords (user_id, digest) values (v_lea, 'scrypt:17:' || repeat('A', 22) || '==:' || repeat('A', 43) || '=');
  insert into public.account_events (user_id, event) values (v_lea, 'appOn');
  insert into public.trusted_devices (user_id, kind, factor, secret_hash) values (v_lea, 'browser', 'mail', repeat('a', 64));
  insert into public.feedback_reports (kind, message, user_id) values ('idea', 'roles-closing', v_lea);
  -- Handed over and not taken over yet: every part is still signed by whoever gave it
  insert into public.characters (owner_id, campaign_id, handover_from, rekey_required) values (pg_temp.uid('pia'), v_camp, v_lea, true) returning id into v_given;
  insert into public.character_sections (character_id, owner_id, section, key_version, revision, iv, ciphertext, owner_signature, signed_by)
  values (v_given, pg_temp.uid('pia'), 'sheet', 1, 1, pg_temp.closing_zeros(12), pg_temp.closing_zeros(1024), pg_temp.closing_zeros(3374), v_lea);
  a1 := pg_temp.entry(v_camp, d1, 'pending', null, 'lea', v_hero, null, 'lea'); b1 := pg_temp.entry(v_camp, d1, 'pending', null, 'lea', null, v_party, 'pia');
  a2 := pg_temp.entry(v_camp, d2, 'applied', 'waiting', 'lea', v_hero, null, 'lea'); b2 := pg_temp.entry(v_camp, d2, 'applied', 'waiting', 'lea', v_pia, null, 'pia');
  a3 := pg_temp.entry(v_camp, d3, 'applied', 'confirmed', 'lea', v_npc, null, 'lea'); b3 := pg_temp.entry(v_camp, d3, 'applied', 'confirmed', 'lea', v_pia, null, 'pia');
  v_chest := pg_temp.entry(v_camp, null, 'applied', null, 'lea', null, v_party, 'lea');
  v_goods := pg_temp.entry(v_camp, null, 'applied', null, 'max', v_pia, null, 'pia');
  insert into public.campaign_encounters (campaign_id, status, last_seq, started_by, ended_at) values (v_camp, 'ended', 1, v_lea, now()) returning id into v_fight;
  insert into public.campaign_encounter_events (encounter_id, campaign_id, seq, author_id, scope, key_version, iv, ciphertext)
  select v_fight, v_camp, 1, v_lea, 'all', 1, pg_temp.closing_zeros(12), pg_temp.closing_zeros(256);
  insert into public.campaign_invites (campaign_id, created_by) values (v_camp, v_lea);

  -- Deleting the plain way is refused
  perform pg_temp.expect('a plain deletion', pg_temp.fails(format('delete from auth.users where id = %L', v_lea)), '55000 plain_deletion');
  perform pg_temp.expect('closing by the person', pg_temp.try_as('lea', format('select public.begin_closing_account(%L)', v_lea)), '42501');
  perform pg_temp.expect('not suspended', pg_temp.fails(format('select private.close_account(%L)', v_lea)), '55000 account_not_suspended');

  -- Step 1: only as the person was shown it
  insert into public.campaign_crown_requests (campaign_id, requester_id, kind, absent_days, asked_at, due_at, mailed_at)
  values (v_camp, pg_temp.uid('max'), 'dm', 30, now() - interval '8 days', now() + interval '1 day', now() - interval '7 days');
  update public.profiles set public_key_x25519 = rpad('b', 43, 'b') || '=' where id = pg_temp.uid('ben');
  v_heir := jsonb_build_object('id', pg_temp.uid('ben'), 'key', jsonb_build_object('version', 1, 'wrapped', encode(pg_temp.closing_zeros(1181), 'base64'), 'recipient', rpad('b', 43, 'b') || '='));
  select jsonb_object_agg(c.id, null) || jsonb_build_object(v_camp, v_heir) into v_shown from public.campaigns c where c.owner_id = v_lea;
  perform pg_temp.expect('asked by the person past the server', pg_temp.try_as('lea', format('select public.request_account_deletion(%L, %L)', v_lea, v_shown)), '42501');
  perform pg_temp.expect('kept by the person past the server', pg_temp.try_as('lea', format('select public.keep_account(%L)', v_lea)), '42501');
  for r in select * from (values
    ('a campaign that was not shown', v_shown - v_camp::text),
    ('one that is not theirs', v_shown || jsonb_build_object(gen_random_uuid(), null)),
    ('a guest', v_shown || jsonb_build_object(v_camp, jsonb_build_object('id', pg_temp.uid('gus'), 'key', null))),
    ('a stranger', v_shown || jsonb_build_object(v_camp, jsonb_build_object('id', pg_temp.uid('stranger'), 'key', null))),
    ('themselves', v_shown || jsonb_build_object(v_camp, jsonb_build_object('id', v_lea, 'key', null))),
    ('an old key', jsonb_set(v_shown, array[v_camp::text, 'key', 'version'], '2')),
    ('a key for another vault', jsonb_set(v_shown, array[v_camp::text, 'key', 'recipient'], '"other"')),
    ('nothing', null)) as c (what, heirs)
  loop
    perform pg_temp.expect(r.what, pg_temp.fails(format('select public.request_account_deletion(%L, %L)', v_lea, r.heirs)), '23514 heirs_changed');
  end loop;
  update public.profiles set is_banned = true where id = pg_temp.uid('ben');
  perform pg_temp.expect('a heir who is suspended', pg_temp.fails(format('select public.request_account_deletion(%L, %L)', v_lea, v_shown)), '23514 heirs_changed');
  update public.profiles set is_banned = false where id = pg_temp.uid('ben');
  perform pg_temp.expect('not asked for', pg_temp.fails(format('select public.begin_closing_account(%L)', v_lea)), '55000 not_due');
  perform pg_temp.expect('nothing happened', (select (closing_since is null)::text from public.profiles where id = v_lea), 'true');

  -- Asked for: signed out, and nothing else
  insert into auth.sessions (id, user_id, aal) values (gen_random_uuid(), v_lea, 'aal2');
  select to_jsonb(c) into v_before from public.campaigns c where c.id = v_camp;
  perform public.request_account_deletion(v_lea, v_shown);
  perform pg_temp.expect('signed out', (select count(*)::text from auth.sessions where user_id = v_lea), '0');
  perform pg_temp.expect('the campaign is as it was', (select (to_jsonb(c) = v_before)::text from public.campaigns c where c.id = v_camp), 'true');
  perform pg_temp.expect('the heir still plays and has no key', pg_temp.closing_heir(v_camp, 'ben'), 'player 0');
  perform pg_temp.expect('the invitation is open', (select count(*)::text from public.campaign_invites where campaign_id = v_camp and revoked_at is null), '1');
  perform pg_temp.expect('not suspended for it', (select is_banned::text from public.profiles where id = v_lea), 'false');
  perform private.close_due_accounts();
  perform pg_temp.expect('not before three days', (select (closing_since is not null and closing_begun_at is null)::text from public.profiles where id = v_lea), 'true');

  -- Kept: only by a whole sign-in
  v_session := gen_random_uuid();
  insert into auth.sessions (id, user_id, aal) values (v_session, v_lea, 'aal1');
  perform pg_temp.expect('a password alone', public.keep_account(v_lea)::text || private.keep_account(v_lea), 'falsefalse');
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at) values (gen_random_uuid(), v_lea, 'roles', 'totp', 'verified', now(), now());
  insert into public.confirmed_sessions (session_id, user_id, method) values (v_session, v_lea, 'mail');
  perform pg_temp.expect('a mailed code for an account with an app', public.keep_account(v_lea)::text, 'false');
  delete from auth.mfa_factors where user_id = v_lea;
  perform pg_temp.expect('with its code', public.keep_account(v_lea)::text, 'true');
  perform pg_temp.expect('told once', public.keep_account(v_lea)::text, 'false');
  perform pg_temp.expect('the wish is gone', (select (closing_since is null)::text from public.profiles where id = v_lea) || (select count(*) from private.closing_heirs), 'true0');
  perform pg_temp.expect('the campaign is still as it was', (select (to_jsonb(c) = v_before)::text from public.campaigns c where c.id = v_camp), 'true');
  select closing_kept_at into v_kept from public.profiles where id = v_lea;
  perform pg_temp.expect('a page from before', pg_temp.fails(format('select public.request_account_deletion(%L, %L)', v_lea, v_shown)), '23514 kept_meanwhile');
  perform pg_temp.expect('which signs nobody out', (select count(*)::text from auth.sessions where user_id = v_lea), '1');

  -- Asked for again. Signed in right before the end: the job keeps the account, and the deletion alone would not begin
  perform public.request_account_deletion(v_lea, v_shown, v_kept);
  perform pg_temp.expect('sent twice', (public.request_account_deletion(v_lea, '{}', null) = (select closing_since from public.profiles where id = v_lea))::text, 'true');
  update public.profiles set closing_since = now() - interval '73 hours' where id = v_lea;
  insert into auth.sessions (id, user_id, aal) values (gen_random_uuid(), v_lea, 'aal2');
  perform pg_temp.expect('no deletion against a sign-in', pg_temp.fails(format('select public.begin_closing_account(%L)', v_lea)), '55000 signed_in');
  perform pg_temp.expect('nor half of one', (select (closing_begun_at is null and not is_banned)::text from public.profiles where id = v_lea) || (select count(*) from auth.sessions where user_id = v_lea), 'true1');
  perform private.close_due_accounts();
  perform pg_temp.expect('kept by the job, and still to be told', (select concat_ws(' ', closing_since is null, closing_begun_at is null, closing_kept_told) from public.profiles where id = v_lea), 't t f');
  perform pg_temp.expect('told', public.keep_account(v_lea)::text, 'true');

  -- Nobody came back: the three days are over
  perform public.request_account_deletion(v_lea, v_shown, (select closing_kept_at from public.profiles where id = v_lea));
  update public.profiles set closing_since = now() - interval '73 hours' where id = v_lea;
  insert into auth.sessions (id, user_id, aal) values (gen_random_uuid(), v_lea, 'aal1');
  perform private.close_due_accounts();
  perform pg_temp.expect('begun', (select concat_ws(' ', p.is_banned, p.closing_begun_at is not null, p.deleted_at is null, u.banned_until > now() + interval '50 years') from public.profiles p join auth.users u on u.id = p.id where p.id = v_lea), 't t t t');
  perform pg_temp.expect('a password alone kept nothing', (select count(*)::text from auth.sessions where user_id = v_lea), '0');
  insert into auth.sessions (id, user_id, aal) values (gen_random_uuid(), v_lea, 'aal2');
  perform pg_temp.expect('too late', public.keep_account(v_lea)::text, 'false');
  update public.profiles set closing_begun_at = now() - interval '2 hours' where id = v_lea;
  perform private.close_due_accounts();
  perform pg_temp.expect('a session that slipped in ends, and its token runs out first', (select (deleted_at is null and closing_begun_at = now())::text from public.profiles where id = v_lea) || (select count(*) from auth.sessions where user_id = v_lea), 'true0');
  perform private.settle_crown_requests();
  perform pg_temp.expect('no crown by an earlier request', (select (owner_id = v_lea)::text from public.campaigns where id = v_camp), 'true');
  update auth.users set last_sign_in_at = now() - interval '60 days' where id = v_lea;
  perform pg_temp.expect('nor by a new one', pg_temp.try_as('max', format('select public.request_campaign_crown(%L)', v_camp)), '23514 not_absent');
  perform pg_temp.expect('the crown stays', pg_temp.try_as('lea', format('select public.set_campaign_deputy(%L, %L)', v_camp, pg_temp.uid('max'))), '42501 forbidden');
  perform pg_temp.expect('suspended just now', pg_temp.fails(format('select private.close_account(%L)', v_lea)), '55000 account_not_suspended');
  perform pg_temp.expect('invitations end', (select count(*)::text from public.campaign_invites where campaign_id = v_camp and revoked_at is null), '0');
  perform pg_temp.expect('no new invitation', pg_temp.try_as('max', format('insert into public.campaign_invites (campaign_id, created_by) values (%L, %L)', v_camp, pg_temp.uid('max'))), '23514 campaign_ownerless');
  perform pg_temp.expect('nobody is removed', pg_temp.try_as('max', format('delete from public.campaign_members where campaign_id = %L and user_id = %L', v_camp, pg_temp.uid('ben'))), '42501 members_protected');
  perform pg_temp.expect('no role is changed', pg_temp.try_as('max', format('update public.campaign_members set role = ''guest'' where campaign_id = %L and user_id = %L', v_camp, pg_temp.uid('ben'))), '42501 members_protected');
  perform pg_temp.expect('too early to take over', pg_temp.try_as('max', format('select public.take_over_campaign(%L)', v_camp)), '42501 forbidden');

  -- What becomes of the choice, each time undone again
  for r in select * from (values
    ('the heir', 'select 1', 'ben dm 1 true 0'),
    ('another DM key since then', format('update public.campaigns set dm_key_version = 2 where id = %L', v_camp), 'ben dm 0 true 0'),
    ('another vault', format('update public.profiles set public_key_x25519 = ''new'' where id = %L', pg_temp.uid('ben')), 'ben dm 0 true 0'),
    ('the heir left', format('delete from public.campaign_members where campaign_id = %L and user_id = %L', v_camp, pg_temp.uid('ben')), 'lea none 0 false 0'),
    ('the heir is a guest now', format('update public.campaign_members set role = ''guest'' where campaign_id = %L and user_id = %L', v_camp, pg_temp.uid('ben')), 'lea guest 0 false 0'),
    ('the heir is going too', format('update public.profiles set closing_since = now() where id = %L', pg_temp.uid('ben')), 'lea player 0 false 0'),
    ('nobody, although there is a Co-Owner', format('update private.closing_heirs set heir_id = null where campaign_id = %L; update public.campaigns set deputy_owner_id = %L where id = %L', v_camp, pg_temp.uid('max'), v_camp), 'lea player 0 false 0'),
    ('no choice, so the Co-Owner', format('delete from private.closing_heirs where campaign_id = %L; update public.campaigns set deputy_owner_id = %L where id = %L', v_camp, pg_temp.uid('max'), v_camp), 'max player 0 true 0')) as c (what, change, want)
  loop
    begin
      update public.profiles set closing_begun_at = now() - interval '2 hours' where id = v_lea;
      execute r.change;
      perform private.close_account(v_lea);
      perform pg_temp.expect(r.what, (select coalesce(u.name, 'lea') || ' ' || pg_temp.closing_heir(v_camp, 'ben') || ' ' || (c.ownerless_since is null) from public.campaigns c left join t_users u on u.id = c.owner_id where c.id = v_camp) || ' ' || (select count(*) from private.closing_heirs), r.want);
      raise exception 'undone' using errcode = 'P0U01';
    exception when sqlstate 'P0U01' then null;
    end;
  end loop;
  -- From here on without anybody
  delete from private.closing_heirs where user_id = v_lea;
  insert into storage.objects (bucket_id, name, owner, owner_id) values ('campaign-assets-secure', v_camp || '/kept.bin', v_lea, v_lea::text);

  -- Step 2
  perform pg_temp.close_account('lea', interval '32 days');
  perform pg_temp.expect('a name on the shell', pg_temp.fails(format('update public.profiles set display_name = ''Ada'' where id = %L', v_lea)), '42501 account_deleted');
  perform pg_temp.expect('a ban lifted from the shell', pg_temp.fails(format('update public.profiles set is_banned = false where id = %L', v_lea)), '42501 account_deleted');
  perform pg_temp.expect('something about all profiles', pg_temp.fails('update public.profiles set last_password_change = now()'), 'ok');
  perform pg_temp.expect('no address left', (select (email is null and encrypted_password is null)::text from auth.users where id = v_lea), 'true');
  perform pg_temp.expect('open request', pg_temp.state_of(a1) || ' ' || pg_temp.state_of(b1), 'gone withdrawn');
  perform pg_temp.expect('waiting transfer', pg_temp.state_of(a2) || ' ' || pg_temp.state_of(b2), 'gone declined/declined');
  perform pg_temp.expect('finished transfer', pg_temp.state_of(a3) || ' ' || pg_temp.state_of(b3), 'applied/confirmed applied/confirmed');
  perform pg_temp.expect('their character', (select count(*)::text from public.characters where id = v_hero), '0');
  perform pg_temp.expect('the NPC stays', (select count(*)::text from public.characters where id = v_npc), '1');
  perform pg_temp.expect('nothing of signing in, no feedback, no edit nobody took over', ((select count(*) from public.used_passwords where user_id = v_lea) + (select count(*) from public.account_events where user_id = v_lea)
    + (select count(*) from public.trusted_devices where user_id = v_lea) + (select count(*) from public.feedback_reports where message = 'roles-closing') + (select count(*) from public.character_edits where author_id = v_lea))::text, '0');
  perform pg_temp.expect('no name in the log', (select count(*)::text from public.campaign_logs where actor_id = v_lea or subject_user_id = v_lea), '0');
  perform pg_temp.expect('the roles of the fight', (select (v_lea = any (dm_ids))::text from public.campaign_encounter_pauses where encounter_id = v_fight and seq = 1), 'true');

  -- Taking over: guests and newcomers never, DMs first, one alone
  update public.campaigns set ownerless_since = now() - interval '3 days' where id = v_camp;
  insert into public.campaign_members (campaign_id, user_id, role) values (v_camp, pg_temp.uid('ada'), 'player');
  perform pg_temp.expect('a guest', pg_temp.try_as('gus', format('select public.take_over_campaign(%L)', v_camp)), '42501 forbidden');
  perform pg_temp.expect('who came afterwards', pg_temp.try_as('ada', format('select public.take_over_campaign(%L)', v_camp)), '42501 forbidden');
  perform pg_temp.expect('a player in the first week', pg_temp.try_as('pia', format('select public.take_over_campaign(%L)', v_camp)), '23514 takeover_later');
  perform pg_temp.expect('told from when on', pg_temp.try_as('pia', format('select 1 from public.campaign_takeover(%L) where may_from > now() and ends_at > may_from', v_camp)), 'ok');
  update public.profiles set is_banned = true where id = pg_temp.uid('max');
  perform pg_temp.expect('a suspended DM', pg_temp.try_as('max', format('select public.take_over_campaign(%L)', v_camp)), '42501 forbidden');
  -- A former member still has a copy: what it opens stays, and the take-over is undone again
  begin
    insert into public.campaign_keys (campaign_id, user_id, key_kind, key_version, wrapped_key, distributed_by) values (v_camp, pg_temp.uid('stranger'), 'dm', 1, decode(repeat('00', 1181), 'hex'), pg_temp.uid('stranger'));
    perform pg_temp.expect('with a copy outside', pg_temp.try_as('pia', format('select public.take_over_campaign(%L)', v_camp)), 'ok');
    perform pg_temp.expect('what a former member can open stays', (select count(*)::text from public.campaign_content where id = v_secret), '1');
    raise exception 'undone' using errcode = 'P0U01';
  exception when sqlstate 'P0U01' then null;
  end;
  perform pg_temp.expect('without another DM at once', pg_temp.try_as('pia', format('select public.take_over_campaign(%L)', v_camp)), 'ok');
  perform pg_temp.expect('the second one', pg_temp.try_as('ben', format('select public.take_over_campaign(%L)', v_camp)), '40001 campaign_owned');
  update public.profiles set is_banned = false where id = pg_temp.uid('max');
  perform pg_temp.expect('she owns it as DM', (select (c.owner_id = pg_temp.uid('pia'))::text || m.role from public.campaigns c join public.campaign_members m on m.campaign_id = c.id and m.user_id = pg_temp.uid('pia') where c.id = v_camp), 'truedm');
  -- A new DM key only while nobody has a copy of any version, and only by the owner
  update public.campaigns set dm_key_version = 2 where id = v_camp;
  insert into public.campaign_keys (campaign_id, user_id, key_kind, key_version, wrapped_key, distributed_by) values (v_camp, pg_temp.uid('ben'), 'dm', 1, decode(repeat('00', 1181), 'hex'), pg_temp.uid('ben'));
  v_sql := format('select public.replace_lost_dm_key(%L, 2, decode(repeat(''11'', 32), ''hex''), decode(repeat(''00'', 1181), ''hex''), rpad(''x'', 43, ''x'') || ''='', rpad(''z'', 1579, ''z'') || ''='')', v_camp);
  perform pg_temp.expect('a player with an old copy', pg_temp.try_as('pia', v_sql), '42501 key_held_by_others');
  perform pg_temp.expect('not gone while there is a copy', pg_temp.try_as('pia', format('do $q$ begin if public.campaign_dm_key_gone(%L) then raise exception ''gone''; end if; end $q$', v_camp)), 'nothing');
  update public.campaign_keys set user_id = pg_temp.uid('stranger') where campaign_id = v_camp and key_kind = 'dm';
  perform pg_temp.expect('a former member with an old copy', pg_temp.try_as('pia', v_sql), '42501 key_held_by_others');
  perform pg_temp.expect('nor gone then', pg_temp.try_as('pia', format('select 1 where public.campaign_dm_key_gone(%L)', v_camp)), 'nothing');
  delete from public.campaign_keys where campaign_id = v_camp and key_kind = 'dm';
  perform pg_temp.expect('gone without any', pg_temp.try_as('pia', format('select 1 where public.campaign_dm_key_gone(%L)', v_camp)), 'ok');
  perform pg_temp.expect('told to DMs only', pg_temp.try_as('ben', format('select 1 where public.campaign_dm_key_gone(%L)', v_camp)), 'nothing');
  perform pg_temp.expect('a new key by another DM', pg_temp.try_as('max', v_sql), '42501 forbidden');
  perform pg_temp.expect('a new key by the owner', pg_temp.try_as('pia', v_sql), 'ok');
  perform pg_temp.expect('only once', pg_temp.try_as('pia', v_sql), '42501 key_held_by_others');
  delete from public.campaign_keys where campaign_id = v_camp and key_kind = 'dm';
  update public.campaigns set dm_key_version = 1 where id = v_camp;
  perform pg_temp.expect('the NPC is hers', (select (owner_id = pg_temp.uid('pia'))::text from public.characters where id = v_npc), 'true');
  perform pg_temp.expect('what nobody can open goes', (select count(*)::text from public.campaign_content where id = v_secret), '0');

  -- Protection for 14 days
  perform pg_temp.expect('the key of a text', pg_temp.try_as('pia', format('delete from public.campaign_content_key_grants where content_id = %L', v_wiki)), '42501 campaign_protected');
  perform pg_temp.expect('also of an own one', pg_temp.try_as('max', format('delete from public.campaign_content_key_grants where content_id = %L', v_own)), '42501 campaign_protected');
  insert into public.campaign_content_key_grants (content_id, campaign_id, key_version, recipient_kind, recipient_id, campaign_key_version, wrapped_key)
  values (v_wiki, v_camp, 2, 'campaign', v_camp, 1, pg_temp.closing_zeros(61));
  perform pg_temp.expect('what a broken off change left behind', pg_temp.try_as('pia', format('delete from public.campaign_content_key_grants where content_id = %L and key_version = 2', v_wiki)), 'ok');
  v_old := pg_temp.closing_content(v_camp, 'max', 'wiki', 'party');
  update public.campaign_content set updated_at = now() - interval '1 minute' where id = v_old;
  perform pg_temp.expect('a real new key', pg_temp.try_as('pia', format('select public.save_campaign_content(%L, %L, ''wiki'', ''party'', 2, 2, pg_temp.closing_zeros(12), pg_temp.closing_zeros(1024), pg_temp.closing_zeros(3374), %L)', v_camp, v_old,
    jsonb_build_array(jsonb_build_object('recipientKind', 'campaign', 'recipientId', v_camp, 'campaignKeyVersion', 1, 'wrappedKey', encode(pg_temp.closing_zeros(61), 'base64'))))), 'ok');
  perform pg_temp.expect('the old one went with it', (select string_agg(key_version::text, ' ') from public.campaign_content_key_grants where content_id = v_old), '2');
  delete from public.campaign_content where id = v_old;
  insert into public.character_key_grants (character_id, owner_id, section, key_version, recipient_kind, recipient_id, campaign_key_version, wrapped_key)
  values (v_npc, pg_temp.uid('pia'), 'sheet', 1, 'campaign_gm', v_camp, 1, pg_temp.closing_zeros(1181));
  perform pg_temp.expect('the key of an NPC', pg_temp.try_as('pia', format('do $q$ begin delete from public.character_key_grants where character_id = %L; set constraints all immediate; end $q$', v_npc)), '42501 campaign_protected');
  perform pg_temp.expect('a new copy of it', pg_temp.try_as('pia', format('do $q$ begin perform public.replace_npc_grants(%L, %L); set constraints all immediate; end $q$', v_npc,
    jsonb_build_array(jsonb_build_object('section', 'sheet', 'recipientKind', 'campaign_gm', 'campaignKeyVersion', 1, 'wrappedKey', encode(pg_temp.closing_zeros(1181), 'base64'))))), 'nothing');
  set constraints all deferred;
  perform pg_temp.expect('delete the campaign', pg_temp.try_as('pia', format('delete from public.campaigns where id = %L', v_camp)), '42501 campaign_protected');
  perform pg_temp.expect('also by the server', pg_temp.fails(format('delete from public.campaigns where id = %L', v_camp)), '42501 campaign_protected');
  perform pg_temp.expect('remove somebody', pg_temp.try_as('pia', format('delete from public.campaign_members where campaign_id = %L and user_id = %L', v_camp, pg_temp.uid('ben'))), '42501 members_protected');
  perform pg_temp.expect('demote a DM', pg_temp.try_as('pia', format('update public.campaign_members set role = ''player'' where campaign_id = %L and user_id = %L', v_camp, pg_temp.uid('max'))), '42501 members_protected');
  perform pg_temp.expect('delete content of the former owner', pg_temp.try_as('pia', format('delete from public.campaign_content where id = %L', v_wiki)), '42501 campaign_protected');
  perform pg_temp.expect('delete content of another DM', pg_temp.try_as('pia', format('delete from public.campaign_content where id = %L', v_own)), '42501 campaign_protected');
  v_old := pg_temp.closing_content(v_camp, 'max', 'wiki_fragment', 'party');
  perform pg_temp.expect('a part a save drops', pg_temp.try_as('pia', format('delete from public.campaign_content where id = %L', v_old)), 'ok');
  -- DM notes beside a whole go only with it, and are asked for before anything goes
  v_old := pg_temp.closing_content(v_camp, 'max', 'quest_secret', 'gm');
  perform pg_temp.expect('the DM notes of another DM', pg_temp.try_as('pia', format('delete from public.campaign_content where id = %L', v_old)), '42501 campaign_protected');
  perform pg_temp.expect('asked before, as somebody else', pg_temp.try_as('pia', format('do $q$ begin if (select count(*) from public.protected_content(%L, array[%L, %L]::uuid[])) <> 2 then raise exception ''wrong count''; end if; end $q$', v_camp, v_own, v_old)), 'nothing');
  perform pg_temp.expect('asked before, as who wrote them', pg_temp.try_as('max', format('do $q$ begin if exists (select 1 from public.protected_content(%L, array[%L, %L]::uuid[])) then raise exception ''wrong count''; end if; end $q$', v_camp, v_own, v_old)), 'nothing');
  -- Pictures of others stay until the protection ends
  insert into public.media_objects (bucket_id, object_path, subject_type, subject_id, uploaded_by, byte_size, status) values
    ('campaign-assets-secure', 'former/' || v_camp || '.webp', 'campaign', v_camp, null, 10, 'stored'),
    ('campaign-assets-secure', 'pia/' || v_camp || '.webp', 'campaign', v_camp, pg_temp.uid('pia'), 10, 'stored');
  perform pg_temp.expect('delete a picture of the former owner', public.can_delete_media(pg_temp.uid('pia'), 'campaign-assets-secure', 'former/' || v_camp || '.webp')::text, 'false');
  perform pg_temp.expect('delete an own picture', public.can_delete_media(pg_temp.uid('pia'), 'campaign-assets-secure', 'pia/' || v_camp || '.webp')::text, 'true');
  perform pg_temp.expect('a player puts nothing aside', public.put_media_aside(pg_temp.uid('ada'), 'campaign-assets-secure', array['former/' || v_camp || '.webp'], true)::text, '0');
  perform pg_temp.expect('a DM puts it aside', public.put_media_aside(pg_temp.uid('pia'), 'campaign-assets-secure', array['former/' || v_camp || '.webp'], true)::text, '1');
  perform pg_temp.expect('put back in', public.put_media_aside(pg_temp.uid('max'), 'campaign-assets-secure', array['former/' || v_camp || '.webp'], false)::text, '1');
  perform pg_temp.expect('it stays for good', (select (unused_since is null)::text from public.media_objects where object_path = 'former/' || v_camp || '.webp'), 'true');
  perform public.put_media_aside(pg_temp.uid('pia'), 'campaign-assets-secure', array['former/' || v_camp || '.webp'], true);
  perform pg_temp.expect('it stays while protected', private.drop_unused_media()::text, '0');
  update public.campaigns set protected_until = now() - interval '1 second' where id = v_camp;
  perform pg_temp.expect('and goes afterwards', private.drop_unused_media()::text, '1');
  perform pg_temp.expect('on the list of files to delete', (select count(*)::text from public.media_removals where object_path = 'former/' || v_camp || '.webp'), '1');
  perform pg_temp.expect('then a DM may delete again', public.can_delete_media(pg_temp.uid('max'), 'campaign-assets-secure', 'pia/' || v_camp || '.webp')::text, 'true');
  update public.campaigns set protected_until = now() + interval '14 days' where id = v_camp;
  perform pg_temp.expect('delete own content', pg_temp.try_as('max', format('delete from public.campaign_content where id = %L', v_own)), 'ok');
  perform pg_temp.expect('delete an old NPC', pg_temp.try_as('pia', format('select public.delete_npc(%L)', v_npc)), '42501 campaign_protected');
  perform pg_temp.expect('delete a fight of the former owner', pg_temp.try_as('pia', format('select public.delete_encounter(%L, true)', v_fight)), '42501 campaign_protected');
  perform pg_temp.expect('take the character of somebody else out', pg_temp.try_as('max', format('select public.release_character(%L)', v_pia)), '42501 campaign_protected');
  perform pg_temp.expect('leave', pg_temp.try_as('ben', format('delete from public.campaign_members where campaign_id = %L and user_id = %L', v_camp, pg_temp.uid('ben'))), 'ok');

  -- What the server finds, and what a DM says
  perform pg_temp.expect('all wait for the check', (select string_agg(target || coalesce(revision::text, ''), ' ' order by target, revision, id = v_wiki) from public.former_rows_to_check(100) where author_id = v_lea and id <> v_party and id <> all (v_ids)),
    'approval1 content1 content1 content2 entry entry entry entry entry section1 section1');
  perform public.save_former_origins(pg_temp.origin('content', v_wiki, 'unconfirmed', 1));
  perform public.save_former_origins(pg_temp.origin('content', v_quest, 'damaged', 2));
  perform public.save_former_origins(pg_temp.origin('content', v_quest, 'unconfirmed', 1));
  perform public.save_former_origins(pg_temp.origin('entry', a3, 'unconfirmed'));
  perform pg_temp.expect('the other side is not checked yet', pg_temp.fails(format('select public.save_former_origins(%L, %L)', pg_temp.origin('entry', a3, 'confirmed'), pg_temp.uid('max'))), '23514 origin_pair');
  perform public.save_former_origins(pg_temp.origin('entry', b3, 'unconfirmed'));
  perform public.save_former_origins(pg_temp.origin('approval', v_approval, 'unconfirmed', null, null, 32));
  perform public.save_former_origins(pg_temp.origin('section', v_npc, 'unconfirmed', 1, 'sheet'));
  perform public.save_former_origins(pg_temp.origin('section', v_given, 'unconfirmed', 1, 'sheet'));
  perform pg_temp.expect('a DM stands for what was handed over', public.save_former_origins(pg_temp.origin('section', v_given, 'confirmed', 1, 'sheet'), pg_temp.uid('max'))::text, '1');
  perform pg_temp.expect('other bytes than the stored ones', public.save_former_origins(pg_temp.origin('entry', v_chest, 'unconfirmed', null, null, 4096))::text, '0');
  perform pg_temp.expect('the server never confirms', pg_temp.fails(format('select public.save_former_origins(%L)', pg_temp.origin('content', v_wiki, 'confirmed', 1))), '42501 forbidden');
  perform pg_temp.expect('nor does a player', pg_temp.fails(format('select public.save_former_origins(%L, %L)', pg_temp.origin('content', v_wiki, 'confirmed', 1), pg_temp.uid('ada'))), '42501 forbidden');
  perform pg_temp.expect('no member writes origins', pg_temp.try_as('max', format('select public.save_former_origins(%L, %L)', pg_temp.origin('content', v_wiki, 'confirmed', 1), pg_temp.uid('max'))), '42501');
  perform pg_temp.expect('nor reads them', pg_temp.try_as('max', 'select 1 from public.former_member_origins'), '42501');
  perform pg_temp.expect('vouching while the key is there', pg_temp.fails(format('select public.save_former_origins(%L, %L)', pg_temp.origin('content', v_wiki, 'vouched', 1), pg_temp.uid('max'))), '23514 origin_kind');
  perform pg_temp.expect('a damaged row', pg_temp.fails(format('select public.save_former_origins(%L, %L)', pg_temp.origin('content', v_quest, 'confirmed', 2), pg_temp.uid('max'))), '23514 origin_closed');
  perform pg_temp.expect('one side brings the other', (select string_agg(id::text, ' ' order by id) from public.former_rows_to_confirm(v_camp, 100, false, array[a3])), (select string_agg(id::text, ' ' order by id) from unnest(array[a3, b3]) id));
  perform pg_temp.expect('one side of a transfer', pg_temp.fails(format('select public.save_former_origins(%L, %L)', pg_temp.origin('entry', a3, 'confirmed'), pg_temp.uid('max'))), '23514 origin_pair');
  perform pg_temp.expect('both sides', pg_temp.fails(format('select public.save_former_origins(%L, %L)', pg_temp.origin('entry', a3, 'confirmed') || pg_temp.origin('entry', b3, 'confirmed'), pg_temp.uid('max'))), 'ok');
  perform pg_temp.expect('content', public.save_former_origins(pg_temp.origin('content', v_quest, 'confirmed', 1), pg_temp.uid('max'))::text, '1');
  perform pg_temp.expect('twice', public.save_former_origins(pg_temp.origin('content', v_quest, 'confirmed', 1), pg_temp.uid('pia'))::text, '0');
  perform pg_temp.expect('still to confirm', (select string_agg(target, ' ' order by target) from public.former_rows_to_confirm(v_camp, 100)), 'approval content section');

  -- A run takes a row from the players without signing it: the words stay, and the check still finds what was signed
  perform pg_temp.expect('a player takes a row away', pg_temp.try_as('ada', format('select public.withhold_content(%L, %L)', v_camp, v_wiki)), '42501');
  perform pg_temp.expect('a player reads it', pg_temp.try_as('ada', format('select 1 from public.campaign_content where id = %L', v_wiki)), 'ok');
  perform pg_temp.expect('some of everyone is nobody', pg_temp.try_as('max', format('select public.withhold_content(%L, %L, array[%L]::uuid[])', v_camp, v_wiki, pg_temp.uid('ada'))) || (select visibility from public.campaign_content where id = v_wiki), 'okparty');
  perform pg_temp.expect('a DM takes it away', pg_temp.try_as('max', format('select public.withhold_content(%L, %L)', v_camp, v_wiki)), 'ok');
  perform pg_temp.expect('it waits for a new key', (select visibility || withheld || rekey_required || revision from public.campaign_content where id = v_wiki), 'gmtruetrue1');
  perform pg_temp.expect('players read it no more', pg_temp.try_as('ada', format('select 1 from public.campaign_content where id = %L', v_wiki)), 'nothing');
  perform pg_temp.expect('it was signed for everyone', (select visibility from private.former_rows where target = 'content' and id = v_wiki and revision = 1), 'party');
  perform pg_temp.expect('no mark on an open row', left(pg_temp.fails(format('update public.campaign_content set withheld = true where id = %L', v_quest)), 5), '23514');
  v_old := pg_temp.closing_content(v_camp, 'max', 'item', 'selected');
  insert into public.campaign_content_key_grants (content_id, campaign_id, key_version, recipient_kind, recipient_id, wrapped_key)
  select v_old, v_camp, 1, 'user', pg_temp.uid(name), pg_temp.closing_zeros(1181) from unnest(array['ada', 'pia']) name;
  perform pg_temp.expect('one of two loses it', pg_temp.try_as('max', format('select public.withhold_content(%L, %L, array[%L]::uuid[])', v_camp, v_old, pg_temp.uid('ada'))), 'ok');
  perform pg_temp.expect('the other one keeps it', (select string_agg((recipient_id = pg_temp.uid('pia'))::text, ' ') from public.campaign_content_key_grants where content_id = v_old and recipient_kind = 'user') || (select visibility || withheld || rekey_required from public.campaign_content where id = v_old), 'trueselectedfalsetrue');
  delete from public.campaign_content where id = v_old;

  -- Day 30: only the listed columns change, and the storage is counted right
  create temp table t_kept as select * from pg_temp.kept(v_camp);
  v_used := pg_temp.used_bytes(v_camp); v_stored := pg_temp.stored_bytes(v_camp);
  perform private.forget_account(v_lea);
  select string_agg(coalesce(k.place, n.place), ', ') into v_bad
    from t_kept k full join pg_temp.kept(v_camp) n on n.place = k.place where k.content is distinct from n.content;
  perform pg_temp.expect('nothing else changed', v_bad, null);
  perform pg_temp.expect('the storage is counted right', (v_used - pg_temp.used_bytes(v_camp))::text, (v_stored - pg_temp.stored_bytes(v_camp))::text);
  if v_stored = pg_temp.stored_bytes(v_camp) then raise exception 'no signature went'; end if;
  perform pg_temp.expect('the account is gone', (select count(*)::text from auth.users where id = v_lea) || (select count(*) from public.profiles where id = v_lea), '00');
  perform pg_temp.expect('no signature without an author', (select count(*)::text from public.campaign_content where campaign_id = v_camp and author_id is null and octet_length(signature) > 0), '0');
  perform pg_temp.expect('both sides still belong together', (select count(distinct former_author)::text || count(*) from public.campaign_inventory_entries where id in (a3, b3) and author_id is null), '12');
  perform pg_temp.expect('decided by somebody who left', (select former_decider::text || (decided_by is null) || (checked_by is null) from public.campaign_inventory_entries where id = b3), 'truetruetrue');
  perform pg_temp.expect('the DM of the fight', (select (v.former_author = any (p.dm_ids))::text from public.campaign_encounter_events v join public.campaign_encounter_pauses p on p.encounter_id = v.encounter_id where v.encounter_id = v_fight), 'true');
  perform pg_temp.expect('goods of the NPC are wrapped anew', (select (recipient_id = pg_temp.uid('pia'))::text || wrap_anew from public.campaign_inventory_parties where entry_id = a3), 'truetrue');
  perform pg_temp.expect('a page learns it', pg_temp.try_as('max', format('select 1 from public.npc_inventory_missing(%L) where entry_id = %L', v_npc, a3)), 'ok');
  perform pg_temp.expect('the chest keeps its entry', (select count(*)::text from public.campaign_inventory_entries where id = v_chest and party_id = v_party), '1');
  perform pg_temp.expect('nobody had checked it', (select state from public.former_member_origins where entry_id = v_chest), 'damaged');
  -- Nowhere, in no column of any table
  v_bad := '';
  for r in select n.nspname, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname in ('public', 'private', 'auth', 'storage') loop
    execute format('select count(*) from %I.%I t where t::text like %L', r.nspname, r.relname, '%' || v_lea || '%') into v_n;
    if v_n > 0 then v_bad := v_bad || format('%s.%s=%s ', r.nspname, r.relname, v_n); end if;
  end loop;
  perform pg_temp.expect('the id is nowhere', v_bad, '');

  -- Vouching for a row whose author's key is gone
  perform pg_temp.expect('confirming comes too late', pg_temp.fails(format('select public.save_former_origins(%L, %L)', pg_temp.origin('content', v_wiki, 'confirmed', 1), pg_temp.uid('max'))), '23514 origin_kind');
  perform pg_temp.expect('vouching', public.save_former_origins(pg_temp.origin('content', v_wiki, 'vouched', 1), pg_temp.uid('max'))::text, '1');

  -- The confirming DM goes too: the kind stays, and what nobody confirms again is open once more
  perform pg_temp.close_account('max', interval '32 days');
  perform pg_temp.expect('vouched stays vouched', pg_temp.fails(format('select public.save_former_origins(%L, %L)', pg_temp.origin('content', v_wiki, 'confirmed', 1), pg_temp.uid('pia'))), '23514 origin_kind');
  perform pg_temp.expect('vouched again', public.save_former_origins(pg_temp.origin('content', v_wiki, 'vouched', 1), pg_temp.uid('pia'))::text, '1');
  perform private.forget_account(pg_temp.uid('max'));
  perform pg_temp.expect('open once more', (select state from public.former_member_origins where content_id = v_quest and revision = 1), 'unconfirmed');
  perform pg_temp.expect('the other one holds', (select state from public.former_member_origins where content_id = v_wiki), 'vouched');

  -- A change after that is an ordinary one
  update public.campaign_content set revision = 2, author_id = pg_temp.uid('pia') where id = v_wiki;
  perform pg_temp.expect('the mark goes with the next version', (select withheld::text from public.campaign_content where id = v_wiki), 'false');
  perform pg_temp.expect('the origin stays with its version', (select count(*)::text from public.former_member_origins o join public.campaign_content_revisions v on v.content_id = o.content_id and v.revision = o.revision where o.content_id = v_wiki), '1');
  delete from public.campaign_content_revisions where content_id = v_wiki;
  perform pg_temp.expect('and goes with it', (select count(*)::text from public.former_member_origins where content_id = v_wiki), '0');

  -- The setting alone opens nothing
  perform set_config('realm.erasing_account', pg_temp.uid('pia')::text, true);
  perform pg_temp.expect('another person', pg_temp.fails(format('update public.character_sections set signed_by = %L where character_id = %L', pg_temp.uid('ben'), v_npc)), '40001 expected 2');
  perform pg_temp.expect('other bytes', pg_temp.fails(format('update public.character_sections set signed_by = null, ciphertext = decode(repeat(''11'', 1024), ''hex'') where character_id = %L', v_npc)), '40001 expected 2');
  perform set_config('realm.erasing_account', '', true);

  -- In a campaign of somebody else, and where the Co-Owner inherits, NPCs change hands at once
  v_camp := pg_temp.table_of('ben', null);
  update public.campaign_members set role = 'dm' where campaign_id = v_camp and user_id = pg_temp.uid('gus');
  insert into public.characters (owner_id, campaign_id, kind) values (pg_temp.uid('gus'), v_camp, 'npc') returning id into v_npc;
  v_quest := pg_temp.table_of('gus', 'ada');
  update public.campaigns set deputy_owner_id = pg_temp.uid('ada') where id = v_quest;
  insert into public.characters (owner_id, campaign_id, kind) values (pg_temp.uid('gus'), v_quest, 'npc') returning id into v_old;
  perform pg_temp.close_account('gus', interval '32 days');
  perform pg_temp.expect('the Co-Owner inherits', (select (owner_id = pg_temp.uid('ada'))::text || (ownerless_since is null) from public.campaigns where id = v_quest), 'truetrue');
  perform pg_temp.expect('with the NPC', (select (owner_id = pg_temp.uid('ada'))::text from public.characters where id = v_old), 'true');
  delete from public.campaigns where id = v_quest;
  perform pg_temp.expect('an NPC goes to the owner', (select (owner_id = pg_temp.uid('ben'))::text from public.characters where id = v_npc), 'true');
  perform private.forget_account(pg_temp.uid('gus'));
  delete from public.campaigns where id = v_camp;

  -- Nobody takes it over: after 14 days the campaign goes, characters stay their owners'
  delete from t_users where name = 'gus';
  v_camp := pg_temp.table_of('ben', null);
  insert into public.characters (owner_id, campaign_id) values (pg_temp.uid('pia'), v_camp) returning id into v_old;
  perform pg_temp.close_account('ben', interval '40 days');
  perform private.end_ownerless_campaigns();
  perform pg_temp.expect('fourteen days from the closing, not from the request', (select count(*)::text from public.campaigns where id = v_camp), '1');
  perform pg_temp.expect('the account waits for its campaign', private.forget_due_accounts()::text, '0');
  perform pg_temp.expect('told the real end', pg_temp.try_as('pia', format('select 1 from public.campaign_takeover(%L) where ends_at > now() + interval ''13 days''', v_camp)), 'ok');
  update public.campaigns set ownerless_since = now() - interval '13 days' where id = v_camp;
  perform private.end_ownerless_campaigns();
  perform pg_temp.expect('a day before', (select count(*)::text from public.campaigns where id = v_camp), '1');
  update public.campaigns set ownerless_since = now() - interval '15 days' where id = v_camp;
  perform private.end_ownerless_campaigns();
  perform pg_temp.expect('gone', (select count(*)::text from public.campaigns where id = v_camp), '0');
  perform pg_temp.expect('the character stays', (select (campaign_id is null)::text from public.characters where id = v_old), 'true');
  perform pg_temp.expect('closed a moment ago, not checked yet', private.forget_due_accounts()::text, '0');
  -- Nobody gives a crown to an account on its way out, or to a suspended one; an old one on it stays silver
  v_camp := pg_temp.table_of('ada', null);
  update public.campaign_members set role = 'dm' where campaign_id = v_camp and user_id = pg_temp.uid('pia');
  perform pg_temp.expect('a silver crown', pg_temp.try_as('ada', format('select public.set_campaign_deputy(%L, %L)', v_camp, pg_temp.uid('pia'))), 'ok');
  insert into public.campaign_crown_requests (campaign_id, requester_id, kind, absent_days, asked_at, due_at, mailed_at)
  values (v_camp, pg_temp.uid('pia'), 'deputy', 30, now() - interval '8 days', now() - interval '1 minute', now() - interval '7 days');
  update public.profiles set is_banned = true where id = pg_temp.uid('pia');
  perform private.settle_crown_requests();
  perform pg_temp.expect('a request of a suspended DM ends', (select (c.owner_id = pg_temp.uid('ada'))::text || q.outcome from public.campaigns c join public.campaign_crown_requests q on q.campaign_id = c.id where c.id = v_camp), 'truedropped');
  update public.profiles set is_banned = false where id = pg_temp.uid('pia');
  perform public.request_account_deletion(pg_temp.uid('pia'), (select coalesce(jsonb_object_agg(c.id, null), '{}') from public.campaigns c where c.owner_id = pg_temp.uid('pia')), (select closing_kept_at from public.profiles where id = pg_temp.uid('pia')));
  -- What she had asked for waits as long as she may change her mind
  insert into public.campaign_crown_requests (campaign_id, requester_id, kind, absent_days, asked_at, due_at, mailed_at)
  values (v_camp, pg_temp.uid('pia'), 'deputy', 30, now() - interval '8 days', now() - interval '1 minute', now() - interval '7 days');
  perform private.settle_crown_requests();
  perform pg_temp.expect('her request waits', (select count(*)::text from public.campaign_crown_requests where campaign_id = v_camp and ended_at is null), '1');
  delete from public.campaign_crown_requests where campaign_id = v_camp and ended_at is null;
  perform pg_temp.expect('it is not inherited', pg_temp.try_as('ada', format('select public.leave_campaign(%L)', v_camp)), '23514 owner_must_pass');
  perform pg_temp.expect('the crown isn''t passed', pg_temp.try_as('ada', format('select public.transfer_campaign_ownership(%L, %L, ''dm'')', v_camp, pg_temp.uid('pia'))), '23514 invalid_target');
  perform pg_temp.expect('the silver one goes back', pg_temp.try_as('ada', format('select public.set_campaign_deputy(%L, null)', v_camp)), 'ok');
  perform pg_temp.expect('and isn''t given again', pg_temp.try_as('ada', format('select public.set_campaign_deputy(%L, %L)', v_camp, pg_temp.uid('pia'))), '23514 invalid_target');
  insert into auth.sessions (id, user_id, aal) values (gen_random_uuid(), pg_temp.uid('pia'), 'aal2');
  perform pg_temp.expect('she signs in again', public.keep_account(pg_temp.uid('pia'))::text, 'true');
  delete from auth.sessions where user_id = pg_temp.uid('pia');
  perform pg_temp.expect('given once she stays', pg_temp.try_as('ada', format('select public.set_campaign_deputy(%L, %L)', v_camp, pg_temp.uid('pia'))), 'ok');
  delete from public.campaigns where id = v_camp;

  -- A character handed over and not opened: the giver is forgotten, then the campaign ends
  v_camp := pg_temp.table_of('ada', null);
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at)
  values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-gone-giver@example.test', jsonb_build_object('username', 'rolesgonegiver'), now()) returning id into v_given;
  insert into public.characters (owner_id, campaign_id) values (pg_temp.uid('pia'), v_camp) returning id into v_old;
  insert into public.character_sections (character_id, owner_id, section, key_version, revision, iv, ciphertext, owner_signature)
  values (v_old, pg_temp.uid('pia'), 'sheet', 1, 1, pg_temp.closing_zeros(12), pg_temp.closing_zeros(1024), pg_temp.closing_zeros(3374));
  set local session_replication_role = replica;
  update public.character_sections set signed_by = v_given, updated_at = now() - interval '1 minute' where character_id = v_old;
  set local session_replication_role = origin;
  update public.characters set rekey_required = true, handover_from = v_given where id = v_old;
  perform pg_temp.close_account(v_given, interval '32 days');
  insert into public.former_member_origins (campaign_id, character_id, section, revision, state, message_hash, confirmed_by, confirmed_at, signature)
  values (v_camp, v_old, 'sheet', 1, 'confirmed', pg_temp.closing_zeros(32), pg_temp.uid('ada'), now(), pg_temp.closing_zeros(3374));
  perform private.forget_account(v_given);
  perform pg_temp.expect('it still waits for its new owner', (select (handover_from is null)::text || rekey_required from public.characters where id = v_old), 'truetrue');
  v_sql := format('select public.rekey_character(%L, %L, %L)', v_old,
    jsonb_build_array(jsonb_build_object('section', 'sheet', 'revision', 2, 'iv', encode(pg_temp.closing_zeros(12), 'base64'), 'ciphertext', encode(pg_temp.closing_zeros(1024), 'base64'), 'signature', encode(pg_temp.closing_zeros(3374), 'base64'))),
    jsonb_build_array(jsonb_build_object('section', 'sheet', 'wrappedKey', encode(pg_temp.closing_zeros(1181), 'base64'))));
  perform pg_temp.expect('it doesn''t drop out of its campaign', pg_temp.try_as('pia', v_sql), '23514 rekey_required');
  perform pg_temp.expect('nor into the reserve', pg_temp.try_as('pia', format('select public.set_character_reserve(%L, null)', v_old)), '23514 rekey_required');
  perform pg_temp.expect('the way in the campaign is open', pg_temp.try_as('pia', format('select public.finish_character_handover(%L, ''[]'', ''[]'')', v_old)), '23514 sections_incomplete');
  perform pg_temp.expect('it leaves like any other', pg_temp.try_as('pia', format('select public.leave_campaign(%L)', v_camp)), 'ok');
  perform pg_temp.expect('and still waits outside', (select concat_ws(' ', campaign_id is null, rekey_required, handover_from is null) from public.characters where id = v_old), 't t t');
  perform pg_temp.expect('with what a DM confirmed', (select state || (campaign_id = v_camp) from public.former_member_origins where character_id = v_old), 'confirmedtrue');
  delete from public.campaigns where id = v_camp;
  perform pg_temp.expect('the check of it outlives the campaign', (select state || (campaign_id is null) || (signature is null) from public.former_member_origins where character_id = v_old), 'unconfirmedtruetrue');
  perform pg_temp.expect('taken over outside of it', pg_temp.try_as('pia', v_sql), 'ok');
  perform pg_temp.expect('now it is hers', (select rekey_required::text || (handover_from is null) from public.characters where id = v_old) || (select signed_by = pg_temp.uid('pia') from public.character_sections where character_id = v_old), 'falsetruetrue');
  delete from public.characters where id = v_old;

  -- Accounts that fail go to the end of the line and keep nobody else waiting
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at)
  select gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-line' || n || '@example.test', jsonb_build_object('username', 'rolesline' || n), now() from generate_series(1, 21) n;
  select array_agg(p.id order by p.username = 'rolesline21', p.id) into v_ids from public.profiles p where p.username like 'rolesline%';
  for v_n in 1 .. 21 loop
    perform public.begin_closing_account(v_ids[v_n], now() - interval '3 days');
    -- A suspension that is missing stands for whatever makes the closing fail
    update public.profiles set closing_begun_at = now() - interval '1 day', is_banned = v_n = 21 where id = v_ids[v_n];
  end loop;
  update public.profiles set closing_since = now() - interval '2 days' where id = v_ids[21];
  perform pg_temp.expect('twenty that fail', private.close_due_accounts()::text, '0');
  perform pg_temp.expect('the next one has its turn', private.close_due_accounts()::text, '1');
  perform pg_temp.expect('and is closed', (select (deleted_at is not null)::text from public.profiles where id = v_ids[21]), 'true');

  -- A campaign whose key nobody else has goes at once
  v_camp := pg_temp.table_of('ada', null);
  delete from public.campaign_keys where campaign_id = v_camp;
  perform pg_temp.close_account('ada');
  perform pg_temp.expect('nobody could ever open it', (select count(*)::text from public.campaigns where id = v_camp), '0');
  raise notice 'Deleting an account keeps what others need.';
end;
$closing$;

-- A character its new owner has not opened yet leaves its campaign like any other (20270103120000)
do $wait$
declare
  v_camp uuid;
  v_char uuid;
  v_sql text;
  v_way text;
  v_host uuid := gen_random_uuid();
  v_taker uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at) values
    (v_host, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-wait-host@example.test', '{"username": "roleswaithost"}', now()),
    (v_taker, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-wait-taker@example.test', '{"username": "roleswaittaker"}', now());
  insert into t_users (name, id) values ('waithost', v_host), ('waittaker', v_taker);
  foreach v_way in array array['released', 'left', 'removed', 'campaign deleted'] loop
    insert into public.campaigns (owner_id, title) values (v_host, 'Waiting') returning id into v_camp;
    insert into public.campaign_members (campaign_id, user_id, role) values (v_camp, v_taker, 'player');
    insert into public.characters (owner_id, campaign_id) values (v_taker, v_camp) returning id into v_char;
    insert into public.character_sections (character_id, owner_id, section, key_version, revision, iv, ciphertext, owner_signature)
    values (v_char, v_taker, 'sheet', 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), decode(repeat('00', 3374), 'hex'));
    set local session_replication_role = replica;
    update public.character_sections set signed_by = v_host, updated_at = now() - interval '1 minute' where character_id = v_char;
    set local session_replication_role = origin;
    update public.characters set rekey_required = true, handover_from = v_host where id = v_char;
    v_sql := format('select public.rekey_character(%L, %L, %L)', v_char,
      jsonb_build_array(jsonb_build_object('section', 'sheet', 'revision', 2, 'iv', encode(decode(repeat('00', 12), 'hex'), 'base64'), 'ciphertext', encode(decode(repeat('00', 1024), 'hex'), 'base64'), 'signature', encode(decode(repeat('00', 3374), 'hex'), 'base64'))),
      jsonb_build_array(jsonb_build_object('section', 'sheet', 'wrappedKey', encode(decode(repeat('00', 1181), 'hex'), 'base64'))));
    perform pg_temp.expect('in its campaign it is taken over there', pg_temp.try_as('waittaker', v_sql), '23514 rekey_required');
    if v_way = 'released' then
      perform pg_temp.expect(v_way, pg_temp.try_as('waithost', format('select public.release_character(%L)', v_char)), 'ok');
    elsif v_way = 'left' then
      perform pg_temp.expect(v_way, pg_temp.try_as('waittaker', format('select public.leave_campaign(%L)', v_camp)), 'ok');
    elsif v_way = 'removed' then
      perform pg_temp.expect(v_way, pg_temp.try_as('waithost', format('delete from public.campaign_members where campaign_id = %L and user_id = %L', v_camp, v_taker)), 'ok');
    else
      delete from public.campaigns where id = v_camp;
    end if;
    perform pg_temp.expect(v_way || ': it waits outside', (select concat_ws(' ', campaign_id is null, rekey_required, handover_from = v_host) from public.characters where id = v_char), 't t t');
    perform pg_temp.expect(v_way || ': somebody else', pg_temp.try_as('waithost', v_sql), '42501');
    perform pg_temp.expect(v_way || ': taken over', pg_temp.try_as('waittaker', v_sql), 'ok');
    perform pg_temp.expect(v_way || ': it is theirs', (select concat_ws(' ', rekey_required, handover_from is null, key_version) from public.characters where id = v_char), 'f t 2');
    delete from public.campaigns where id = v_camp;
    delete from public.characters where id = v_char;
  end loop;
  raise notice 'Waiting characters leave their campaign.';
end;
$wait$;
-- What an NPC carries goes to whoever has the NPC after its DM or its player left (20270102120000)
do $goods$
declare
  v_host uuid := gen_random_uuid();
  v_dm uuid := gen_random_uuid();
  v_plays uuid := gen_random_uuid();
  v_camp uuid;
  v_npc uuid;
  v_played uuid;
  v_entry uuid;
  v_other uuid;
  v_name text;
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at)
  select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'roles-' || u.name || '@example.test', jsonb_build_object('username', 'roles' || u.name), now()
    from (values (v_host, 'goodshost'), (v_dm, 'goodsdm'), (v_plays, 'goodsplays')) u (id, name);
  insert into t_users (name, id) values ('goodshost', v_host), ('goodsdm', v_dm), ('goodsplays', v_plays);
  insert into public.campaigns (owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
  select v_host, 'Goods test', 1, c.campaign_key_check, 1, c.dm_key_check, c.dm_public_key_x25519, c.dm_public_key_mlkem
    from public.campaigns c where c.campaign_key_version > 0 and c.owner_id in (select id from t_users) limit 1
  returning id into strict v_camp;
  insert into public.campaign_members (campaign_id, user_id, role) values (v_camp, v_dm, 'dm'), (v_camp, v_plays, 'player');
  insert into public.characters (owner_id, campaign_id, kind) values (v_dm, v_camp, 'npc') returning id into v_npc;
  insert into public.characters (owner_id, campaign_id, kind) values (v_host, v_camp, 'npc') returning id into v_played;
  insert into public.campaign_npcs (character_id, campaign_id, controller_id, controller_can_play) values (v_npc, v_camp, null, false), (v_played, v_camp, v_plays, true);
  insert into public.campaign_inventory_entries (campaign_id, author_id, author_role, status, dm_key_version, dm_wrapped_key, iv, ciphertext, signature)
  values (v_camp, v_host, 'dm', 'applied', 1, decode(repeat('00', 1181), 'hex'), decode(repeat('00', 12), 'hex'), decode(repeat('00', 256), 'hex'), decode(repeat('00', 3375), 'hex')) returning id into v_entry;
  insert into public.campaign_inventory_entries (campaign_id, author_id, author_role, status, dm_key_version, dm_wrapped_key, iv, ciphertext, signature)
  values (v_camp, v_host, 'dm', 'applied', 1, decode(repeat('00', 1181), 'hex'), decode(repeat('00', 12), 'hex'), decode(repeat('00', 256), 'hex'), decode(repeat('00', 3375), 'hex')) returning id into v_other;
  insert into public.campaign_inventory_parties (entry_id, campaign_id, character_id, recipient_id, wrapped_key) values
    (v_entry, v_camp, v_npc, v_dm, decode(repeat('00', 1181), 'hex')), (v_other, v_camp, v_played, v_plays, decode(repeat('00', 1181), 'hex'));

  foreach v_name in array array['goodshost', 'goodsdm', 'goodsplays'] loop
    perform pg_temp.expect(v_name || ' has nothing to take', pg_temp.try_as(v_name, format('select 1 from public.npc_inventory_to_take(%L)', v_camp)), 'nothing');
  end loop;
  delete from public.campaign_members where campaign_id = v_camp and user_id in (v_dm, v_plays);
  perform pg_temp.expect('the DM key changes', (select dm_key_rotation_required::text from public.campaigns where id = v_camp), 'true');
  perform pg_temp.expect('the owner learns of the DM''s', pg_temp.try_as('goodshost', format('select 1 from public.npc_inventory_to_take(%L) where entry_id = %L and character_id = %L', v_camp, v_entry, v_npc)), 'ok');
  perform pg_temp.expect('and of the player''s', pg_temp.try_as('goodshost', format('select 1 from public.npc_inventory_to_take(%L) where entry_id = %L', v_camp, v_other)), 'ok');
  foreach v_name in array array['goodsdm', 'goodsplays', 'stranger'] loop
    perform pg_temp.expect(v_name || ' learns nothing', pg_temp.try_as(v_name, format('select 1 from public.npc_inventory_to_take(%L)', v_camp)), 'nothing');
  end loop;
  perform pg_temp.expect('a wrap for someone else is not taken', pg_temp.try_as('goodshost', format('select 1 where public.share_npc_inventory(%L, %L) > 0', v_npc, jsonb_build_array(jsonb_build_object('entryId', v_entry, 'userId', v_dm, 'wrappedKey', encode(decode(repeat('00', 1181), 'hex'), 'base64'))))), 'nothing');
  perform pg_temp.expect('it stays as it was', (select recipient_id::text from public.campaign_inventory_parties where entry_id = v_entry), v_dm::text);
  perform pg_temp.expect('the owner takes one', pg_temp.try_as('goodshost', format('select public.share_npc_inventory(%L, %L)', v_npc, jsonb_build_array(jsonb_build_object('entryId', v_entry, 'userId', v_host, 'wrappedKey', encode(decode(repeat('00', 1181), 'hex'), 'base64'))))), 'ok');
  perform pg_temp.expect('it is theirs', (select recipient_id::text from public.campaign_inventory_parties where entry_id = v_entry), v_host::text);
  perform pg_temp.expect('and not asked for again', pg_temp.try_as('goodshost', format('select 1 from public.npc_inventory_to_take(%L) where entry_id = %L', v_camp, v_entry)), 'nothing');
  delete from public.campaigns where id = v_camp;
end;
$goods$;

rollback;
