/**
 * Which documents a player has not opened yet (plan
 * 20261221_plan_next_stage/07, phase 2). The device remembers it, the server
 * never learns it. Small on purpose: the quests page loads it for the number
 * at the tab.
 */
import type { ContentOutline } from '../campaignContent/client';

/** Device memory: documents the reader has opened */
export const seenKey = (campaignId: string): string => `realm-documents-seen:${campaignId}`;

/** Sent on the page when the reader opened one, so the count at the tab follows */
export const SEEN_EVENT = 'realm:documents-seen';

export function parseSeen(raw: string | null): Set<string> {
  try {
    const value: unknown = JSON.parse(raw ?? '[]');
    return new Set(Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

/** Most the device remembers, the oldest go first */
export const SEEN_MAX = 500;

/** Adds opened documents to what the device holds now, not to what this page read earlier. Returns all of them. */
export function rememberSeen(storage: Pick<Storage, 'getItem' | 'setItem'>, campaignId: string, opened: readonly string[]): Set<string> {
  const before = parseSeen(storage.getItem(seenKey(campaignId)));
  if (opened.every((id) => before.has(id))) return before;
  const next = [...new Set([...before, ...opened])].slice(-SEEN_MAX);
  storage.setItem(seenKey(campaignId), JSON.stringify(next));
  return new Set(next);
}

/** Documents a player has received and not opened yet */
export const unreadIds = (outline: readonly Pick<ContentOutline, 'id' | 'kind'>[], seen: ReadonlySet<string>): string[] =>
  outline.filter((row) => row.kind === 'document' && !seen.has(row.id)).map((row) => row.id);
