/**
 * What waits for the member on this page besides what the server lists: rolls
 * DM roles ask for, trades, gifts and repairs offered to own characters. The
 * parts that watch them (campaign/workspace/OwnRolls.tsx, OwnOffers.tsx)
 * say so here, and the campaign's overview lists it under "Needs you".
 */
import type { IconName } from '../icons/registry.generated';

export interface NeedsYouRow {
  key: string;
  icon: IconName;
  text: string;
  /** The word on what opens it, so the overview needs no texts of these parts */
  openLabel: string;
  /** Where it is answered, or what opens it on this page */
  open: string | (() => void);
}

let rows: readonly NeedsYouRow[] = [];
const bySource = new Map<string, readonly NeedsYouRow[]>();
const listeners = new Set<() => void>();

/** Everything `source` knows; an empty list when nothing is left */
export function setNeedsYou(source: string, list: readonly NeedsYouRow[]): void {
  if (list.length === 0 && !bySource.has(source)) return;
  if (list.length === 0) bySource.delete(source);
  else bySource.set(source, list);
  rows = [...bySource.values()].flat();
  for (const listener of listeners) listener();
}

export const needsYou = (): readonly NeedsYouRow[] => rows;

export function onNeedsYou(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
