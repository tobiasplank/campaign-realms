/**
 * Comments on wiki entries (phase P4c). A comment is campaign content of
 * kind 'wiki_comment' written by any member. The entry it belongs to lives
 * in the ciphertext only. Its key always reaches the DM key:
 *
 *   everyone  'party'    under the campaign key
 *   DM only   'selected' DM key plus the author
 *   party     'selected' DM key plus the author and the players of the
 *                        party's active members
 */
import type { ContentHandle } from '../campaignContent/client';
import type { ContentRecord } from '../campaignContent/wire';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const WIKI_COMMENT_LIMITS = { text: 2000 } as const;

/** 'all', 'dm' or 'p:<party id>' */
export type WikiCommentAudience = 'all' | 'dm' | `p:${string}`;

export interface WikiCommentPayload {
  v: 1;
  entryId: string;
  text: string;
  audience: WikiCommentAudience;
}

export interface OpenWikiComment {
  id: string;
  payload: WikiCommentPayload;
  handle: ContentHandle;
  record: ContentRecord;
}

export function isCommentAudience(value: unknown): value is WikiCommentAudience {
  if (value === 'all' || value === 'dm') return true;
  return typeof value === 'string' && value.startsWith('p:') && UUID.test(value.slice(2));
}

export function parseWikiComment(value: unknown): WikiCommentPayload | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (raw.v !== 1 || typeof raw.entryId !== 'string' || !UUID.test(raw.entryId)) return null;
  if (typeof raw.text !== 'string') return null;
  const text = raw.text.trim();
  if (!text || text.length > WIKI_COMMENT_LIMITS.text) return null;
  if (!isCommentAudience(raw.audience)) return null;
  return { v: 1, entryId: raw.entryId, text, audience: raw.audience };
}

/** Comments of one entry, oldest first */
export function commentsOf(comments: readonly OpenWikiComment[], entryId: string): OpenWikiComment[] {
  return comments.filter((comment) => comment.payload.entryId === entryId).sort((a, b) => a.record.createdAt.localeCompare(b.record.createdAt));
}
