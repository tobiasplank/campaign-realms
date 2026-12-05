-- =============================================================================
-- Premade characters (phase 12)
--
-- Plaintext, global templates for a quick start: a complete level 1 build
-- from SRD 5.2.1 content (CC-BY-4.0) plus a localized name, summary and
-- story. Choosing one copies it into the character wizard; the character the
-- player saves is end-to-end encrypted as usual and never refers back to the
-- template. Rows are written only by seed migrations (pnpm premade:seed),
-- never by clients.
-- =============================================================================

create table public.premade_characters (
  id         uuid primary key default private.uuid_v7(),
  slug       text not null unique
               check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 64),
  name       jsonb not null check (private.is_localized_text(name)),
  summary    jsonb not null check (private.is_localized_text(summary)),
  -- Story fields (appearance, personality, ...) as localized text
  story      jsonb not null default '{}' check (jsonb_typeof(story) = 'object'),
  -- CharacterBuild (src/lib/rules/srd521/types.ts); checked by the client parser
  build      jsonb not null check (jsonb_typeof(build) = 'object' and octet_length(build::text) <= 65536),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.premade_characters is
  'Global premade character templates from SRD content; read-only for clients (phase 12).';

create trigger set_updated_at before update on public.premade_characters
  for each row execute function private.set_updated_at();

alter table public.premade_characters enable row level security;

revoke all on public.premade_characters from anon, authenticated;
grant select on public.premade_characters to authenticated;

create policy "Authenticated users can read premade characters" on public.premade_characters
  for select to authenticated using (true);
