/**
 * Search state for the character sheet tabs: the ids of searchable entries
 * (shared by the index in searchIndex.ts and the tab components) and hooks
 * that tell a component whether an entry or module shows and which word in
 * another language matched. Without a provider everything shows, so the
 * shared sheet parts keep working in the wizard.
 */
import { createContext, useContext } from 'react';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Ability, Skill } from '../../../lib/srd/schema';
import type { StoryField } from '../../../lib/rules/srd521/parse';
import type { ProfileFactKey } from './profileFacts';
import type { DerivedFeature } from '../../../lib/rules/srd521/types';
import { EMPTY_RESULT, type SearchResult } from '../../../lib/sheetSearch/search';

export type ModuleId = keyof TranslationDictionary['characters']['search']['aliases'];

/** Ids of searchable entries; the tab components use the same ones */
export const searchId = {
  check: (ability: Ability) => `check:${ability}`,
  save: (ability: Ability) => `save:${ability}`,
  skill: (skill: Skill) => `skill:${skill}`,
  sense: (key: 'perception' | 'insight' | 'investigation' | 'darkvision') => `sense:${key}`,
  resistances: 'defense:resistances',
  vulnerabilities: 'weakness:vulnerabilities',
  attack: (ref: string) => `attack:${ref}`,
  use: (key: string) => `use:${key}`,
  action: (key: string) => `action:${key}`,
  slot: (level: number) => `slot:${level}`,
  pact: 'slot:pact',
  castingStats: (prefix: string) => `casting:${prefix}`,
  spell: (ref: string) => `spell:${ref}`,
  item: (index: number) => `item:${index}`,
  coins: 'coins',
  feature: (feature: DerivedFeature) => `feature:${feature.source}:${feature.ref}:${feature.key}`,
  feat: (ref: string) => `feat:${ref}`,
  training: (kind: TrainingKind) => `training:${kind}`,
  fact: (key: 'background' | 'alignment' | ProfileFactKey) => `fact:${key}`,
  story: (field: StoryField) => `story:${field}`,
  notes: 'notes',
  playNotes: 'play-notes',
  companion: (id: string) => `companion:${id}`,
} as const;

export type TrainingKind = 'armor' | 'weapons' | 'masteries' | 'tools' | 'languages';

// ---------------------------------------------------------------------------
// Context for the tab components
// ---------------------------------------------------------------------------

export interface SheetSearchValue {
  result: SearchResult;
}

export const SheetSearchContext = createContext<SheetSearchValue>({ result: EMPTY_RESULT });

/** Visibility and matched alias of one entry; everything shows without a query */
export function useSearchHit(id: string): { visible: boolean; alias: string | null } {
  const { result } = useContext(SheetSearchContext);
  if (!result.active) return { visible: true, alias: null };
  const hit = result.hits.get(id);
  return { visible: hit !== undefined, alias: hit?.alias ?? null };
}

/** Filter for lists: whether an entry shows */
export function useSearchFilter(): (id: string) => boolean {
  const { result } = useContext(SheetSearchContext);
  return (id) => !result.active || result.hits.has(id);
}

/** Whether a module shows */
export function useSearchModule(): (module: ModuleId) => boolean {
  const { result } = useContext(SheetSearchContext);
  return (module) => !result.active || result.modules.has(module);
}

/** Alias for one entry, to render under its name */
export function useSearchAlias(): (id: string) => string | null {
  const { result } = useContext(SheetSearchContext);
  return (id) => (result.active ? (result.hits.get(id)?.alias ?? null) : null);
}
