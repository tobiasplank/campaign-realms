/**
 * Tells a Dungeon Master that a player gave a paper to one of their NPCs
 * (plan 20261221_plan_next_stage/07, phase 3): a number at the menu entry
 * "Documents" until the paper was opened on this device, and a short message
 * when one arrives. The server never learns that an NPC was meant, so the
 * browser looks, once the vault is unlocked in this tab. Renders nothing.
 */
import { useCallback, useEffect, useRef } from 'react';
import { useDmAutomat } from '../campaign/workspace/useDmAutomat';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/documents';
import { npcPapers } from '../../lib/documents/npcPapers';
import { SEEN_EVENT, parseSeen, seenKey } from '../../lib/documents/seen';
import { showToast } from '../../lib/ui/toast';

const TABLES = ['campaign_document_steps'] as const;

export default function NpcPapers({ lang, userId, campaignId }: { lang: Locale; userId: string; campaignId: string }) {
  /** Steps that brought a paper to an NPC; null before the first look */
  const arrived = useRef<string[] | null>(null);
  const seen = useCallback(() => parseSeen(window.localStorage.getItem(seenKey(campaignId))), [campaignId]);
  const show = useCallback(() => {
    if (!arrived.current) return;
    const opened = seen();
    window.dispatchEvent(new CustomEvent('realm:ribbon-badge', { detail: { id: 'ribbon-documents', open: arrived.current.filter((id) => !opened.has(id)).length } }));
  }, [seen]);
  useDmAutomat(userId, campaignId, TABLES, async (keys, identity) => {
    const before = arrived.current;
    try {
      arrived.current = await npcPapers(campaignId, keys, identity);
    } catch (err) {
      console.error('[documents] Looking for papers of NPCs failed:', err instanceof Error ? err.name : 'unknown');
      return;
    }
    show();
    const opened = seen();
    if (before && arrived.current.some((id) => !before.includes(id) && !opened.has(id))) showToast(getTranslations(lang).documents.npcArrived);
  });
  useEffect(() => {
    // The storage event comes from the member's other tabs
    const elsewhere = (event: StorageEvent) => {
      if (event.key === seenKey(campaignId)) show();
    };
    window.addEventListener(SEEN_EVENT, show);
    window.addEventListener('storage', elsewhere);
    return () => {
      window.removeEventListener(SEEN_EVENT, show);
      window.removeEventListener('storage', elsewhere);
    };
  }, [show, campaignId]);
  return null;
}
