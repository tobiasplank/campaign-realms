/**
 * Secret passages of plain texts (phase Q2, also used by the journal in
 * phase J3). A text with @-mentions (src/lib/mentions) keeps a token
 * `@[veil:<id>]` where a passage belongs; the passage itself is a row of
 * kind 'text_fragment' readable only by its audience (parties, characters or
 * DM roles), so the server never hands it to anyone else.
 *
 * Readers who can open the fragment see the passage in place. Everyone else
 * sees a veil (with the DM's hint) when the text's own `veils` map holds the
 * id, otherwise nothing. The token tells readers outside the audience that a
 * passage exists at that spot, nothing more.
 */
import { isAudienceKey } from '../wiki/doc';
import { isObject, UUID } from '../validate';

export const FRAGMENT_VERSION = 1;
export const FRAGMENT_LIMITS = { text: 20000, hint: 160, perText: 50 } as const;

export interface TextFragmentPayload {
  v: 1;
  /** campaign_content id of the text's row (quest, journal entry) */
  entryId: string;
  /** Wiki audience key: 'gm' or parties and characters */
  audience: string;
  text: string;
  /** The text isn't released yet: stored for DM roles only, whatever the audience */
  held?: true;
  /** Users who read the passage besides its audience, e.g. the author of a journal entry (phase J3) */
  also?: string[];
}

/** Hints of veiled passages by fragment id ('' for a veil without hint) */
export type VeilHints = Record<string, string>;

const VEIL_TOKEN = /@\[veil:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]/gi;

export function parseTextFragment(value: unknown): TextFragmentPayload | null {
  if (!isObject(value) || value.v !== FRAGMENT_VERSION || !Object.keys(value).every((key) => ['v', 'entryId', 'audience', 'text', 'held', 'also'].includes(key))) return null;
  if (value.held !== undefined && value.held !== true) return null;
  const rawAlso = value.also === undefined ? [] : value.also;
  if (!Array.isArray(rawAlso) || rawAlso.length > 8) return null;
  const also = rawAlso.filter((id): id is string => typeof id === 'string' && UUID.test(id));
  if (also.length !== rawAlso.length) return null;
  const { entryId, audience, text } = value;
  if (typeof entryId !== 'string' || !UUID.test(entryId) || !isAudienceKey(audience)) return null;
  if (typeof text !== 'string' || text.length > FRAGMENT_LIMITS.text) return null;
  return { v: FRAGMENT_VERSION, entryId: entryId.toLowerCase(), audience, text, ...(value.held ? { held: true as const } : {}), ...(also.length > 0 ? { also: also.map((id) => id.toLowerCase()) } : {}) };
}

/** Parses a `veils` map of a text payload; undefined when invalid */
export function parseVeilHints(value: unknown): VeilHints | undefined {
  if (!isObject(value)) return undefined;
  const entries = Object.entries(value);
  if (entries.length > FRAGMENT_LIMITS.perText) return undefined;
  const result: VeilHints = {};
  for (const [id, hint] of entries) {
    if (!UUID.test(id) || typeof hint !== 'string' || hint.length > FRAGMENT_LIMITS.hint) return undefined;
    result[id.toLowerCase()] = hint.trim();
  }
  return result;
}

export const veilToken = (id: string): string => `@[veil:${id}]`;

/** Fragment ids a text refers to, in order */
export function veilIdsOf(text: string): string[] {
  return [...new Set([...text.matchAll(VEIL_TOKEN)].map((match) => match[1].toLowerCase()))];
}

/** Veil hints for the passages a text still holds */
export function keptHints(text: string, hints: VeilHints | undefined): VeilHints | undefined {
  if (!hints) return undefined;
  const ids = new Set(veilIdsOf(text));
  const result = Object.fromEntries(Object.entries(hints).filter(([id]) => ids.has(id)));
  return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * The text as one reader sees it in plain form (exports, search): passages
 * the reader can open in place, veils as "[hint]" or nothing. Exports pass
 * `mark`, so a file handed on shows which parts were secret (audit WP-18).
 */
export function resolveVeils(text: string, passages: ReadonlyMap<string, string>, hints: VeilHints | undefined, veilLabel: string, mark?: (passage: string) => string): string {
  return text.replace(VEIL_TOKEN, (_match, id: string) => {
    const key = id.toLowerCase();
    const passage = passages.get(key);
    if (passage !== undefined) return mark ? mark(passage) : passage;
    if (hints && key in hints) return `[${hints[key] || veilLabel}]`;
    return '';
  });
}

/**
 * The text without the places of passages that have no veil: a copy for
 * readers outside their audience doesn't say that something is missing.
 * What a token stood on alone goes with it: its line, or the space beside it.
 */
export function withoutHiddenPlaces(text: string, hints: VeilHints | undefined): string {
  const hidden = veilIdsOf(text).filter((id) => !(hints && id in hints)).map((id) => `@\\[veil:${id}\\]`);
  if (hidden.length === 0) return text;
  const place = `(?:${hidden.join('|')})`;
  return text
    .replace(new RegExp(`^[ \\t]*${place}(?:[ \\t]*${place})*[ \\t]*(?:\\n+|$)`, 'gim'), '')
    .replace(new RegExp(`([ \\t]*)${place}(?:[ \\t]*${place})*([ \\t]*)(?=(.?))`, 'gi'), (_match, before: string, after: string, next: string, at: number, whole: string) => {
      const starts = at === 0 || whole[at - 1] === '\n';
      if (!next || starts) return '';
      return after ? ' ' : /[\p{L}\p{N}@]/u.test(next) ? before : '';
    })
    .trimEnd();
}

/** A passage revealed for everyone: the token replaced by its text */
export const revealPassage = (text: string, id: string, passage: string): string => text.replace(new RegExp(`@\\[veil:${id}\\]`, 'gi'), passage);

/**
 * Players keep the DM's hidden passages when they edit a text (journal,
 * [DOM-CAMPAIGN-JOURNAL]): veil tokens they removed go back to the end,
 * and the hints of the passages the text holds stay.
 */
export function keepPassages<T extends { text: string; veils?: VeilHints }>(payload: T, previous: { text: string; veils?: VeilHints }): T {
  const kept = new Set(veilIdsOf(payload.text));
  const missing = veilIdsOf(previous.text).filter((id) => !kept.has(id));
  const text = missing.length > 0 ? `${payload.text}\n\n${missing.map(veilToken).join(' ')}`.trim() : payload.text;
  const veils = keptHints(text, previous.veils);
  const { veils: _dropped, ...rest } = payload;
  return { ...rest, text, ...(veils ? { veils } : {}) } as T;
}
