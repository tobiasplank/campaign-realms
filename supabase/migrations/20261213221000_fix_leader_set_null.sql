-- Fix: deleting a character who leads a party (or a campaign with such a
-- party) failed. The foreign key `leader_character_id ... on delete set null`
-- clears only the leader, while the table check wants `leader_source` and
-- `leader_since` cleared with it. The BEFORE trigger of the table now clears
-- them whenever the leader becomes null (also for the cascade).

create or replace function private.drop_stale_deputy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'campaign_party_settings' then
    if new.leader_character_id is null then
      new.leader_source := null;
      new.leader_since := null;
    end if;
    if new.deputy_character_id is not null and new.deputy_character_id = new.leader_character_id then
      new.deputy_character_id := null;
    end if;
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if new.status = 'active' then
      return new;
    end if;
  end if;
  update public.campaign_party_settings s
     set deputy_character_id = null, updated_at = now()
   where s.party_id = old.party_id and s.deputy_character_id = old.character_id;
  return null;
end;
$$;

revoke all on function private.drop_stale_deputy() from public;
