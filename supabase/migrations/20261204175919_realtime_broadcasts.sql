-- Phase F3: change signals over Supabase Realtime (broadcast from database).
--
-- Triggers send a minimal signal ({ table, op, campaign }) to private topics
-- `campaign:<uuid>` and `user:<uuid>`. Signals never carry row data or
-- ciphertext; clients reload what they need through the API, where RLS
-- applies as usual.
--
-- The topics are private and realtime.messages has no policy for anon or
-- authenticated, so only the service role can join them. Browsers receive the
-- signals through the app's SSE route (/api/events), which checks the session
-- cookie and campaign membership first. Auth cookies stay httpOnly.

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

revoke all on function private.broadcast_change() from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['campaign_keys', 'campaign_members', 'characters', 'character_approvals', 'character_key_grants', 'campaign_content'] loop
    execute format('drop trigger if exists broadcast_change on public.%I', t);
    execute format(
      'create trigger broadcast_change after insert or update or delete on public.%I for each row execute function private.broadcast_change()',
      t
    );
  end loop;
end;
$$;

-- Campaign rows change through settings, key versions, rotation flags and
-- rules; inserts and deletes have no audience yet.
drop trigger if exists broadcast_change on public.campaigns;
create trigger broadcast_change
after update on public.campaigns
for each row execute function private.broadcast_change();
