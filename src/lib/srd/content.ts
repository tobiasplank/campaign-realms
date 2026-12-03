/**
 * Global SRD content: shared types and parse functions for the plaintext,
 * read-only tables (classes, subclasses, species, backgrounds, feats, spells,
 * items, languages, monsters). See supabase/migrations/*_srd_content_tables.sql.
 *
 * Database columns are narrowed here instead of with `as` casts. The checks
 * mirror the database constraints, so a row that passes the database also
 * passes here; anything else is rejected (null) rather than guessed.
 *
 * The mechanics in `data` are described per table by the schemas of the rules
 * engine (src/lib/rules/srd521/, phase 4); this module only guarantees that
 * `data` is a JSON object.
 */
import type { Json, Tables } from '../../types/supabase.generated';

/** Ruleset of the bundled SRD 5.2.1 content */
export const SRD_RULESET = 'srd-5.2.1';

export const SRD_CONTENT_TABLES = [
  'classes',
  'subclasses',
  'species',
  'backgrounds',
  'feats',
  'spells',
  'items',
  'languages',
  'monsters',
] as const;
export type SrdContentTable = (typeof SRD_CONTENT_TABLES)[number];

export const SPELL_SCHOOLS = [
  'abjuration',
  'conjuration',
  'divination',
  'enchantment',
  'evocation',
  'illusion',
  'necromancy',
  'transmutation',
] as const;
export type SpellSchool = (typeof SPELL_SCHOOLS)[number];

export const FEAT_CATEGORIES = ['origin', 'general', 'fighting_style', 'epic_boon'] as const;
export type FeatCategory = (typeof FEAT_CATEGORIES)[number];

export const ITEM_CATEGORIES = ['weapon', 'armor', 'tool', 'gear', 'mount', 'vehicle', 'magic_item'] as const;
export type ItemCategory = (typeof ITEM_CATEGORIES)[number];

function includes<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value);
}

export const toSpellSchool = (value: unknown): SpellSchool | null => (includes(SPELL_SCHOOLS, value) ? value : null);
export const toFeatCategory = (value: unknown): FeatCategory | null => (includes(FEAT_CATEGORIES, value) ? value : null);
export const toItemCategory = (value: unknown): ItemCategory | null => (includes(ITEM_CATEGORIES, value) ? value : null);

// ---------------------------------------------------------------------------
// Localized text
// ---------------------------------------------------------------------------

/** Text per two-letter language code; English (the SRD source) is always present. */
export type LocalizedText = { en: string } & { readonly [lang: string]: string };

const LANGUAGE_CODE = /^[a-z]{2}$/;

function isJsonObject(value: Json | undefined): value is { [key: string]: Json | undefined } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Same rule as private.is_localized_text in the database. */
export function parseLocalizedText(value: Json | undefined): LocalizedText | null {
  if (!isJsonObject(value) || typeof value.en !== 'string') return null;
  const text: Record<string, string> = {};
  for (const [lang, entry] of Object.entries(value)) {
    if (!LANGUAGE_CODE.test(lang) || typeof entry !== 'string') return null;
    text[lang] = entry;
  }
  return text as LocalizedText;
}

/**
 * Picks the text to display: the user's language first, then the given
 * fallbacks (usually the campaign languages), then English, then any other
 * language. Empty entries count as missing.
 */
export function localize(text: LocalizedText, locale: string, fallbacks: readonly string[] = []): string {
  for (const lang of [locale, ...fallbacks, 'en']) {
    const entry = text[lang];
    if (entry) return entry;
  }
  return Object.values(text).find(Boolean) ?? '';
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

export type SrdData = { [key: string]: Json | undefined };

/** Columns every SRD content table shares, already narrowed */
export interface SrdEntry {
  id: string;
  ruleset: string;
  slug: string;
  name: LocalizedText;
  description: LocalizedText;
  data: SrdData;
}

type SharedRow = Pick<Tables<'classes'>, 'id' | 'ruleset' | 'slug' | 'name' | 'description' | 'data'>;

/** Narrows the shared columns of any SRD content row; null if malformed. */
export function parseSrdEntry(row: SharedRow): SrdEntry | null {
  const name = parseLocalizedText(row.name);
  const description = parseLocalizedText(row.description);
  if (!name || !description || !isJsonObject(row.data)) return null;
  return { id: row.id, ruleset: row.ruleset, slug: row.slug, name, description, data: row.data };
}

export interface SrdSubclass extends SrdEntry {
  classId: string;
}

export function parseSrdSubclass(row: Tables<'subclasses'>): SrdSubclass | null {
  const entry = parseSrdEntry(row);
  return entry && { ...entry, classId: row.class_id };
}

export interface SrdFeat extends SrdEntry {
  category: FeatCategory;
}

export function parseSrdFeat(row: Tables<'feats'>): SrdFeat | null {
  const entry = parseSrdEntry(row);
  const category = toFeatCategory(row.category);
  return entry && category ? { ...entry, category } : null;
}

export interface SrdSpell extends SrdEntry {
  level: number;
  school: SpellSchool;
}

export function parseSrdSpell(row: Tables<'spells'>): SrdSpell | null {
  const entry = parseSrdEntry(row);
  const school = toSpellSchool(row.school);
  const validLevel = Number.isInteger(row.level) && row.level >= 0 && row.level <= 9;
  return entry && school && validLevel ? { ...entry, level: row.level, school } : null;
}

export interface SrdItem extends SrdEntry {
  category: ItemCategory;
}

export function parseSrdItem(row: Tables<'items'>): SrdItem | null {
  const entry = parseSrdEntry(row);
  const category = toItemCategory(row.category);
  return entry && category ? { ...entry, category } : null;
}

export interface SrdMonster extends SrdEntry {
  challengeRating: number;
}

export function parseSrdMonster(row: Tables<'monsters'>): SrdMonster | null {
  const entry = parseSrdEntry(row);
  // numeric columns may arrive as strings depending on the client
  const challengeRating = Number(row.challenge_rating);
  const valid = Number.isFinite(challengeRating) && challengeRating >= 0 && challengeRating <= 30;
  return entry && valid ? { ...entry, challengeRating } : null;
}

/** Parses a list of rows and drops malformed ones. */
export function parseRows<TRow, TEntry>(rows: readonly TRow[] | null | undefined, parse: (row: TRow) => TEntry | null): TEntry[] {
  const entries: TEntry[] = [];
  for (const row of rows ?? []) {
    const entry = parse(row);
    if (entry) entries.push(entry);
  }
  return entries;
}
