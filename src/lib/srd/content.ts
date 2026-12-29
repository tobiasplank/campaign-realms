/**
 * Rules content: shared types and parse functions.
 *
 * - Global SRD content lives in plaintext, read-only tables (classes,
 *   subclasses, species, backgrounds, feats, spells, items, languages,
 *   monsters). See supabase/migrations/*_srd_content_tables.sql.
 * - Campaign content (homebrew) uses the same kinds and the same `data`
 *   format, but lives encrypted in campaign tables.
 * - Characters point to content with references: `srd:<kind>:<slug>` or
 *   `campaign:<content_id>@<revision>`. SRD references use slugs, not ids,
 *   because seeded ids differ between environments.
 *
 * Database columns are narrowed here instead of with `as` casts. The checks
 * mirror the database constraints, so a row that passes the database also
 * passes here; anything else is rejected (null) rather than guessed.
 *
 * The mechanics in `data` are described per kind in schema.ts
 * (`validateContentData`); this module only guarantees that `data` is a JSON
 * object.
 */
import type { Json, Tables } from '../../types/supabase.generated';

/** Ruleset of the bundled SRD 5.2.1 content */
export const SRD_RULESET = 'srd-5.2.1';

/** Content kinds shared by SRD tables and campaign content */
export const CONTENT_KINDS = [
  'class',
  'subclass',
  'species',
  'background',
  'feat',
  'spell',
  'item',
  'language',
  'monster',
] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number];

/** SRD table of each content kind */
export const SRD_TABLE_BY_KIND = {
  class: 'classes',
  subclass: 'subclasses',
  species: 'species',
  background: 'backgrounds',
  feat: 'feats',
  spell: 'spells',
  item: 'items',
  language: 'languages',
  monster: 'monsters',
} as const satisfies Record<ContentKind, string>;
export type SrdContentTable = (typeof SRD_TABLE_BY_KIND)[ContentKind];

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

export const toContentKind = (value: unknown): ContentKind | null => (includes(CONTENT_KINDS, value) ? value : null);
export const toSpellSchool = (value: unknown): SpellSchool | null => (includes(SPELL_SCHOOLS, value) ? value : null);
export const toFeatCategory = (value: unknown): FeatCategory | null => (includes(FEAT_CATEGORIES, value) ? value : null);
export const toItemCategory = (value: unknown): ItemCategory | null => (includes(ITEM_CATEGORIES, value) ? value : null);

// ---------------------------------------------------------------------------
// Localized text
// ---------------------------------------------------------------------------

/**
 * Text per two-letter language code with at least one language. Campaign
 * content may exist in any language (a German DM may never write English).
 */
export type LocalizedText = { readonly [lang: string]: string };

/** SRD text: English (the source language) is always present. */
export type SrdLocalizedText = LocalizedText & { readonly en: string };

const LANGUAGE_CODE = /^[a-z]{2}$/;
/** Upper bound of languages per text, so malformed input cannot grow unbounded */
const MAX_LANGUAGES = 16;

function isJsonObject(value: unknown): value is { [key: string]: unknown } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** True for a JSON value as PostgREST returns it (rows read without generated column types) */
export function isJson(value: unknown): value is Json {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJson);
  return isJsonObject(value) && Object.values(value).every(isJson);
}

export const isSrdData = (value: unknown): value is SrdData => isJsonObject(value) && Object.values(value).every(isJson);

/** Localized text with at least one language; null if malformed. */
export function parseLocalizedText(value: unknown): LocalizedText | null {
  if (!isJsonObject(value)) return null;
  const entries = Object.entries(value);
  if (entries.length === 0 || entries.length > MAX_LANGUAGES) return null;
  const text: Record<string, string> = {};
  for (const [lang, entry] of entries) {
    if (!LANGUAGE_CODE.test(lang) || typeof entry !== 'string') return null;
    text[lang] = entry;
  }
  return text;
}

/** Same rule as private.is_localized_text in the database: English required. */
export function parseSrdLocalizedText(value: unknown): SrdLocalizedText | null {
  const text = parseLocalizedText(value);
  return text && typeof text.en === 'string' ? (text as SrdLocalizedText) : null;
}

/**
 * Picks the text to display: the user's language first, then the given
 * fallbacks (usually the campaign languages), then English, then any other
 * language. Empty entries count as missing.
 */
export function localize(text: LocalizedText, locale: string, fallbacks: readonly string[] = []): string {
  for (const lang of [locale, ...fallbacks, 'en']) {
    const entry = Object.hasOwn(text, lang) ? text[lang] : undefined;
    if (entry) return entry;
  }
  return Object.values(text).find(Boolean) ?? '';
}

// ---------------------------------------------------------------------------
// References
// ---------------------------------------------------------------------------

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const isSlug = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 64 && SLUG.test(value);

export type ContentRef =
  | { source: 'srd'; kind: ContentKind; slug: string }
  | { source: 'campaign'; contentId: string; revision: number };

/** `srd:spell:fire-bolt` */
export const srdRef = (kind: ContentKind, slug: string): string => `srd:${kind}:${slug}`;

/** `campaign:<content_id>@<revision>` */
export const campaignRef = (contentId: string, revision: number): string => `campaign:${contentId}@${revision}`;

const BARE_CAMPAIGN_REF = /^campaign:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * Shops and inventories may hold campaign items without a revision, as the
 * assistant wrote them until 2026-12-29. Readers of those lines name the
 * first one, which leads to the current entry like every older revision.
 */
export const withRevision = (ref: string): string => (BARE_CAMPAIGN_REF.test(ref) ? `${ref.toLowerCase()}@1` : ref);

/** A reference without the revision of campaign content: equal for everything that names the same thing */
export const contentKey = (ref: string): string => (ref.startsWith('campaign:') ? ref.split('@')[0] : ref);

export function parseContentRef(value: unknown): ContentRef | null {
  if (typeof value !== 'string' || value.length > 128) return null;
  const [source, ...rest] = value.split(':');
  if (source === 'srd' && rest.length === 2) {
    const kind = toContentKind(rest[0]);
    return kind && isSlug(rest[1]) ? { source, kind, slug: rest[1] } : null;
  }
  if (source === 'campaign' && rest.length === 1) {
    const [contentId, revisionText] = rest[0].split('@');
    const revision = Number(revisionText);
    const valid = UUID.test(contentId ?? '') && /^[1-9][0-9]{0,8}$/.test(revisionText ?? '');
    return valid ? { source, contentId, revision } : null;
  }
  return null;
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
  name: SrdLocalizedText;
  description: SrdLocalizedText;
  data: SrdData;
}

/** Narrows the shared columns of any SRD content row (id, ruleset, slug, name, description, data); null if malformed. */
export function parseSrdEntry(row: unknown): SrdEntry | null {
  if (!isJsonObject(row)) return null;
  const { id, ruleset, slug, data } = row;
  if (typeof id !== 'string' || typeof ruleset !== 'string' || typeof slug !== 'string') return null;
  const name = parseSrdLocalizedText(row.name);
  const description = parseSrdLocalizedText(row.description);
  if (!name || !description || !isSrdData(data)) return null;
  return { id, ruleset, slug, name, description, data };
}

export interface SrdSubclass extends SrdEntry {
  classId: string;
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
