/**
 * Server side of the rules files (rulesFiles.ts, fix plan
 * documentation/20261223_audit_2a_fixplan.md, S7): builds each part once per
 * language and keeps it in memory with a version made from its content. The
 * SRD tables change only with a release, admin changes (`srd_overrides`)
 * are looked up on every use. The data is the same for every member.
 */
import { createHash } from 'node:crypto';
import type { createSupabaseServerClient } from '../supabase';
import { logApiError } from '../api/errors';
import { allPages } from '../api/paging';
import type { Locale } from '../../i18n';
import { readSpellFacts, type SpellFacts } from '../rules/srd521/spellFacts';
import { SRD_RULESET } from './content';
import { loadSrdIndex, loadSrdMonsters, loadWizardContent } from './load';
import { isPictureKind } from './pictureKinds';
import type { SrdImage } from './overrides';
import { RULES_PARTS, type RulesPart } from './rulesFiles';

type ServerClient = ReturnType<typeof createSupabaseServerClient>;

export interface RulesFile {
  /** The answer as JSON */
  body: string;
  version: string;
  /** False when a table could not be read: such a file is never sent */
  complete: boolean;
}

/** Longest use of a built file, in case someone changes the SRD tables by hand */
const KEEP_MS = 10 * 60_000;

const OPTION_KINDS = ['class', 'subclass', 'spell', 'species', 'background', 'feat', 'language'];

/**
 * Rolls and saves of spells are read from the English text (spellFacts.ts).
 * Files in another language carry what was read beside the sources, not in
 * them, and so does every file with the pictures of spells and other options: pages
 * from before these fields drop them instead of refusing the file.
 */
async function optionsFile(supabase: ServerClient, locale: Locale, onMissing: () => void): Promise<object> {
  const spellFacts: Record<string, SpellFacts> = {};
  const spellImages: Record<string, SrdImage> = {};
  const optionImages: Partial<Record<string, Record<string, SrdImage>>> = {};
  const sources = await loadWizardContent(supabase, locale, OPTION_KINDS, onMissing, {
    ...(locale === 'en' ? {} : { onText: (slug: string, text: string) => void (spellFacts[slug] = readSpellFacts(text)) }),
    onImage: (kind, slug, image) => {
      if (kind === 'spell') spellImages[slug] = image;
      else if (isPictureKind(kind)) (optionImages[kind] ??= {})[slug] = image;
    },
  });
  return { sources, ...(locale === 'en' ? {} : { spellFacts }), ...(Object.keys(spellImages).length > 0 ? { spellImages } : {}), ...(Object.keys(optionImages).length > 0 ? { optionImages } : {}) };
}

/** Items, their pictures beside the sources as with spells */
async function itemsFile(supabase: ServerClient, locale: Locale, onMissing: () => void): Promise<object> {
  const itemImages: Record<string, SrdImage> = {};
  const sources = await loadWizardContent(supabase, locale, ['item'], onMissing, { onImage: (_kind, slug, image) => void (itemImages[slug] = image) });
  return { sources, ...(Object.keys(itemImages).length > 0 ? { itemImages } : {}) };
}

const builders: Record<RulesPart, (supabase: ServerClient, locale: Locale, onMissing: () => void) => Promise<object>> = {
  items: itemsFile,
  options: optionsFile,
  names: async (supabase, locale, onMissing) => ({ entries: await loadSrdIndex(supabase, locale, undefined, onMissing) }),
  // Never sent in part: a fight would start without the values of what is missing
  monsters: async (supabase, locale) => {
    const monsters = await loadSrdMonsters(supabase, locale);
    if (!monsters) throw new Error('monsters');
    return { monsters };
  },
};

interface Built {
  /** State of the admin changes it was built with */
  changes: string;
  builtAt: number;
  file: Promise<RulesFile>;
}

const built = new Map<string, Built>();

/** Which admin changes are in force; null when that can't be read */
async function changesState(supabase: ServerClient): Promise<string | null> {
  const rows = await allPages('srd', (from, to) => supabase.from('srd_overrides').select('kind, slug, revision, updated_at').eq('ruleset', SRD_RULESET).order('kind').order('slug').range(from, to));
  return rows && JSON.stringify(rows);
}

async function build(supabase: ServerClient, part: RulesPart, locale: Locale, forget: () => void): Promise<RulesFile> {
  let complete = true;
  const content = await builders[part](supabase, locale, () => {
    complete = false;
  });
  // Built again on the next use
  if (!complete) forget();
  const body = JSON.stringify({ success: true, ...content });
  return { body, version: createHash('sha256').update(body).digest('base64url').slice(0, 16), complete };
}

function fileFor(supabase: ServerClient, part: RulesPart, locale: Locale, changes: string | null): Promise<RulesFile> {
  const key = `${locale}:${part}`;
  const known = built.get(key);
  if (known && changes !== null && known.changes === changes && Date.now() - known.builtAt < KEEP_MS) return known.file;
  const forget = () => {
    if (built.get(key) === entry) built.delete(key);
  };
  const entry: Built = { changes: changes ?? '', builtAt: Date.now(), file: Promise.resolve().then(() => build(supabase, part, locale, forget)) };
  if (changes !== null) built.set(key, entry);
  entry.file.catch(forget);
  return entry.file;
}

/** The part as it is now */
export const rulesFile = async (supabase: ServerClient, part: RulesPart, locale: Locale): Promise<RulesFile> => fileFor(supabase, part, locale, await changesState(supabase));

const address = (part: RulesPart, locale: Locale, version: string) => `/api/srd/rules/${part}?lang=${locale}&v=${version}`;

/** Addresses of `parts` as they are now. A page stands also while a table can't be read: its islands then say that the file did not load */
export async function rulesFileAddresses(supabase: ServerClient, locale: Locale, parts: readonly RulesPart[]): Promise<string[]> {
  const changes = await changesState(supabase);
  return Promise.all(parts.map(async (part) => address(part, locale, (await fileFor(supabase, part, locale, changes)).version)));
}

/** Address of the stat blocks for a page that may need them later; null when they can't be built right now, then the browser asks again */
export async function monstersAddress(supabase: ServerClient, locale: Locale): Promise<string | null> {
  try {
    return (await rulesFileAddresses(supabase, locale, ['monsters']))[0];
  } catch (err) {
    logApiError('srd', 'Building the stat blocks failed', err);
    return null;
  }
}

/** Addresses for a page, which also asks for the files before its scripts run (lib/api/early.ts) */
export async function pageRulesFiles(page: { supabase: ServerClient; locals: App.Locals }, locale: Locale, parts: readonly RulesPart[]): Promise<string[]> {
  const addresses = await rulesFileAddresses(page.supabase, locale, parts);
  (page.locals.early ??= []).push(...addresses);
  return addresses;
}

export const isRulesPart = (value: unknown): value is RulesPart => RULES_PARTS.some((part) => part === value);
