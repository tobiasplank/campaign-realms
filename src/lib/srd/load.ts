/**
 * Loads the global SRD content the character wizard needs from the
 * read-only SRD tables (server side) and hands it to the browser as
 * `ContentSource` entries for `createRulesContent`.
 *
 * Only one language per text is sent (the user's, English as fallback). Rows that fail the narrowing in content.ts are
 * dropped here; `createRulesContent` validates the `data` of the rest.
 *
 * Admin changes in `srd_overrides` are merged into every read (phase I1).
 */
import type { createSupabaseServerClient } from '../supabase';
import type { ContentSource } from '../rules/srd521/content';
import { isSlug, parseRows, parseSrdEntry, parseSrdLocalizedText, SRD_RULESET, type ContentKind, type LocalizedText, type SrdEntry } from './content';
import type { Json } from '../../types/supabase.generated';
import type { SrdIndexEntry, SrdLibraryKind } from '../campaignContent/resolve';
import { applySrdOverride, mergeLocalizedText, overrideChangesEntry, overriddenFacts, overrideKey, parseSrdOverride, type SrdOverride } from './overrides';

type ServerClient = ReturnType<typeof createSupabaseServerClient>;

/** Admin overrides of these kinds by `<kind>:<slug>`; empty when they can't be read (the SRD original is shown) */
export async function loadSrdOverrides(supabase: ServerClient, kinds?: readonly ContentKind[]): Promise<Map<string, SrdOverride>> {
  let query = supabase.from('srd_overrides').select('kind, slug, name, description, data, image, revision, updated_at').eq('ruleset', SRD_RULESET);
  if (kinds) query = query.in('kind', [...kinds]);
  const { data, error } = await query;
  const overrides = new Map<string, SrdOverride>();
  if (error) {
    console.error('[srd] Loading the overrides failed:', error.code, error.message);
    return overrides;
  }
  for (const row of data ?? []) {
    const override = parseSrdOverride(row);
    if (override) overrides.set(overrideKey(override.kind, override.slug), override);
  }
  return overrides;
}

/** Kinds the wizard needs */
const WIZARD_TABLES = [
  ['class', 'classes'],
  ['subclass', 'subclasses'],
  ['spell', 'spells'],
  ['species', 'species'],
  ['background', 'backgrounds'],
  ['feat', 'feats'],
  ['item', 'items'],
  ['language', 'languages'],
] as const satisfies readonly (readonly [ContentKind, string])[];

/**
 * Keeps one language per localized text, recursively: the first of
 * `languages` the text has (the user's language, then the fallback). With
 * spells this roughly halves the payload for non-English users.
 */
export function pickLanguages(value: unknown, languages: readonly string[]): unknown {
  if (Array.isArray(value)) return value.map((item) => pickLanguages(item, languages));
  if (typeof value !== 'object' || value === null) return value;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  const isLocalized = keys.length > 0 && keys.includes('en') && keys.every((key) => /^[a-z]{2}$/.test(key) && typeof record[key] === 'string');
  if (isLocalized) {
    const language = languages.find((candidate) => typeof record[candidate] === 'string' && record[candidate] !== '');
    return language ? { [language]: record[language] } : record;
  }
  return Object.fromEntries(keys.map((key) => [key, pickLanguages(record[key], languages)]));
}

export async function loadWizardContent(supabase: ServerClient, locale: string, kinds?: readonly string[]): Promise<ContentSource[]> {
  const languages = locale === 'en' ? ['en'] : [locale, 'en'];
  const tables = WIZARD_TABLES.filter(([kind]) => !kinds || kinds.includes(kind));
  const overrides = await loadSrdOverrides(supabase, tables.map(([kind]) => kind));
  const results = await Promise.all(
    tables.map(async ([kind, table]) => {
      const columns = table === 'feats' || table === 'items' ? 'id, ruleset, slug, name, description, data, category' : 'id, ruleset, slug, name, description, data';
      const { data, error } = await supabase.from(table).select(columns).eq('ruleset', SRD_RULESET).order('slug');
      if (error) {
        console.error(`[srd] Loading ${table} failed:`, error.message);
        return [];
      }
      const rows = (data ?? []) as unknown as (Parameters<typeof parseSrdEntry>[0] & { category?: string })[];
      return parseRows(rows, (row) => {
        const parsed: SrdEntry | null = parseSrdEntry(row);
        if (!parsed) return null;
        const entry = applySrdOverride(parsed, overrides.get(overrideKey(kind, parsed.slug)));
        const source: ContentSource = {
          kind,
          slug: parsed.slug,
          name: pickLanguages(entry.name, languages) as LocalizedText,
          description: pickLanguages(entry.description, languages) as LocalizedText,
          data: pickLanguages(entry.data, languages),
          ...(row.category ? { category: row.category } : {}),
          ...(entry.modified ? { modified: true as const } : {}),
        };
        return source;
      });
    }),
  );
  return results.flat();
}

/** Columns of each SRD table the content list needs, beyond slug and name */
const INDEX_TABLES = [
  ['class', 'classes', ''],
  ['subclass', 'subclasses', ''],
  ['species', 'species', ''],
  ['background', 'backgrounds', ''],
  ['feat', 'feats', ', category'],
  ['spell', 'spells', ', level, school'],
  ['item', 'items', ', category'],
  ['monster', 'monsters', ', challenge_rating'],
] as const satisfies readonly (readonly [SrdLibraryKind, string, string])[];

interface IndexRow {
  slug: string;
  name: Json;
  category?: string;
  level?: number;
  school?: string;
  challenge_rating?: number | string;
}

/**
 * Names and list facts of all SRD entries a campaign can remove or
 * override (the DM content area). Names keep the user's language and English.
 */
export async function loadSrdIndex(supabase: ServerClient, locale: string, kinds?: readonly string[]): Promise<SrdIndexEntry[]> {
  const languages = locale === 'en' ? ['en'] : [locale, 'en'];
  const tables = INDEX_TABLES.filter(([kind]) => !kinds || kinds.includes(kind));
  const overrides = await loadSrdOverrides(supabase, tables.map(([kind]) => kind));
  const results = await Promise.all(
    tables.map(async ([kind, table, extra]) => {
      const { data, error } = await supabase.from(table).select(`slug, name${extra}`).eq('ruleset', SRD_RULESET).order('slug');
      if (error) {
        console.error(`[srd] Loading the ${table} index failed:`, error.message);
        return [];
      }
      return ((data ?? []) as unknown as IndexRow[]).flatMap((row): SrdIndexEntry[] => {
        const original = parseSrdLocalizedText(row.name);
        if (!original || !isSlug(row.slug)) return [];
        const override = overrides.get(overrideKey(kind, row.slug));
        const name = mergeLocalizedText(original, override?.name ?? null);
        const facts: SrdIndexEntry['facts'] = {};
        if (row.category) facts.category = row.category;
        if (typeof row.level === 'number') facts.level = row.level;
        if (row.school) facts.school = row.school;
        if (row.challenge_rating !== undefined) facts.challengeRating = Number(row.challenge_rating);
        const picked = Object.fromEntries(languages.filter((lang) => name[lang]).map((lang) => [lang, name[lang]])) as LocalizedText;
        return [{ kind, slug: row.slug, name: { ...picked, en: name.en }, facts: overriddenFacts(facts, override?.data), ...(overrideChangesEntry(override) ? { modified: true as const } : {}) }];
      });
    }),
  );
  return results.flat();
}

/** An SRD entry by slug and name, for choices (languages of stat blocks, phase F7) */
export interface SrdName {
  slug: string;
  name: LocalizedText;
}

/** Slugs and names of the SRD languages, in the user's language with English */
export async function loadSrdLanguageNames(supabase: ServerClient, locale: string): Promise<SrdName[]> {
  const languages = locale === 'en' ? ['en'] : [locale, 'en'];
  const [{ data, error }, overrides] = await Promise.all([supabase.from('languages').select('slug, name').eq('ruleset', SRD_RULESET).order('slug'), loadSrdOverrides(supabase, ['language'])]);
  if (error) {
    console.error('[srd] Loading the language names failed:', error.message);
    return [];
  }
  return ((data ?? []) as unknown as IndexRow[]).flatMap((row): SrdName[] => {
    const original = parseSrdLocalizedText(row.name);
    if (!original || !isSlug(row.slug)) return [];
    const name = mergeLocalizedText(original, overrides.get(overrideKey('language', row.slug))?.name ?? null);
    const picked = Object.fromEntries(languages.filter((lang) => name[lang]).map((lang) => [lang, name[lang]])) as LocalizedText;
    return [{ slug: row.slug, name: { ...picked, en: name.en } }];
  });
}
