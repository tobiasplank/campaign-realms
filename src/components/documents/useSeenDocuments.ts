/**
 * Which documents a player has opened, kept on the device (plan
 * 20261221_plan_next_stage/07, phase 2; `src/lib/documents/seen.ts`). Own
 * papers were never unread; a sealed one stays new until its seal is broken.
 * To DM roles only what a player gave to one of their NPCs is new: the step is
 * remembered, not the paper, which may come back a second time.
 */
import { useCallback, useEffect, useState } from 'react';
import type { OpenDocument } from '../../lib/documents';
import { npcHolder } from '../../lib/documents/place';
import { SEEN_EVENT, parseSeen, rememberSeen, seenKey } from '../../lib/documents/seen';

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
    if (!documents) return;
    const read = isDm
      ? documents.flatMap((document) => (document.id === selected && document.place && npcHolder(document) ? [document.place.id] : []))
      : documents.filter((document) => document.record.creatorId === userId || (document.id === selected && document.inside.state === 'open')).map((document) => document.id);
    // Another tab (the sheet beside the documents) may have opened some since: its entries stay
    const next = rememberSeen(window.localStorage, campaignId, read);
    setSeen((before) => (next.size === before.size && [...next].every((id) => before.has(id)) ? before : next));
  }, [documents, selected, isDm, userId, campaignId]);
  const loaded = documents !== null;
  useEffect(() => {
    if (loaded) window.dispatchEvent(new Event(SEEN_EVENT));
  }, [loaded, documents, seen]);
  return useCallback((document: OpenDocument) => (isDm ? document.place !== null && npcHolder(document) !== null && !seen.has(document.place.id) : document.record.creatorId !== userId && !seen.has(document.id)), [seen, userId, isDm]);
}
