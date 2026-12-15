/**
 * "New for you" in the wiki (phase D2). The read state is per member, not
 * per character: an entry is new when something the member can open (the
 * entry, one of its secret passages, a comment) changed after they last
 * opened it, by someone else. What a single character knows is a separate
 * view (knowledge.ts).
 */
import type { ContentRecord } from '../campaignContent/wire';
import type { OpenWikiComment } from './comments';
import type { OpenWikiItem } from './store';
import { fetchWire, type ErrorFactory } from '../api/client';
import { arr, looseObject, obj, str } from '../api/wire';

export interface WikiRead {
  contentId: string;
  readAt: string;
}

const readsUrl = (campaignId: string) => `/api/campaigns/${campaignId}/wiki-reads`;

const wikiError: ErrorFactory = (status, message) => new Error(message ?? String(status));

/** Last read time per entry id */
export async function fetchWikiReads(campaignId: string): Promise<Map<string, string>> {
  const { reads } = await fetchWire(readsUrl(campaignId), undefined, looseObject({ reads: arr(obj({ contentId: str, readAt: str })) }), wikiError, { requireSuccess: true });
  return new Map(reads.map((read) => [read.contentId, read.readAt]));
}

/** Marks an entry read now; returns the server's time */
export async function markWikiRead(campaignId: string, contentId: string): Promise<string> {
  const init = { method: 'POST', body: JSON.stringify({ contentId }) };
  return (await fetchWire(readsUrl(campaignId), init, looseObject({ readAt: str }), wikiError, { requireSuccess: true })).readAt;
}

/** Latest change of a row by someone else, or null */
const changedByOthers = (record: ContentRecord, userId: string): string | null => (record.author?.id === userId ? null : record.updatedAt);

/**
 * When the reader last got something new in an entry: the entry row, the
 * passages and the comments they can open, each only when someone else
 * changed it last.
 */
export function lastNews(item: OpenWikiItem, comments: readonly OpenWikiComment[], userId: string): string | null {
  let latest: string | null = null;
  const consider = (record: ContentRecord) => {
    const at = changedByOthers(record, userId);
    if (at && (!latest || at > latest)) latest = at;
  };
  consider(item.record);
  for (const fragment of item.fragments) consider(fragment.record);
  for (const comment of comments) if (comment.payload.entryId === item.id) consider(comment.record);
  return latest;
}

/** Ids of entries with something new for the reader */
export function newWikiEntries(items: readonly OpenWikiItem[], comments: readonly OpenWikiComment[], reads: ReadonlyMap<string, string>, userId: string): Set<string> {
  const result = new Set<string>();
  for (const item of items) {
    const news = lastNews(item, comments, userId);
    const read = reads.get(item.id);
    if (news && (!read || Date.parse(news) > Date.parse(read))) result.add(item.id);
  }
  return result;
}
