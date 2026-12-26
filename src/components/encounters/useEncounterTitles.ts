/** Encounter titles for the campaign log and dashboard, opened in the browser (src/lib/encounters/titles.ts) */
import { useEffect, useState } from 'react';
import type { Identity } from '../../lib/crypto/identity';
import { loadEncounterTitles } from '../../lib/encounters/titles';
import { useCampaignKeys } from '../campaign/workspace/useCampaignKeys';

const EMPTY: ReadonlyMap<string, string> = new Map();

/** Encounter titles, opened once a log entry names an encounter, and again with new keys */
export function useEncounterTitles(campaignId: string, identity: Identity, needed: boolean): ReadonlyMap<string, string> {
  const [titles, setTitles] = useState(EMPTY);
  const { keys } = useCampaignKeys(campaignId, needed ? identity : null);
  useEffect(() => {
    if (!needed || !keys) return;
    let active = true;
    loadEncounterTitles(campaignId, identity)
      .then((loaded) => active && setTitles(loaded))
      .catch((err) => console.warn('[logs] Opening encounter titles failed:', err));
    return () => {
      active = false;
    };
  }, [needed, keys, campaignId, identity]);
  return titles;
}
