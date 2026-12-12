-- ==============================================================================
-- Migration: 20261203150000_character_sharing_and_approvals.sql
-- Plan 006, phase 8d: sharing toggles and DM approvals.
--   1. Campaign grants are limited to the combinations the plan allows:
--      card and sheet for all members ('campaign'), sheet and story for the
--      DM roles ('campaign_gm').
--   2. public.reshare_character re-encrypts a character inside its campaign
--      with new section keys (a sharing toggle was switched off). The old
--      grants go, the new ones arrive in the same transaction.
--   3. character_approvals keep an encrypted snapshot of the approved sheet
--      (sheet key, so the DM client can show a diff later) and are written
--      by public.approve_character only: DM roles of the character's campaign,
--      the current sheet revision, no self approval while another DM role
--      exists, at most 10 approvals per character and day, the newest 10 kept.
-- ==============================================================================

begin;

-- ------------------------------------------------------------------------------
-- 1. Allowed campaign grants
-- ------------------------------------------------------------------------------
alter table public.character_key_grants
  add constraint character_key_grants_campaign_sections
    check (
      recipient_kind = 'owner'
      or (recipient_kind = 'campaign' and section in ('card', 'sheet'))
      or (recipient_kind = 'campaign_gm' and section in ('sheet', 'story'))
    );

-- ------------------------------------------------------------------------------
-- 2. Re-encrypt inside the campaign
--    p_sections: [{ section, revision, iv, ciphertext, signature }] (base64)
--    p_grants:   [{ section, recipientKind, campaignKeyVersion?, wrappedKey }]
--    Every existing section needs an owner grant; card -> campaign and
--    sheet -> campaign_gm are required as for assign_character.
-- ------------------------------------------------------------------------------
create or replace function public.reshare_character(p_character_id uuid, p_sections jsonb, p_grants jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_character public.characters;
  v_next integer;
  v_section jsonb;
  v_grant jsonb;
  v_existing text[];
  v_supplied text[];
  v_owned text[];
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  select c.* into v_character from public.characters c where c.id = p_character_id for update;
  if not found or v_character.owner_id <> v_user then
    raise exception 'Character not found' using errcode = '42501';
  end if;
  if v_character.campaign_id is null then
    raise exception 'The character is not in a campaign' using errcode = '23514', detail = 'not_assigned';
  end if;
  if v_character.rekey_required then
    raise exception 'The character must be re-encrypted first' using errcode = '23514', detail = 'rekey_required';
  end if;
  if jsonb_typeof(p_sections) <> 'array' or jsonb_typeof(p_grants) <> 'array' then
    raise exception 'Malformed request' using errcode = '22023';
  end if;

  select coalesce(array_agg(s.section order by s.section), '{}') into v_existing
    from public.character_sections s where s.character_id = p_character_id;
  select coalesce(array_agg(e->>'section' order by e->>'section'), '{}') into v_supplied
    from jsonb_array_elements(p_sections) e;
  select coalesce(array_agg(e->>'section' order by e->>'section'), '{}') into v_owned
    from jsonb_array_elements(p_grants) e where e->>'recipientKind' = 'owner';
  if v_supplied <> v_existing or v_owned <> v_existing then
    raise exception 'Every section must be re-encrypted' using errcode = '23514', detail = 'sections_incomplete';
  end if;
  if not exists (select 1 from jsonb_array_elements(p_grants) e where e->>'section' = 'card' and e->>'recipientKind' = 'campaign')
     or not exists (select 1 from jsonb_array_elements(p_grants) e where e->>'section' = 'sheet' and e->>'recipientKind' = 'campaign_gm') then
    raise exception 'Card and sheet grants are required' using errcode = '23514', detail = 'grants_missing';
  end if;

  v_next := v_character.key_version + 1;
  update public.characters set key_version = v_next where id = p_character_id;

  delete from public.character_key_grants g
   where g.character_id = p_character_id
     and g.key_version < v_next;

  for v_section in select * from jsonb_array_elements(p_sections) loop
    update public.character_sections
       set key_version = v_next,
           revision = (v_section->>'revision')::integer,
           iv = decode(v_section->>'iv', 'base64'),
           ciphertext = decode(v_section->>'ciphertext', 'base64'),
           owner_signature = decode(v_section->>'signature', 'base64')
     where character_id = p_character_id
       and section = v_section->>'section';
  end loop;

  -- The grant trigger checks recipients, key versions and the campaign keys.
  for v_grant in select * from jsonb_array_elements(p_grants) loop
    insert into public.character_key_grants
      (character_id, owner_id, section, key_version, recipient_kind, recipient_id, campaign_key_version, wrapped_key)
    values (
      p_character_id,
      v_user,
      v_grant->>'section',
      v_next,
      v_grant->>'recipientKind',
      case when v_grant->>'recipientKind' = 'owner' then v_user else v_character.campaign_id end,
      (v_grant->>'campaignKeyVersion')::integer,
      decode(v_grant->>'wrappedKey', 'base64')
    );
  end loop;

  return v_next;
end;
$$;

revoke all on function public.reshare_character(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.reshare_character(uuid, jsonb, jsonb) to authenticated;

-- ------------------------------------------------------------------------------
-- 3. Approvals
-- ------------------------------------------------------------------------------
delete from public.character_approvals;

alter table public.character_approvals
  add column key_version integer not null
    constraint character_approvals_key_version_check check (key_version > 0),
  add column snapshot_iv bytea not null
    constraint character_approvals_snapshot_iv_check check (octet_length(snapshot_iv) = 12),
  add column snapshot bytea not null
    constraint character_approvals_snapshot_check check (octet_length(snapshot) in (1024, 4096, 16384, 65536, 262144)),
  add constraint character_approvals_signature_length check (octet_length(signature) = 3374);

drop trigger if exists enforce_storage_quota on public.character_approvals;
create trigger enforce_storage_quota
  after insert or update or delete on public.character_approvals
  for each row
  execute function private.enforce_storage_quota('campaign', 'campaign_id', 'sheet_hash', 'signature', 'snapshot_iv', 'snapshot');

/*
 * A DM role approves the current sheet revision of a character in their
 * campaign. The signature and the snapshot are checked by the clients; the
 * server only checks who, which revision, sizes and limits.
 */
create or replace function public.approve_character(
  p_character_id uuid,
  p_revision integer,
  p_sheet_hash bytea,
  p_signature bytea,
  p_snapshot_iv bytea,
  p_snapshot bytea
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_character public.characters;
  v_sheet public.character_sections;
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  select c.* into v_character from public.characters c where c.id = p_character_id for update;
  if not found
     or v_character.campaign_id is null
     or not private.user_has_campaign_role(v_character.campaign_id, v_user, array['owner', 'co_owner', 'dm']) then
    raise exception 'Character not found' using errcode = '42501';
  end if;
  if v_character.status <> 'complete' then
    raise exception 'Only complete characters can be approved' using errcode = '23514', detail = 'not_complete';
  end if;

  if v_character.owner_id = v_user and exists (
    select 1 from public.campaign_members m
     where m.campaign_id = v_character.campaign_id
       and m.user_id <> v_user
       and m.role in ('owner', 'co_owner', 'dm')
  ) then
    raise exception 'Another DM role has to approve this character' using errcode = '42501', detail = 'self_approval';
  end if;

  select s.* into v_sheet from public.character_sections s
   where s.character_id = p_character_id and s.section = 'sheet';
  if not found or v_sheet.revision <> p_revision or v_sheet.key_version <> v_character.key_version then
    raise exception 'The sheet changed in the meantime' using errcode = '40001', detail = 'sheet_changed';
  end if;

  if (select count(*) from public.character_approvals a
       where a.character_id = p_character_id and a.approved_at > now() - interval '1 day') >= 10 then
    raise exception 'rate_limited' using errcode = 'PT429', detail = 'character_approvals';
  end if;

  insert into public.character_approvals
    (character_id, campaign_id, approver_id, revision, key_version, sheet_hash, signature, snapshot_iv, snapshot)
  values
    (p_character_id, v_character.campaign_id, v_user, p_revision, v_character.key_version,
     p_sheet_hash, p_signature, p_snapshot_iv, p_snapshot)
  returning id into v_id;

  delete from public.character_approvals a
   where a.character_id = p_character_id
     and a.id not in (
       select k.id from public.character_approvals k
        where k.character_id = p_character_id
        order by k.approved_at desc, k.id desc
        limit 10
     );

  return v_id;
end;
$$;

revoke all on function public.approve_character(uuid, integer, bytea, bytea, bytea, bytea) from public, anon;
grant execute on function public.approve_character(uuid, integer, bytea, bytea, bytea, bytea) to authenticated;

commit;
