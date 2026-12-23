/**
 * Titles and notes DM roles gave to open fights (FB-5), live, by encounter id.
 */
import { useCallback, useEffect, useState } from 'react';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { deleteCampaignContent } from '../../lib/campaignContent/client';
import type { Identity } from '../../lib/crypto/identity';
import type { LoadedEncounter } from '../../lib/encounters/client';
import { spentNotes } from '../../lib/encounters/note';
import { loadEncounterNotes, type OpenNote } from '../../lib/encounters/notes';
import { useRealtime } from '../../lib/realtime/useRealtime';
import type { FightHistory } from './useFightReports';

const TABLES = ['campaign_content'] as const;

/** Null while loading */
export function useEncounterNotes(campaignId: string, keys: CampaignKeys | null, identity: Identity | null) {
  const [notes, setNotes] = useState<ReadonlyMap<string, OpenNote> | null>(null);
  const [run, setRun] = useState(0);
  const reload = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(campaignId, TABLES, reload, { throttleMs: 1000, enabled: keys !== null });
  useEffect(() => {
    if (!keys || !identity) return;
    let active = true;
    loadEncounterNotes(campaignId, keys, identity)
      .then((loaded) => active && setNotes(loaded))
      .catch((err: unknown) => console.error('[encounters] Loading the notes of open fights failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, keys, identity, run]);
  return { notes, reload };
}

/** DM roles: removes notes whose fight ended and whose report has them */
export function useSpentNotes(campaignId: string, notes: ReadonlyMap<string, OpenNote> | null, loaded: LoadedEncounter | null, history: FightHistory | null, keepsReports: boolean): void {
  useEffect(() => {
    if (!notes || !loaded || !history) return;
    const open = new Set([...(loaded.encounter ? [loaded.encounter.id] : []), ...loaded.paused.map((item) => item.id)]);
    for (const id of spentNotes(notes.keys(), { open, reported: history.reports, keepsReports })) {
      const stored = notes.get(id);
      if (stored) deleteCampaignContent(campaignId, stored.handle.id).catch((err: unknown) => console.error('[encounters] Removing the note of an ended fight failed:', err));
    }
  }, [campaignId, notes, loaded, history, keepsReports]);
}
