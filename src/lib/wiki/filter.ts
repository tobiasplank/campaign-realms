/** What the list of the wiki shows: type, status, who sees it, and only what is new (redesign, plan 20261230_plan_redesign_foundation.md) */
import type { WikiItem } from './graph';

export interface WikiFilter {
  type: string;
  status: string;
  visibility: string;
  onlyNew: boolean;
}

export const NO_FILTER: WikiFilter = { type: '', status: '', visibility: '', onlyNew: false };

/** Who sees an entry: entries for some members also when they are stored for the DMs alone */
export const shownTo = (item: WikiItem): WikiItem['visibility'] => (item.payload.audience ? 'selected' : item.visibility);

export const passesFilter = (item: WikiItem, filter: WikiFilter, newIds: ReadonlySet<string>): boolean =>
  (!filter.onlyNew || newIds.has(item.id)) && (!filter.type || item.payload.type === filter.type) && (!filter.status || item.payload.status === filter.status) && (!filter.visibility || shownTo(item) === filter.visibility);

/** How many of its questions narrow the list */
export const filterCount = (filter: WikiFilter): number => [filter.type, filter.status, filter.visibility, filter.onlyNew].filter(Boolean).length;
