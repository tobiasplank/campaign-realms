-- Level advancement (plan 20261206_plan_level_up.md, section 1):
-- campaigns.character_rules gains two optional keys.
--
-- `advancement`: how characters gain levels: 'xp' (Character Advancement
-- table), 'milestone' (the DM grants levels) or 'free' (players decide).
-- Rules stored before this change have no key and count as 'milestone'.
--
-- `playerAdvancement`: what players may do themselves: 'none' (only the
-- DM), 'propose' (the DM confirms) or 'trusted' (XP count at once; only
-- with 'xp').

create or replace function private.valid_character_rules(p_rules jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p_rules) = 'object'
     and (select array_agg(k order by k) from jsonb_object_keys(p_rules) k
           where k not in ('multiclass', 'advancement', 'playerAdvancement'))
         = array['abilityMethods', 'homebrew', 'maxStartingLevel']
     and (not p_rules ? 'multiclass' or jsonb_typeof(p_rules -> 'multiclass') = 'boolean')
     and (not p_rules ? 'advancement'
          or (jsonb_typeof(p_rules -> 'advancement') = 'string'
              and p_rules ->> 'advancement' in ('xp', 'milestone', 'free')))
     and (not p_rules ? 'playerAdvancement'
          or (jsonb_typeof(p_rules -> 'playerAdvancement') = 'string'
              and p_rules ->> 'playerAdvancement' in ('none', 'propose', 'trusted')))
     -- Missing keys compare as null; coalesce keeps the result true or false
     and (coalesce(p_rules ->> 'playerAdvancement', 'none') <> 'trusted'
          or coalesce(p_rules ->> 'advancement', 'milestone') = 'xp')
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
