/**
 * How the page "Your content" lists what the catalog holds (redesign, plan
 * documentation/20261230_plan_redesign_foundation.md): six tabs, the filters
 * behind one button, and which versions stand side by side. Pure.
 */
import { LIBRARY_KINDS, type LibraryKind } from '../campaignContent/resolve';
import { searchable } from '../ui/searchable';
import type { CatalogCollection, CatalogGroup, CatalogKind } from './model';

export const CATALOG_TABS = ['all', 'character', 'spell', 'item', 'creature', 'note'] as const;
export type CatalogTab = (typeof CATALOG_TABS)[number];

const TAB_OF: Record<LibraryKind | 'note', Exclude<CatalogTab, 'all'>> = {
  class: 'character',
  subclass: 'character',
  species: 'character',
  background: 'character',
  feat: 'character',
  language: 'character',
  spell: 'spell',
  item: 'item',
  monster: 'creature',
  commoner: 'creature',
  note: 'note',
};
export const tabOf = (kind: CatalogKind): CatalogTab => TAB_OF[kind];

/** The kinds that have entries on a tab, in the order of the library */
export const kindsOn = (groups: readonly CatalogGroup[], tab: CatalogTab): CatalogKind[] =>
  [...LIBRARY_KINDS, 'note' as const].filter((kind) => (tab === 'all' || tabOf(kind) === tab) && groups.some((group) => group.kind === kind));

/** The filters on another tab: a kind that never stands there is let go */
export const onTab = (filters: CatalogFilters, tab: CatalogTab): CatalogFilters =>
  tab === 'all' || filters.kind === 'all' || tabOf(filters.kind) === tab ? filters : { ...filters, kind: 'all' };

export type SourceFilter = 'all' | 'srd' | 'own';

/** `all` where nothing is chosen */
export interface CatalogFilters {
  /** The exact kind within a tab, such as class or species */
  kind: CatalogKind | 'all';
  campaign: string;
  source: SourceFilter;
  language: string;
  collection: string;
  differsOnly: boolean;
}

export const NO_FILTERS: CatalogFilters = { kind: 'all', campaign: 'all', source: 'all', language: 'all', collection: 'all', differsOnly: false };

export const activeFilters = ({ differsOnly, ...choices }: CatalogFilters): number => Object.values(choices).filter((value) => value !== 'all').length + (differsOnly ? 1 : 0);

export function filterGroups(groups: readonly CatalogGroup[], tab: CatalogTab, query: string, filters: CatalogFilters, collections: readonly CatalogCollection[]): CatalogGroup[] {
  const needle = searchable(query.trim());
  const collection = collections.find((candidate) => candidate.id === filters.collection);
  return groups.filter((group) => {
    if (tab !== 'all' && tabOf(group.kind) !== tab) return false;
    if (filters.kind !== 'all' && group.kind !== filters.kind) return false;
    if (filters.campaign !== 'all' && !group.members.some((member) => member.campaignId === filters.campaign)) return false;
    if (filters.source !== 'all' && (filters.source === 'srd') !== Boolean(group.srd)) return false;
    if (filters.language !== 'all' && !group.members.some((member) => Boolean(member.name[filters.language]))) return false;
    if (filters.differsOnly && !group.differs) return false;
    if (collection && !collection.lineages.includes(group.lineageId)) return false;
    if (!needle) return true;
    const names = [...group.members.flatMap((member) => Object.values(member.name)), ...(group.srd ? Object.values(group.srd.name) : [])];
    return names.some((name) => searchable(name).includes(needle));
  });
}

/** The versions shown side by side after a tap on one: at most `max`, the one chosen longest ago makes room */
export const chooseVersion = (chosen: readonly string[], key: string, max: number): string[] => (chosen.includes(key) ? chosen.filter((other) => other !== key) : [...chosen, key].slice(-max));
