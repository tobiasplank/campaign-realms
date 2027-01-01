-- Database invariants of AGENTS.md section 10 (audit report section 1.6,
-- fix plan WP-26). CI runs this against a database with every migration
-- applied (`supabase db start`); locally:
--
--   podman exec -i supabase_db_supabase_campaign-realms psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < scripts/db-invariants.sql
--
-- Read only. It collects every violation and fails once with the full list.
-- A new exception belongs in the allowlists below, with the rule that permits it.

do $check$
declare
  -- [DB-1] tables read and written only with the service role
  policy_free constant text[] := array['account_devices', 'account_events', 'bug_reports', 'character_play_outcomes', 'confirmed_sessions', 'feedback_reports', 'former_member_origins', 'job_runs', 'mail_code_pauses', 'media_removals', 'password_seed_challenges', 'registration_invite_uses', 'registration_invites', 'release_notes', 'sign_in_attempts', 'trusted_devices', 'used_passwords', 'user_recovery_codes'];
  -- [DB-2] ciphertext tables limited otherwise (check constraints and a strict parser)
  -- Fixed size, and a bounded number per member: [DB-2] names them
  quota_free constant text[] := array['user_key_vaults', 'campaign_keys'];
  -- Definer functions the sign-up page calls before there is a session
  anon_functions constant text[] := array['check_registration_invite', 'registration_invite_target'];
  -- [DB-1] profile columns users may change themselves
  profile_writable constant text[] := array['avatar_url', 'display_name', 'updated_at', 'username'];
  -- [DB-1] campaign columns DM roles may change themselves (the settings)
  campaign_writable constant text[] := array[
    'character_rules', 'description', 'languages', 'log_retention_days', 'log_retention_mode', 'log_retention_sessions',
    'message_retention_days', 'message_retention_mode', 'message_retention_sessions', 'module_settings', 'modules',
    'thumbnail_crops', 'thumbnail_url', 'title', 'updated_at'
  ];
  -- Functions that write inventory entries of characters only, never of a party
  character_entry_writers constant text[] := array[
    'decide_item_request', 'insert_trade_pair', 'record_character_trade', 'record_own_condition_change', 'record_own_inventory_exchange',
    'record_own_inventory_gift', 'record_own_inventory_recovery', 'record_own_inventory_text', 'record_own_inventory_use', 'request_item', 'request_shop_trade'
  ];
  problems text[] := '{}';
  item record;
begin
  -- [DB-1] RLS on every table
  for item in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
  loop
    problems := problems || format('[DB-1] RLS off: %s', item.relname);
  end loop;

  -- [DB-1] policies in place, except on the service-role-only tables
  for item in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
      and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname)
      and c.relname <> all (policy_free)
  loop
    problems := problems || format('[DB-1] no policy: %s', item.relname);
  end loop;
  for item in
    select p.tablename from pg_policies p where p.schemaname = 'public' and p.tablename = any (policy_free)
  loop
    problems := problems || format('[DB-1] service-role-only table has a policy: %s', item.tablename);
  end loop;

  -- [DB-2] every table that stores ciphertext charges a quota
  for item in
    select distinct c.table_name from information_schema.columns c
    where c.table_schema = 'public' and c.column_name ~ '(ciphertext|encrypted|wrapped_key)'
      and c.table_name <> all (quota_free)
      and not exists (
        select 1 from pg_trigger t
        join pg_class r on r.oid = t.tgrelid join pg_namespace n on n.oid = r.relnamespace
        join pg_proc f on f.oid = t.tgfoid
        where n.nspname = 'public' and r.relname = c.table_name and not t.tgisinternal
          and f.proname in ('enforce_storage_quota', 'charge_module_bytes', 'enforce_media_quota', 'charge_map_rows')
      )
  loop
    problems := problems || format('[DB-2] ciphertext table without quota trigger: %s', item.table_name);
  end loop;

  -- [SEC-10] every ciphertext column has a size limit in a check constraint
  for item in
    select c.table_name, c.column_name from information_schema.columns c
    where c.table_schema = 'public' and c.column_name ~ '(ciphertext|encrypted|wrapped_key|^snapshot$)'
      and not exists (
        select 1 from pg_constraint k join pg_class t on t.oid = k.conrelid join pg_namespace n on n.oid = t.relnamespace
        where n.nspname = 'public' and t.relname = c.table_name and k.contype = 'c'
          and pg_get_constraintdef(k.oid) ~ ('\m' || c.column_name || '\M')
      )
  loop
    problems := problems || format('[SEC-10] ciphertext column without size check: %s.%s', item.table_name, item.column_name);
  end loop;

  -- [DB-4] definer functions pin their search_path
  for item in
    select n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prosecdef
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) setting where setting like 'search_path=%')
  loop
    problems := problems || format('[DB-4] definer function without search_path: %s.%s', item.nspname, item.proname);
  end loop;

  -- [DB-4] helpers in private stay private
  if has_schema_privilege('anon', 'private', 'USAGE') then
    problems := problems || '[DB-4] anon has USAGE on schema private'::text;
  end if;
  for item in
    select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.prosecdef and has_function_privilege('anon', p.oid, 'EXECUTE')
  loop
    problems := problems || format('[DB-4] anon may execute private definer function: %s', item.proname);
  end loop;

  -- [DB-1] anon reads only the public columns of system_settings
  for item in
    select table_name, privilege_type from information_schema.role_table_grants
    where grantee = 'anon' and table_schema = 'public'
  loop
    problems := problems || format('[DB-1] anon holds %s on %s', item.privilege_type, item.table_name);
  end loop;
  for item in
    select table_name, column_name, privilege_type from information_schema.column_privileges
    where grantee = 'anon' and table_schema = 'public' and (table_name <> 'system_settings' or privilege_type <> 'SELECT')
  loop
    problems := problems || format('[DB-1] anon holds %s on %s.%s', item.privilege_type, item.table_name, item.column_name);
  end loop;
  if has_column_privilege('anon', 'public.system_settings', 'updated_by', 'SELECT') then
    problems := problems || '[DB-1] anon reads system_settings.updated_by'::text;
  end if;
  for item in
    select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef and has_function_privilege('anon', p.oid, 'EXECUTE')
      and p.proname <> all (anon_functions)
  loop
    problems := problems || format('[DB-4] anon may execute definer function: %s', item.proname);
  end loop;

  -- [DB-1] authenticated never holds TRUNCATE, REFERENCES or TRIGGER
  for item in
    select table_name, privilege_type from information_schema.role_table_grants
    where grantee = 'authenticated' and table_schema = 'public' and privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER')
  loop
    problems := problems || format('[DB-1] authenticated holds %s on %s', item.privilege_type, item.table_name);
  end loop;

  -- [DB-1] users change only name and avatar on profiles, never flags or keys
  for item in
    select column_name from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles'
      and has_column_privilege('authenticated', 'public.profiles', column_name, 'UPDATE')
      and column_name <> all (profile_writable)
  loop
    problems := problems || format('[DB-1] authenticated may update profiles.%s', item.column_name);
  end loop;
  if not exists (
    select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_proc f on f.oid = t.tgfoid
    where c.relname = 'profiles' and f.proname = 'protect_profile_columns' and not t.tgisinternal
  ) then
    problems := problems || '[DB-1] profiles lacks the protect_profile_columns trigger'::text;
  end if;

  -- [DB-1] DM roles change only the settings of a campaign, never its address, owner, crowns or keys
  for item in
    select column_name from information_schema.columns
    where table_schema = 'public' and table_name = 'campaigns'
      and has_column_privilege('authenticated', 'public.campaigns', column_name, 'UPDATE')
      and column_name <> all (campaign_writable)
  loop
    problems := problems || format('[DB-1] authenticated may update campaigns.%s', item.column_name);
  end loop;

  -- [DB-1] own-row policies of campaign tables ask for the membership as well
  for item in
    select p.tablename, p.policyname from pg_policies p
    where p.schemaname = 'public' and p.qual ~ 'sender_id' and p.qual !~ 'is_campaign_member|has_campaign_role|is_campaign_dm'
      and exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = p.tablename and c.column_name = 'campaign_id')
  loop
    problems := problems || format('[DB-1] policy %s on %s lacks the membership check', item.policyname, item.tablename);
  end loop;

  -- Chests of parties (documentation/rules/inventory.md): whoever writes an
  -- entry of a party holds its chest first. The other writers of entries take
  -- characters only; a new one is entered here once that is checked.
  for item in
    select n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.proname <> 'insert_inventory_entry'
      and p.prosrc ~ 'insert_inventory_entry\(|into public\.campaign_inventory_entries'
      and p.prosrc !~ 'private\.lock_storages\('
      and p.proname <> all (character_entry_writers)
  loop
    problems := problems || format('writes inventory entries without holding the chest: %s.%s', item.nspname, item.proname);
  end loop;

  if cardinality(problems) > 0 then
    raise exception E'% database invariant(s) violated:\n%', cardinality(problems), array_to_string(problems, E'\n');
  end if;
  raise notice 'Database invariants hold.';
end
$check$;
