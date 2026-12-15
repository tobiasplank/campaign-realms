-- Free entry of ability scores as a campaign rule (method 'manual', see
-- ABILITY_METHODS in src/lib/rules/srd521/types.ts and DEFAULT_CHARACTER_RULES
-- in src/lib/campaign/rules.ts): the rules check accepted only three methods,
-- so saving campaign settings with 'manual' and creating a campaign with the
-- default rules failed. Same function, with the fourth method.

create or replace function private.valid_character_rules(p_rules jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p_rules) = 'object'
     and (select array_agg(k order by k) from jsonb_object_keys(p_rules) k
           where k not in ('multiclass', 'advancement', 'playerAdvancement', 'freeTextItems'))
         = array['abilityMethods', 'homebrew', 'maxStartingLevel']
     and (not p_rules ? 'multiclass' or jsonb_typeof(p_rules -> 'multiclass') = 'boolean')
     and (not p_rules ? 'advancement'
          or (jsonb_typeof(p_rules -> 'advancement') = 'string'
              and p_rules ->> 'advancement' in ('xp', 'milestone', 'free')))
     and (not p_rules ? 'playerAdvancement'
          or (jsonb_typeof(p_rules -> 'playerAdvancement') = 'string'
              and p_rules ->> 'playerAdvancement' in ('none', 'propose', 'trusted')))
     and (not p_rules ? 'freeTextItems'
          or (jsonb_typeof(p_rules -> 'freeTextItems') = 'string'
              and p_rules ->> 'freeTextItems' in ('dm', 'everyone')))
     -- Missing keys compare as null; coalesce keeps the result true or false
     and (coalesce(p_rules ->> 'playerAdvancement', 'none') <> 'trusted'
          or coalesce(p_rules ->> 'advancement', 'milestone') = 'xp')
     and jsonb_typeof(p_rules -> 'abilityMethods') = 'array'
     and jsonb_array_length(p_rules -> 'abilityMethods') between 1 and 4
     and (select bool_and(jsonb_typeof(m) = 'string' and m #>> '{}' in ('standard-array', 'point-buy', 'rolled', 'manual'))
                 and count(distinct m) = count(*)
            from jsonb_array_elements(p_rules -> 'abilityMethods') m)
     and jsonb_typeof(p_rules -> 'maxStartingLevel') = 'number'
     and (p_rules ->> 'maxStartingLevel') ~ '^[0-9]+$'
     and (p_rules ->> 'maxStartingLevel')::integer between 1 and 20
     and jsonb_typeof(p_rules -> 'homebrew') = 'boolean';
$$;
