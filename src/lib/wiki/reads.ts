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

export interface WikiRead {
  contentId: string;
  readAt: string;
}

const readsUrl = (campaignId: string) => `/api/campaigns/${campaignId}/wiki-reads`;

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...init.headers } });
  const body = (await response.json().catch(() => ({}))) as { success?: boolean; error?: string } & T;
  if (!response.ok || body.success === false) throw new Error(body.error ?? response.statusText);
  return body;
}

/** Last read time per entry id */
export async function fetchWikiReads(campaignId: string): Promise<Map<string, string>> {
  const { reads } = await request<{ reads: WikiRead[] }>(readsUrl(campaignId));
  return new Map(reads.map((read) => [read.contentId, read.readAt]));
}

/** Marks an entry read now; returns the server's time */
export async function markWikiRead(campaignId: string, contentId: string): Promise<string> {
  const { readAt } = await request<{ readAt: string }>(readsUrl(campaignId), { method: 'POST', body: JSON.stringify({ contentId }) });
  return readAt;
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
