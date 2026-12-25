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
import { isObject } from '../validate';
import { logApiError } from '../api/errors';
import { allPages } from '../api/paging';
import type { SrdIndexEntry, SrdLibraryKind } from '../campaignContent/resolve';
import { defaultImage } from './defaultPictures';
import type { SrdEntryResponse } from './client';
import { applySrdOverride, mergeLocalizedText, overrideChangesEntry, overriddenFacts, overrideKey, parseSrdOverride, type SrdImage, type SrdOverride } from './overrides';

type ServerClient = ReturnType<typeof createSupabaseServerClient>;

/** Told when a table could not be read, so nobody keeps what is incomplete (rulesFilesServer.ts) */
type OnMissing = () => void;

/** Told what travels beside the sources (rulesFilesServer.ts): every spell's English rules text, which the sources of another language leave out, and the picture of an entry that has one */
interface SourceExtras {
  onText?: (slug: string, text: string) => void;
  onImage?: (kind: ContentKind, slug: string, image: SrdImage) => void;
}

/** Admin overrides of these kinds by `<kind>:<slug>`; empty when they can't be read (the SRD original is shown) */
export async function loadSrdOverrides(supabase: ServerClient, kinds?: readonly ContentKind[], onMissing?: OnMissing): Promise<Map<string, SrdOverride>> {
  const rows = await allPages('srd', (from, to) => {
    const query = supabase.from('srd_overrides').select('kind, slug, name, description, data, image, revision, updated_at').eq('ruleset', SRD_RULESET);
    return (kinds ? query.in('kind', [...kinds]) : query).order('kind').order('slug').range(from, to);
  });
  const overrides = new Map<string, SrdOverride>();
  if (!rows) {
    onMissing?.();
    return overrides;
  }
  for (const row of rows) {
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
 * spells this roughly halves the payload for non-English users. `all` keeps
 * every one of `languages`: values of creatures are read from the English text.
 */
export function pickLanguages(value: unknown, languages: readonly string[], all = false): unknown {
  if (Array.isArray(value)) return value.map((item) => pickLanguages(item, languages, all));
  if (!isObject(value)) return value;
  const record = value;
  const keys = Object.keys(record);
  const isLocalized = keys.length > 0 && keys.includes('en') && keys.every((key) => /^[a-z]{2}$/.test(key) && typeof record[key] === 'string');
  if (isLocalized) {
    const held = languages.filter((candidate) => typeof record[candidate] === 'string' && record[candidate] !== '');
    return held.length > 0 ? Object.fromEntries((all ? held : held.slice(0, 1)).map((language) => [language, record[language]])) : record;
  }
  return Object.fromEntries(keys.map((key) => [key, pickLanguages(record[key], languages, all)]));
}

/** `pickLanguages` for one text: the first of `languages` it has, else the whole text */
export function pickText(text: LocalizedText, languages: readonly string[]): LocalizedText {
  const language = languages.find((candidate) => typeof text[candidate] === 'string' && text[candidate] !== '');
  return language ? { [language]: text[language] } : text;
}

/** The wizard's content in the language of `locale`; null keeps every language (the assistant answers in the one its reader asks for) */
export async function loadWizardContent(supabase: ServerClient, locale: string | null, kinds?: readonly string[], onMissing?: OnMissing, extras?: SourceExtras): Promise<ContentSource[]> {
  const languages = locale === null ? null : locale === 'en' ? ['en'] : [locale, 'en'];
  const tables = WIZARD_TABLES.filter(([kind]) => !kinds || kinds.includes(kind));
  const overrides = await loadSrdOverrides(supabase, tables.map(([kind]) => kind), onMissing);
  const results = await Promise.all(
    tables.map(async ([kind, table]) => {
      const columns = table === 'feats' || table === 'items' ? 'id, ruleset, slug, name, description, data, category' : 'id, ruleset, slug, name, description, data';
      const { data, error } = await supabase.from(table).select(columns).eq('ruleset', SRD_RULESET).order('slug');
      if (error) {
        logApiError('srd', `Loading ${table} failed`, error);
        onMissing?.();
        return [];
      }
      const rows: readonly unknown[] = data ?? [];
      return parseRows(rows, (row) => {
        const parsed: SrdEntry | null = parseSrdEntry(row);
        if (!parsed) return null;
        const category = isObject(row) && typeof row.category === 'string' && row.category ? row.category : null;
        const entry = applySrdOverride(parsed, overrides.get(overrideKey(kind, parsed.slug)));
        if (kind === 'spell' && entry.description.en) extras?.onText?.(parsed.slug, entry.description.en);
        const image = entry.image ?? defaultImage(kind, parsed.slug);
        if (image) extras?.onImage?.(kind, parsed.slug, image);
        const source: ContentSource = {
          kind,
          slug: parsed.slug,
          name: languages ? pickText(entry.name, languages) : entry.name,
          description: languages ? pickText(entry.description, languages) : entry.description,
          data: languages ? pickLanguages(entry.data, languages) : entry.data,
          ...(category ? { category } : {}),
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
  ['language', 'languages', ''],
  ['monster', 'monsters', ', challenge_rating'],
] as const satisfies readonly (readonly [SrdLibraryKind, string, string])[];

interface IndexRow {
  slug: string;
  name: unknown;
  category?: string;
  level?: number;
  school?: string;
  challenge_rating?: number | string;
}

/** A row of an index query (`slug, name` plus the table's list columns); null when malformed */
function parseIndexRow(value: unknown): IndexRow | null {
  if (!isObject(value) || !isSlug(value.slug)) return null;
  const { slug, name, category, level, school, challenge_rating: challenge } = value;
  if (category !== undefined && category !== null && typeof category !== 'string') return null;
  if (level !== undefined && level !== null && typeof level !== 'number') return null;
  if (school !== undefined && school !== null && typeof school !== 'string') return null;
  if (challenge !== undefined && challenge !== null && typeof challenge !== 'number' && typeof challenge !== 'string') return null;
  return {
    slug,
    name,
    ...(typeof category === 'string' ? { category } : {}),
    ...(typeof level === 'number' ? { level } : {}),
    ...(typeof school === 'string' ? { school } : {}),
    ...(typeof challenge === 'number' || typeof challenge === 'string' ? { challenge_rating: challenge } : {}),
  };
}

const indexRows = (data: readonly unknown[] | null): IndexRow[] => parseRows(data, parseIndexRow);

/**
 * Names and list facts of all SRD entries a campaign can remove or
 * override (the DM content area). Names keep the user's language and English.
 */
export async function loadSrdIndex(supabase: ServerClient, locale: string, kinds?: readonly string[], onMissing?: OnMissing): Promise<SrdIndexEntry[]> {
  const languages = locale === 'en' ? ['en'] : [locale, 'en'];
  const tables = INDEX_TABLES.filter(([kind]) => !kinds || kinds.includes(kind));
  const overrides = await loadSrdOverrides(supabase, tables.map(([kind]) => kind), onMissing);
  const results = await Promise.all(
    tables.map(async ([kind, table, extra]) => {
      const { data, error } = await supabase.from(table).select(`slug, name${extra}`).eq('ruleset', SRD_RULESET).order('slug');
      if (error) {
        logApiError('srd', `Loading the ${table} index failed`, error);
        onMissing?.();
        return [];
      }
      return indexRows(data).flatMap((row): SrdIndexEntry[] => {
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

/** An entry with admin changes as the browser gets it: texts and data in the reader's language and English */
export function srdEntryAnswer(kind: ContentKind, parsed: SrdEntry, override: SrdOverride | undefined, locale: string): SrdEntryResponse {
  const languages = locale === 'en' ? ['en'] : [locale, 'en'];
  const entry = applySrdOverride(parsed, override);
  const image = entry.image ?? defaultImage(kind, parsed.slug);
  return {
    kind,
    slug: parsed.slug,
    name: entry.name,
    description: pickText(entry.description, languages),
    data: pickLanguages(entry.data, languages, true) as SrdEntryResponse['data'],
    ...(entry.modified ? { modified: true as const } : {}),
    ...(image ? { image } : {}),
  };
}

/** Every SRD monster with its stat block; null when a table could not be read, so nobody takes a monster for missing */
export async function loadSrdMonsters(supabase: ServerClient, locale: string): Promise<SrdEntryResponse[] | null> {
  let complete = true;
  const [rows, overrides] = await Promise.all([
    allPages('srd', (from, to) => supabase.from('monsters').select('id, ruleset, slug, name, description, data').eq('ruleset', SRD_RULESET).order('slug').range(from, to)),
    loadSrdOverrides(supabase, ['monster'], () => {
      complete = false;
    }),
  ]);
  if (!rows || !complete) return null;
  return parseRows(rows, (row) => {
    const parsed = parseSrdEntry(row);
    return parsed && srdEntryAnswer('monster', parsed, overrides.get(overrideKey('monster', parsed.slug)), locale);
  });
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
    logApiError('srd', 'Loading the language names failed', error);
    return [];
  }
  return indexRows(data).flatMap((row): SrdName[] => {
    const original = parseSrdLocalizedText(row.name);
    if (!original || !isSlug(row.slug)) return [];
    const name = mergeLocalizedText(original, overrides.get(overrideKey('language', row.slug))?.name ?? null);
    const picked = Object.fromEntries(languages.filter((lang) => name[lang]).map((lang) => [lang, name[lang]])) as LocalizedText;
    return [{ slug: row.slug, name: { ...picked, en: name.en } }];
  });
}
