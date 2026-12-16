/**
 * SRD lookups for the assistant (plan 20261215_plan_claude_mcp_server.md,
 * MCP surface "Rules"): search the System Reference Document and read one
 * entry, so quests, encounters and notes name what the SRD really holds
 * ([LEGAL-1]). Plaintext, no campaign keys. Names and list facts come from
 * `/api/srd/names` (monsters, spells, items, species) and the wizard's rules
 * content (classes, subclasses, backgrounds, feats), asked for in the
 * member's language (`Accept-Language`, used where the account chose none);
 * an entry from
 * `/api/srd/<kind>/<slug>` with the platform's overrides applied. The
 * routes need a signed-in member, so the tools ask for the session first.
 * Every entry carries the SRD notice of the app ([LEGAL-2]). `rules_lookup`
 * gives the summaries of conditions and standard actions the character
 * sheet shows (`characters.conditions.rules`, `characters.sheet.actions`).
 */
import type { Tool, ToolResult } from '../protocol';
import { choice, count, only, text } from '../input';
import { loadTranslations, type Locale } from '../../../src/i18n';
import type { TranslationDictionary } from '../../../src/i18n/en';
import { fetchSrdEntry, fetchSrdNames } from '../../../src/lib/srd/client';
import { SRD_LIBRARY_KINDS, type SrdLibraryKind } from '../../../src/lib/campaignContent/resolve';
import { localize } from '../../../src/lib/srd/content';
import { fetchWizardSources } from '../../../src/lib/srd/wizardSources';
import { createRulesContent } from '../../../src/lib/rules/srd521/content';
import { explain, type ToolContext } from './context';

const fail = (message: string): ToolResult => ({ text: message, isError: true });

const RESULTS_DEFAULT = 25;
const RESULTS_MAX = 60;
/** Stat block data is long; the model gets enough to name and balance things */
const DATA_MAX = 8000;
/** Kinds the names route lists; the others come from the wizard content */
const INDEXED: readonly SrdLibraryKind[] = ['monster', 'spell', 'item', 'species'];

export interface SrdHit {
  kind: SrdLibraryKind;
  slug: string;
  names: readonly string[];
  /** Short facts: level and school, challenge rating, category */
  facts: string;
}

const fold = (value: string): string => value.toLocaleLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');

/** Hits whose slug or any name contains every word; exact names first */
export function searchSrd(hits: readonly SrdHit[], query: string, kind: SrdLibraryKind | null, limit: number): SrdHit[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const wanted = fold(query.trim());
  const found = hits.filter((hit) => (!kind || hit.kind === kind) && words.every((word) => [hit.slug, ...hit.names].some((name) => fold(name).includes(word))));
  const exact = (hit: SrdHit) => (hit.slug === wanted || hit.names.some((name) => fold(name) === wanted) ? 0 : 1);
  return found.sort((a, b) => exact(a) - exact(b) || a.slug.localeCompare(b.slug)).slice(0, limit);
}

export function factsText(facts: { level?: number; school?: string; challengeRating?: number; category?: string }): string {
  const parts = [
    facts.level !== undefined ? (facts.level === 0 ? 'cantrip' : `level ${facts.level}`) : null,
    facts.school ?? null,
    facts.challengeRating !== undefined ? `CR ${facts.challengeRating}` : null,
    facts.category ?? null,
  ];
  return parts.filter((part): part is string => part !== null).join(', ');
}

/** The entry's data as compact JSON, cut when it is long */
export function dataText(data: unknown): string {
  const json = JSON.stringify(data);
  return json.length > DATA_MAX ? `${json.slice(0, DATA_MAX)}... (cut)` : json;
}

export interface RuleEntry {
  kind: 'condition' | 'action';
  key: string;
  name: string;
  text: string;
}

/** Conditions and standard actions as the character sheet explains them */
export function ruleEntries(dictionary: TranslationDictionary): RuleEntry[] {
  const names: Record<string, string> = { ...dictionary.contentWizard.vocabulary.conditions, exhaustion: dictionary.characters.conditions.exhaustion };
  const conditions = Object.entries(dictionary.characters.conditions.rules).map(([key, text]): RuleEntry => ({ kind: 'condition', key, name: names[key] ?? key, text }));
  const actions = Object.entries(dictionary.characters.sheet.actions).map(([key, action]): RuleEntry => ({ kind: 'action', key, name: action.name, text: action.summary }));
  return [...conditions, ...actions];
}

/** Entries whose key or name contains every word; empty query lists all */
export function findRules(entries: readonly RuleEntry[], query: string): RuleEntry[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return entries.filter((entry) => words.every((word) => fold(entry.key).includes(word) || fold(entry.name).includes(word)));
}

/** Names per language: the routes send the account's language (else the asked one) and English */
const hitCache = new Map<Locale, Promise<SrdHit[]>>();

function cachedHits(lang: Locale): Promise<SrdHit[]> {
  let hits = hitCache.get(lang);
  if (!hits) {
    hits = allHits(lang).catch((err: unknown) => {
      hitCache.delete(lang);
      throw err;
    });
    hitCache.set(lang, hits);
  }
  return hits;
}

async function allHits(lang: Locale): Promise<SrdHit[]> {
  // The wizard content comes in one language: English is asked for as well
  const [index, sources, english] = await Promise.all([fetchSrdNames(true, lang), fetchWizardSources(lang), lang === 'en' ? null : fetchWizardSources('en')]);
  const content = createRulesContent(sources);
  const englishContent = english ? createRulesContent(english) : null;
  const hits: SrdHit[] = index.map((entry) => ({ kind: entry.kind, slug: entry.slug, names: Object.values(entry.name), facts: factsText(entry.facts) }));
  for (const kind of SRD_LIBRARY_KINDS.filter((item) => !INDEXED.includes(item))) {
    for (const entry of content.list(kind)) {
      const slug = entry.ref.replace(/^srd:[a-z]+:/, '');
      const other = englishContent?.get(kind, entry.ref);
      hits.push({ kind, slug, names: [...Object.values(entry.name), ...(other ? Object.values(other.name) : [])], facts: '' });
    }
  }
  return hits;
}

export function srdTools({ session }: ToolContext): Tool[] {
  return [
    {
      name: 'srd_search',
      title: 'Search the SRD',
      description: 'Searches the System Reference Document 5.2.1 (the only game content that may be used besides the user\'s own) by name in English or German: classes, subclasses, species, backgrounds, feats, spells, items and monsters. Returns kind and slug for srd_entry and encounter_prepare.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Words of the name, e.g. "fire ball" or "Feuerball".' },
          kind: { type: 'string', enum: [...SRD_LIBRARY_KINDS] },
          limit: { type: 'integer', minimum: 1, maximum: RESULTS_MAX },
          language: { type: 'string', enum: ['en', 'de'], description: 'Language of the member; names come in it and in English. Default en.' },
        },
        required: ['query'],
        additionalProperties: false,
      },
      readOnly: true,
      async call(input) {
        only(input, ['query', 'kind', 'limit', 'language']);
        const query = text(input, 'query', 120);
        const kind = input.kind === undefined ? null : choice(input, 'kind', SRD_LIBRARY_KINDS);
        const limit = input.limit === undefined ? RESULTS_DEFAULT : Math.max(1, count(input, 'limit', RESULTS_MAX));
        const lang: Locale = choice(input, 'language', ['en', 'de'] as const, 'en');
        try {
          session.own();
          const found = searchSrd(await cachedHits(lang), query, kind, limit);
          if (!found.length) return { text: 'Nothing in the SRD matches. It may not be SRD content; never add it from other books.' };
          const lines = found.map((hit) => `- ${hit.kind} ${hit.slug}: ${[...new Set(hit.names)].join(' / ')}${hit.facts ? ` (${hit.facts})` : ''}`);
          return { text: lines.join('\n'), structured: { results: found.map((hit) => ({ kind: hit.kind, slug: hit.slug })) } };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'srd_entry',
      title: 'Read an SRD entry',
      description: 'Reads one entry of the System Reference Document 5.2.1 with its rules text and data (stat blocks, spell facts, item properties), in English or German, with the license notice. Find kind and slug with srd_search.',
      inputSchema: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: [...SRD_LIBRARY_KINDS] },
          slug: { type: 'string' },
          language: { type: 'string', enum: ['en', 'de'], description: 'Default en.' },
        },
        required: ['kind', 'slug'],
        additionalProperties: false,
      },
      readOnly: true,
      async call(input) {
        only(input, ['kind', 'slug', 'language']);
        const kind = choice(input, 'kind', SRD_LIBRARY_KINDS);
        const slug = text(input, 'slug', 120).toLowerCase();
        const lang: Locale = choice(input, 'language', ['en', 'de'] as const, 'en');
        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return fail('"slug" must be a slug as srd_search shows it, e.g. "goblin-warrior".');
        try {
          session.own();
          const [entry, dictionary] = await Promise.all([fetchSrdEntry(kind, slug).catch(() => null), loadTranslations(lang)]);
          if (!entry) return fail('No SRD entry with this kind and slug. Use srd_search.');
          const notice = `${dictionary.srdEntry.notice}${entry.modified ? ` ${dictionary.srdEntry.modified}` : ''}`;
          const description = localize(entry.description, lang);
          return { text: [`# ${localize(entry.name, lang)} (${kind} ${slug})`, description || '(no description)', `Data: ${dataText(entry.data)}`, notice].join('\n\n'), structured: { kind, slug } };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'rules_lookup',
      title: 'Look up a condition or action',
      description: 'Explains conditions (Prone, Grappled, Exhaustion, ...) and the standard actions (Dodge, Help, Ready, ...) as the character sheet does, in English or German. Without a query it lists all of them.',
      inputSchema: {
        type: 'object',
        properties: { query: { type: 'string', description: 'Name in English or the member\'s language, e.g. "prone" or "Liegend".' }, language: { type: 'string', enum: ['en', 'de'], description: 'Default en.' } },
        additionalProperties: false,
      },
      readOnly: true,
      async call(input) {
        only(input, ['query', 'language']);
        const query = text(input, 'query', 80, false);
        const lang: Locale = choice(input, 'language', ['en', 'de'] as const, 'en');
        const [dictionary, english] = await Promise.all([loadTranslations(lang), loadTranslations('en')]);
        const own = ruleEntries(dictionary);
        // English names find the entry in any language
        const keys = new Set([...findRules(own, query), ...findRules(ruleEntries(english), query)].map((entry) => `${entry.kind}:${entry.key}`));
        const found = own.filter((entry) => keys.has(`${entry.kind}:${entry.key}`));
        if (!found.length) return { text: 'No condition or standard action matches. For spells, items, monsters and class features use srd_search.' };
        const lines = found.map((entry) => `- ${entry.kind} ${entry.name}: ${entry.text}`);
        return { text: [...lines, '', dictionary.srdEntry.notice].join('\n'), structured: { results: found.map((entry) => ({ kind: entry.kind, key: entry.key })) } };
      },
    },
  ];
}
