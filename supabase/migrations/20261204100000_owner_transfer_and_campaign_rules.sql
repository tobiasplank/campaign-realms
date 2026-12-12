-- Phase 8f: ownership transfer as its own function, campaign rules for characters.
--
-- 1. The member role 'owner' belongs to campaigns.owner_id. Users can no longer
--    grant it, take it away or delete the owner's membership through the
--    member policies (co-owners could do all three before). The only way to
--    change the owner is public.transfer_campaign_ownership.
-- 2. campaigns.character_rules holds the rules the character wizard and the
--    DM review apply in this campaign (plan section 6.5).

-- ---------------------------------------------------------------------------
-- 1. Owner membership guard
-- ---------------------------------------------------------------------------

-- Not security definer: it checks the caller's role via current_user.
create or replace function private.protect_owner_membership()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    if new.role = 'owner' then
      raise exception 'The owner role is only granted by an ownership transfer'
        using errcode = '42501', detail = 'owner_role';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if (new.role = 'owner') is distinct from (old.role = 'owner')
       or (old.role = 'owner' and new.user_id is distinct from old.user_id) then
      raise exception 'The owner role is only changed by an ownership transfer'
        using errcode = '42501', detail = 'owner_role';
    end if;
    return new;
  end if;

  -- DELETE: the owner leaves only by transferring the campaign or deleting it.
  if old.role = 'owner' then
    raise exception 'The owner can''t leave the campaign'
      using errcode = '42501', detail = 'owner_role';
  end if;
  return old;
end;
$$;

revoke all on function private.protect_owner_membership() from public, anon, authenticated;

drop trigger if exists protect_owner_membership on public.campaign_members;
create trigger protect_owner_membership
  before insert or update or delete on public.campaign_members
  for each row execute function private.protect_owner_membership();

-- ---------------------------------------------------------------------------
-- 2. Ownership transfer
-- ---------------------------------------------------------------------------

-- The new owner must already hold a DM role (co_owner or dm). They have the
-- DM key (or get it from the next DM to open the workspace), so the campaign
-- never ends up with an owner who can't read its DM content.
--
-- The previous owner keeps the membership with p_previous_role. Losing the DM
-- role fires the existing triggers: their DM key grants are deleted
-- (revoke_dm_keys_on_role_change) and the DM key is marked for rotation
-- (require_key_rotation). The owned-campaigns limit of the new owner is
-- checked by enforce_owned_limit (detail owned_campaigns_transfer).
create or replace function public.transfer_campaign_ownership(
  p_campaign_id uuid,
  p_new_owner_id uuid,
  p_previous_role text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_owner uuid;
  v_target_role text;
begin
  if v_caller is null then
    raise exception 'Not signed in' using errcode = '42501', detail = 'forbidden';
  end if;
  if p_previous_role is null or p_previous_role not in ('co_owner', 'dm', 'player', 'guest') then
    raise exception 'Invalid role for the previous owner' using errcode = '23514', detail = 'invalid_role';
  end if;

  -- Serializes concurrent transfers and role changes of this campaign.
  select c.owner_id into v_owner
    from public.campaigns c
   where c.id = p_campaign_id
     for update;

  if v_owner is null or v_owner <> v_caller then
    raise exception 'Only the owner can transfer the campaign' using errcode = '42501', detail = 'forbidden';
  end if;
  if p_new_owner_id is null or p_new_owner_id = v_caller then
    raise exception 'Choose another member' using errcode = '23514', detail = 'invalid_target';
  end if;

  select m.role into v_target_role
    from public.campaign_members m
   where m.campaign_id = p_campaign_id
     and m.user_id = p_new_owner_id
     for update;

  if v_target_role is null or v_target_role not in ('co_owner', 'dm') then
    raise exception 'The new owner must be a co-owner or DM' using errcode = '23514', detail = 'invalid_target';
  end if;

  update public.campaigns
     set owner_id = p_new_owner_id,
         updated_at = now()
   where id = p_campaign_id;

  update public.campaign_members
     set role = 'owner'
   where campaign_id = p_campaign_id
     and user_id = p_new_owner_id;

  update public.campaign_members
     set role = p_previous_role
   where campaign_id = p_campaign_id
     and user_id = v_caller;

  -- Older campaigns may lack the owner's row; it is created with the chosen role.
  if not found then
    insert into public.campaign_members (campaign_id, user_id, role)
    values (p_campaign_id, v_caller, p_previous_role);
  end if;
end;
$$;

revoke all on function public.transfer_campaign_ownership(uuid, uuid, text) from public, anon;
grant execute on function public.transfer_campaign_ownership(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Campaign rules for characters
-- ---------------------------------------------------------------------------

-- Shape (all keys required, no others):
--   abilityMethods   non-empty subset of standard-array, point-buy, rolled;
--                    in a campaign, 'rolled' means rolling in the campaign's
--                    dice stream, never locally in the wizard
--   maxStartingLevel 1 to 20
--   homebrew         whether characters may use campaign content
create or replace function private.valid_character_rules(p_rules jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p_rules) = 'object'
     and (select array_agg(k order by k) from jsonb_object_keys(p_rules) k)
         = array['abilityMethods', 'homebrew', 'maxStartingLevel']
     and jsonb_typeof(p_rules -> 'abilityMethods') = 'array'
     and jsonb_array_length(p_rules -> 'abilityMethods') between 1 and 3
     and (select bool_and(jsonb_typeof(m) = 'string' and m #>> '{}' in ('standard-array', 'point-buy', 'rolled'))
                 and count(distinct m) = count(*)
            from jsonb_array_elements(p_rules -> 'abilityMethods') m)
     and jsonb_typeof(p_rules -> 'maxStartingLevel') = 'number'
     and (p_rules ->> 'maxStartingLevel') ~ '^[0-9]+$'
     and (p_rules ->> 'maxStartingLevel')::integer between 1 and 20
     and jsonb_typeof(p_rules -> 'homebrew') = 'boolean';
$$;

-- The check constraint runs with the privileges of whoever writes the row.
revoke all on function private.valid_character_rules(jsonb) from public, anon;
grant execute on function private.valid_character_rules(jsonb) to authenticated;

alter table public.campaigns
  add column if not exists character_rules jsonb not null
    default '{"abilityMethods": ["standard-array", "point-buy"], "maxStartingLevel": 1, "homebrew": true}'::jsonb;

alter table public.campaigns
  drop constraint if exists campaigns_character_rules_valid;
alter table public.campaigns
  add constraint campaigns_character_rules_valid check (private.valid_character_rules(character_rules));

comment on column public.campaigns.character_rules is
  'Rules for characters in this campaign (ability methods, starting level, homebrew). Checked by the clients, plan section 6.5.';
