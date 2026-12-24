/**
 * Which documents a player has opened, kept on the device (plan
 * 20261221_plan_next_stage/07, phase 2; `src/lib/documents/seen.ts`). Own
 * papers were never unread; a sealed one stays new until its seal is broken.
 */
import { useCallback, useEffect, useState } from 'react';
import type { OpenDocument } from '../../lib/documents';
import { SEEN_EVENT, parseSeen, seenKey } from '../../lib/documents/seen';

interface Input {
  campaignId: string;
  userId: string;
  isDm: boolean;
  documents: readonly OpenDocument[] | null;
  /** The document that lies open */
  selected: string | null;
}

/** Returns whether a document is new to the reader */
export function useSeenDocuments({ campaignId, userId, isDm, documents, selected }: Input): (document: OpenDocument) => boolean {
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => parseSeen(window.localStorage.getItem(seenKey(campaignId))));
  useEffect(() => {
    if (!documents || isDm) return;
    const read = documents.filter((document) => document.record.creatorId === userId || (document.id === selected && document.inside.state === 'open')).map((document) => document.id);
    setSeen((before) => {
      if (read.every((id) => before.has(id))) return before;
      const next = new Set([...before, ...read]);
      window.localStorage.setItem(seenKey(campaignId), JSON.stringify([...next].slice(-500)));
      return next;
    });
  }, [documents, selected, isDm, userId, campaignId]);
  const loaded = documents !== null;
  useEffect(() => {
    if (loaded) window.dispatchEvent(new Event(SEEN_EVENT));
  }, [loaded, documents, seen]);
  return useCallback((document: OpenDocument) => !isDm && document.record.creatorId !== userId && !seen.has(document.id), [seen, userId, isDm]);
}
