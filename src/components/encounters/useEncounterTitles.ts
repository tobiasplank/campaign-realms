/** Encounter titles for the campaign log and dashboard, opened in the browser (src/lib/encounters/titles.ts) */
import { useEffect, useState } from 'react';
import type { Identity } from '../../lib/crypto/identity';
import { loadEncounterTitles } from '../../lib/encounters/titles';

/** Encounter titles, opened once a log entry names an encounter */
export function useEncounterTitles(campaignId: string, identity: Identity, needed: boolean): ReadonlyMap<string, string> {
  const [titles, setTitles] = useState<ReadonlyMap<string, string> | null>(null);
  useEffect(() => {
    if (!needed || titles !== null) return;
    loadEncounterTitles(campaignId, identity)
      .then(setTitles)
      .catch((err) => {
        console.warn('[logs] Opening encounter titles failed:', err);
        setTitles(new Map());
      });
  }, [needed, titles, campaignId, identity]);
  return titles ?? EMPTY;
}

const EMPTY: ReadonlyMap<string, string> = new Map();
