/**
 * Counts the documents a player has not opened yet and shows the number at
 * the menu entry "Documents" (plan 20261221_plan_next_stage/07). What was
 * opened stands only on the device, so the browser counts, once the page has
 * nothing else to do. Papers of their own (`own`) are never new, also on a
 * device that has not shown them yet.
 */
import { useCallback, useEffect } from 'react';
import { fetchContentOutline } from '../../lib/campaignContent/client';
import { SEEN_EVENT, parseSeen, seenKey, unreadIds } from '../../lib/documents/seen';
import { useRealtime } from '../../lib/realtime/useRealtime';

// A signal doesn't tell which kind changed, so every save in the campaign arrives here: the number may lag a few seconds behind
const TABLES = ['campaign_content'] as const;

export default function UnreadDocuments({ campaignId, own }: { campaignId: string; own: readonly string[] }) {
  const count = useCallback(() => {
    fetchContentOutline(campaignId, 'document').then(
      (outline) => {
        const open = unreadIds(outline, new Set([...own, ...parseSeen(window.localStorage.getItem(seenKey(campaignId)))])).length;
        window.dispatchEvent(new CustomEvent('realm:ribbon-badge', { detail: { id: 'ribbon-documents', open } }));
      },
      (err: unknown) => console.error('[documents] Counting the unread documents failed:', err instanceof Error ? err.name : 'unknown'),
    );
  }, [campaignId, own]);
  useEffect(() => {
    count();
    // The storage event comes from the member's other tabs
    const elsewhere = (event: StorageEvent) => {
      if (event.key === seenKey(campaignId)) count();
    };
    window.addEventListener(SEEN_EVENT, count);
    window.addEventListener('storage', elsewhere);
    return () => {
      window.removeEventListener(SEEN_EVENT, count);
      window.removeEventListener('storage', elsewhere);
    };
  }, [count, campaignId]);
  useRealtime(campaignId, TABLES, count, { throttleMs: 10_000 });
  return null;
}
