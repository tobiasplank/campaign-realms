/**
 * Search of the character sheet (plan "character sheet tabs and search",
 * phase B). The sheet is described as an index of entries (a roll, a spell,
 * an item, ...) grouped in modules (saving throws, spellbook, ...) on tabs.
 * Every entry and module carries terms in all languages of the app, so a
 * player with an English interface finds "Investigation" by typing the
 * German "Nachforschungen" and sees which word matched.
 *
 * Pure functions without UI; the index is built in
 * src/components/character/sheet/searchIndex.ts.
 */

/** A searchable text; `locale` null for text in no particular language (notes, numbers) */
export interface SearchTerm {
  text: string;
  locale: string | null;
  words: string[];
}

export interface SearchEntry {
  id: string;
  tab: string;
  module: string;
  terms: SearchTerm[];
}

export interface SearchModule {
  id: string;
  tab: string;
  terms: SearchTerm[];
}

export interface SearchIndex {
  entries: SearchEntry[];
  modules: SearchModule[];
}

export interface SearchHit {
  /** The matched word in another language than the interface, or null */
  alias: string | null;
}

export interface SearchResult {
  /** A query with at least one word is set */
  active: boolean;
  hits: Map<string, SearchHit>;
  /** Modules with at least one hit */
  modules: Set<string>;
  /** Hits per tab */
  tabCounts: Map<string, number>;
}

/**
 * Lower case without diacritics; ß is ss and umlauts written as ae, oe, ue
 * equal the plain vowel, on both sides of the comparison.
 */
export function normalizeSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/ae/g, 'a')
    .replace(/oe/g, 'o')
    .replace(/ue/g, 'u');
}

export function searchWords(text: string): string[] {
  return normalizeSearch(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

export function searchTerm(text: string, locale: string | null): SearchTerm {
  return { text, locale, words: searchWords(text) };
}

/**
 * A query word matches a word that starts with it. From four letters on it
 * also matches inside a word, for compounds ("wurf" in "Rettungswurf").
 */
export function wordMatches(token: string, word: string): boolean {
  return word.startsWith(token) || (token.length >= 4 && word.includes(token));
}

const termMatches = (term: SearchTerm, token: string) => term.words.some((word) => wordMatches(token, word));

/**
 * Whether every word of `query` matches a word of `texts` (the wizard's step
 * search); an empty query matches everything.
 */
export function textsMatch(query: string, texts: readonly (string | null | undefined)[]): boolean {
  const tokens = searchWords(query);
  if (tokens.length === 0) return true;
  const words = texts.flatMap((text) => (text ? searchWords(text) : []));
  return tokens.every((token) => words.some((word) => wordMatches(token, word)));
}

export const EMPTY_RESULT: SearchResult = { active: false, hits: new Map(), modules: new Set(), tabCounts: new Map() };

/**
 * Every query word must match a term of the entry or of its module. Words
 * that only match the module ("saving throws") show the whole module.
 */
export function searchSheet(index: SearchIndex, query: string, uiLocale: string): SearchResult {
  const tokens = searchWords(query);
  if (tokens.length === 0) return EMPTY_RESULT;
  const moduleTerms = new Map(index.modules.map((module) => [module.id, module.terms]));
  const hits = new Map<string, SearchHit>();
  const modules = new Set<string>();
  const tabCounts = new Map<string, number>();

  for (const entry of index.entries) {
    const shared = moduleTerms.get(entry.module) ?? [];
    const matches = tokens.every((token) => entry.terms.some((term) => termMatches(term, token)) || shared.some((term) => termMatches(term, token)));
    if (!matches) continue;
    // The entry's own terms that matched: an alias only if none of them is in the interface language
    const own = entry.terms.filter((term) => tokens.some((token) => termMatches(term, token)));
    const local = own.some((term) => term.locale === null || term.locale === uiLocale);
    const foreign = own.find((term) => term.locale !== null && term.locale !== uiLocale);
    hits.set(entry.id, { alias: !local && foreign ? foreign.text : null });
    modules.add(entry.module);
    tabCounts.set(entry.tab, (tabCounts.get(entry.tab) ?? 0) + 1);
  }
  return { active: true, hits, modules, tabCounts };
}
