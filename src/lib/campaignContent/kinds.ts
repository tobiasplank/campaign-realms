/**
 * Kinds of campaign content that belong to no module (registry.ts): rules
 * entries, notes and the ruleset manifest, which the content area, the
 * catalog, the rules engine and the assistant share.
 */
import { parseEntry, parseNote, parseRulesetManifest, type EntryKind } from './payload';
import type { ContentKinds } from './registry';

const entry = (kind: EntryKind) => (value: Record<string, unknown>) => parseEntry(kind, value);

export const LIBRARY_CONTENT = {
  class: entry('class'),
  subclass: entry('subclass'),
  species: entry('species'),
  background: entry('background'),
  feat: entry('feat'),
  spell: entry('spell'),
  item: entry('item'),
  language: entry('language'),
  creature: entry('creature'),
  commoner: entry('commoner'),
  note: parseNote,
  ruleset: parseRulesetManifest,
} as const satisfies ContentKinds & Record<EntryKind, unknown>;
