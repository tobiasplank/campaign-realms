-- =============================================================================
-- Global SRD content tables (SRD 5.2.1, CC-BY-4.0)
--
-- Plaintext, read-only rules content shared by every campaign. Campaigns never
-- copy these rows; homebrew and overrides live encrypted in campaign tables
-- (see documentation/20261203_plan_character_creation_wizard.md, sections 4
-- and 7). Rows are written only by seed migrations, never by clients.
--
-- Shared columns:
--   ruleset      source document, e.g. 'srd-5.2.1'
--   slug         stable key within a ruleset, e.g. 'fighter'
--   name         localized text {"en": "...", "de": "..."}
--   description  localized rules text
--   data         language-independent mechanics, described per table by the
--                TypeScript schemas in src/lib/srd/
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------

-- Localized text: an object of two-letter language codes to strings with at
-- least an English entry (the SRD source language).
create or replace function private.is_localized_text(p_value jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  -- case instead of and: Postgres does not guarantee evaluation order, and
  -- jsonb_each fails on non-objects. Never returns NULL, which would pass a
  -- check constraint.
  select case
    when p_value is null or jsonb_typeof(p_value) <> 'object' then false
    when jsonb_typeof(p_value -> 'en') is distinct from 'string' then false
    else not exists (
      select 1
      from jsonb_each(p_value) as entry
      where entry.key !~ '^[a-z]{2}$'
         or jsonb_typeof(entry.value) <> 'string'
    )
  end;
$$;

comment on function private.is_localized_text(jsonb) is
  'True for {"en": "...", "<lang>": "..."} objects with string values and an English entry.';

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------

create table public.classes (
  id          uuid primary key default private.uuid_v7(),
  ruleset     text not null default 'srd-5.2.1',
  slug        text not null,
  name        jsonb not null,
  description jsonb not null default '{"en": ""}',
  data        jsonb not null default '{}',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.subclasses (
  id          uuid primary key default private.uuid_v7(),
  ruleset     text not null default 'srd-5.2.1',
  slug        text not null,
  class_id    uuid not null references public.classes (id) on delete cascade,
  name        jsonb not null,
  description jsonb not null default '{"en": ""}',
  data        jsonb not null default '{}',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.species (
  id          uuid primary key default private.uuid_v7(),
  ruleset     text not null default 'srd-5.2.1',
  slug        text not null,
  name        jsonb not null,
  description jsonb not null default '{"en": ""}',
  data        jsonb not null default '{}',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.backgrounds (
  id          uuid primary key default private.uuid_v7(),
  ruleset     text not null default 'srd-5.2.1',
  slug        text not null,
  name        jsonb not null,
  description jsonb not null default '{"en": ""}',
  data        jsonb not null default '{}',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.feats (
  id          uuid primary key default private.uuid_v7(),
  ruleset     text not null default 'srd-5.2.1',
  slug        text not null,
  category    text not null check (category in ('origin', 'general', 'fighting_style', 'epic_boon')),
  name        jsonb not null,
  description jsonb not null default '{"en": ""}',
  data        jsonb not null default '{}',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.spells (
  id          uuid primary key default private.uuid_v7(),
  ruleset     text not null default 'srd-5.2.1',
  slug        text not null,
  level       smallint not null check (level between 0 and 9),
  school      text not null check (school in (
                'abjuration', 'conjuration', 'divination', 'enchantment',
                'evocation', 'illusion', 'necromancy', 'transmutation'
              )),
  name        jsonb not null,
  description jsonb not null default '{"en": ""}',
  data        jsonb not null default '{}',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Spell lists: which class may learn which spell.
create table public.class_spells (
  class_id uuid not null references public.classes (id) on delete cascade,
  spell_id uuid not null references public.spells (id) on delete cascade,
  primary key (class_id, spell_id)
);

create table public.items (
  id          uuid primary key default private.uuid_v7(),
  ruleset     text not null default 'srd-5.2.1',
  slug        text not null,
  category    text not null check (category in (
                'weapon', 'armor', 'tool', 'gear', 'mount', 'vehicle', 'magic_item'
              )),
  name        jsonb not null,
  description jsonb not null default '{"en": ""}',
  data        jsonb not null default '{}',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.languages (
  id          uuid primary key default private.uuid_v7(),
  ruleset     text not null default 'srd-5.2.1',
  slug        text not null,
  name        jsonb not null,
  description jsonb not null default '{"en": ""}',
  data        jsonb not null default '{}',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.monsters (
  id               uuid primary key default private.uuid_v7(),
  ruleset          text not null default 'srd-5.2.1',
  slug             text not null,
  challenge_rating numeric(5, 3) not null check (challenge_rating between 0 and 30),
  name             jsonb not null,
  description      jsonb not null default '{"en": ""}',
  data             jsonb not null default '{}',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Shared constraints, triggers, privileges and RLS
-- -----------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'classes', 'subclasses', 'species', 'backgrounds', 'feats',
    'spells', 'items', 'languages', 'monsters'
  ]
  loop
    execute format(
      'alter table public.%1$I
         add constraint %1$s_ruleset_format check (ruleset ~ ''^[a-z0-9]+(-[a-z0-9.]+)*$''),
         add constraint %1$s_slug_format check (slug ~ ''^[a-z0-9]+(-[a-z0-9]+)*$'' and length(slug) <= 64),
         add constraint %1$s_name_localized check (private.is_localized_text(name)),
         add constraint %1$s_description_localized check (private.is_localized_text(description)),
         add constraint %1$s_data_object check (jsonb_typeof(data) = ''object''),
         add constraint %1$s_ruleset_slug_key unique (ruleset, slug)',
      t
    );

    execute format(
      'create trigger set_updated_at before update on public.%I
         for each row execute function private.set_updated_at()',
      t
    );

    -- Read-only for signed-in users; writes happen through migrations only.
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format(
      'create policy "Authenticated users can read SRD content" on public.%I
         for select to authenticated using (true)',
      t
    );
  end loop;
end;
$$;

alter table public.class_spells enable row level security;
revoke all on public.class_spells from anon, authenticated;
grant select on public.class_spells to authenticated;
create policy "Authenticated users can read SRD spell lists" on public.class_spells
  for select to authenticated using (true);

-- -----------------------------------------------------------------------------
-- Indexes (unique (ruleset, slug) already indexes slug lookups)
-- -----------------------------------------------------------------------------

create index subclasses_class_id_idx on public.subclasses (class_id);
create index class_spells_spell_id_idx on public.class_spells (spell_id);
create index spells_ruleset_level_idx on public.spells (ruleset, level);
create index items_ruleset_category_idx on public.items (ruleset, category);
create index feats_ruleset_category_idx on public.feats (ruleset, category);
create index monsters_ruleset_cr_idx on public.monsters (ruleset, challenge_rating);

comment on table public.classes is 'Global SRD classes (CC-BY-4.0). Read-only, seeded by migrations.';
comment on table public.subclasses is 'Global SRD subclasses (CC-BY-4.0). Read-only, seeded by migrations.';
comment on table public.species is 'Global SRD species (CC-BY-4.0). Read-only, seeded by migrations.';
comment on table public.backgrounds is 'Global SRD backgrounds (CC-BY-4.0). Read-only, seeded by migrations.';
comment on table public.feats is 'Global SRD feats (CC-BY-4.0). Read-only, seeded by migrations.';
comment on table public.spells is 'Global SRD spells (CC-BY-4.0). Read-only, seeded by migrations.';
comment on table public.class_spells is 'Global SRD spell lists per class. Read-only, seeded by migrations.';
comment on table public.items is 'Global SRD equipment and magic items (CC-BY-4.0). Read-only, seeded by migrations.';
comment on table public.languages is 'Global SRD languages (CC-BY-4.0). Read-only, seeded by migrations.';
comment on table public.monsters is 'Global SRD monsters (CC-BY-4.0). Read-only, seeded by migrations.';
