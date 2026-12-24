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

const TABLES = ['campaign_content'] as const;

export default function UnreadDocuments({ campaignId, own }: { campaignId: string; own: readonly string[] }) {
  const count = useCallback(() => {
    fetchContentOutline(campaignId).then(
      (outline) => {
        const open = unreadIds(outline, new Set([...own, ...parseSeen(window.localStorage.getItem(seenKey(campaignId)))])).length;
        window.dispatchEvent(new CustomEvent('realm:ribbon-badge', { detail: { id: 'ribbon-documents', open } }));
      },
      (err: unknown) => console.error('[documents] Counting the unread documents failed:', err instanceof Error ? err.name : 'unknown'),
    );
  }, [campaignId, own]);
  useEffect(() => {
    count();
    window.addEventListener(SEEN_EVENT, count);
    return () => window.removeEventListener(SEEN_EVENT, count);
  }, [count]);
  useRealtime(campaignId, TABLES, count, { throttleMs: 1500 });
  return null;
}
