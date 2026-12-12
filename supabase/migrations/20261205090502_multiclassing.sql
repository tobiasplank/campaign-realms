-- Phase 14: multiclassing data for the SRD 5.2.1 classes.
--
-- `data.multiclass`: what each class grants when it is not the first class
-- ("As a Multiclass Character"), `data.spellcasting.progression`: how its
-- levels count toward the Multiclass Spellcaster table. Generated from
-- src/data/srd/5.2.1/classes.json (pnpm srd:build); a later full seed writes
-- the same values.
--
-- campaigns.character_rules gains the optional flag `multiclass` (default
-- off, plan section 10.6).

update public.classes c
   set data = jsonb_set(
         c.data || jsonb_build_object('multiclass', v.multiclass),
         '{spellcasting}',
         case when v.progression is null then coalesce(c.data -> 'spellcasting', 'null'::jsonb)
              else (c.data -> 'spellcasting') || jsonb_build_object('progression', v.progression) end,
         c.data ? 'spellcasting')
  from (values
    ('barbarian', '{"armor":["shield"],"weapons":["martial"],"tools":{"fixed":[],"choices":[]}}'::jsonb, null::text),
    ('bard', '{"armor":["light"],"weapons":[],"tools":{"fixed":[],"choices":[{"count":1,"groups":["musical-instrument"]}]},"skills":{"count":1}}'::jsonb, 'full'),
    ('cleric', '{"armor":["light","medium","shield"],"weapons":[],"tools":{"fixed":[],"choices":[]}}'::jsonb, 'full'),
    ('druid', '{"armor":["light","shield"],"weapons":[],"tools":{"fixed":[],"choices":[]}}'::jsonb, 'full'),
    ('fighter', '{"armor":["light","medium","shield"],"weapons":["martial"],"tools":{"fixed":[],"choices":[]}}'::jsonb, null::text),
    ('monk', '{"armor":[],"weapons":[],"tools":{"fixed":[],"choices":[]}}'::jsonb, null::text),
    ('paladin', '{"armor":["light","medium","shield"],"weapons":["martial"],"tools":{"fixed":[],"choices":[]}}'::jsonb, 'half'),
    ('ranger', '{"armor":["light","medium","shield"],"weapons":["martial"],"tools":{"fixed":[],"choices":[]},"skills":{"count":1,"from":["animal-handling","athletics","insight","investigation","nature","perception","stealth","survival"]}}'::jsonb, 'half'),
    ('rogue', '{"armor":["light"],"weapons":[],"tools":{"fixed":["thieves-tools"],"choices":[]},"skills":{"count":1,"from":["acrobatics","athletics","deception","insight","intimidation","investigation","perception","persuasion","sleight-of-hand","stealth"]}}'::jsonb, null::text),
    ('sorcerer', '{"armor":[],"weapons":[],"tools":{"fixed":[],"choices":[]}}'::jsonb, 'full'),
    ('warlock', '{"armor":["light"],"weapons":[],"tools":{"fixed":[],"choices":[]}}'::jsonb, null::text),
    ('wizard', '{"armor":[],"weapons":[],"tools":{"fixed":[],"choices":[]}}'::jsonb, 'full')
  ) as v(slug, multiclass, progression)
 where c.ruleset = 'srd-5.2.1' and c.slug = v.slug;

-- Character rules: `multiclass` is optional (missing means off), so stored
-- rules stay valid.
create or replace function private.valid_character_rules(p_rules jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p_rules) = 'object'
     and (select array_agg(k order by k) from jsonb_object_keys(p_rules) k where k <> 'multiclass')
         = array['abilityMethods', 'homebrew', 'maxStartingLevel']
     and (not p_rules ? 'multiclass' or jsonb_typeof(p_rules -> 'multiclass') = 'boolean')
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
