/**
 * Entries that follow the readers of their article, until a DM decides
 * otherwise (places and organizations, stage 3; saving.ts): this row for DM
 * roles names those a DM opened on their own. A shape of its own in kind
 * 'world_secret', so releases that don't know it skip the row, and members
 * never learn of it.
 */
import { isObject, UUID } from '../validate';
import type { CampaignRow } from './campaignRow';

/** The oldest are forgotten above it; the row stays far below the largest size */
export const OPENED_MAX = 2000;

export interface WorldOpenedPayload {
  v: 1;
  /** Entries, the one opened last at the end */
  opened: string[];
}

export function parseWorldOpened(value: unknown): WorldOpenedPayload | null {
  if (!isObject(value) || value.v !== 1 || Object.keys(value).length !== 2 || !Array.isArray(value.opened) || value.opened.length > OPENED_MAX) return null;
  const opened: string[] = [];
  for (const id of value.opened) {
    if (typeof id !== 'string' || !UUID.test(id) || opened.includes(id.toLowerCase())) return null;
    opened.push(id.toLowerCase());
  }
  return { v: 1, opened };
}

export const OPENED_ROW: CampaignRow<string[]> = {
  use: 'world-opened',
  read: (payload) => ('opened' in payload ? payload.opened : null),
  merge: (rows) => [...new Set(rows.flat())],
  payload: (opened) => ({ v: 1, opened: [...new Set(opened.map((id) => id.toLowerCase()))].slice(-OPENED_MAX) }),
};
