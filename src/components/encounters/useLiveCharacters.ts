/**
 * Characters of an open encounters page as DM roles and their owners change
 * them: a new sheet counts from the next action on, without loading the page
 * again. It waits while a dialog or the encounter wizard is open, so an
 * attack or a rest ends with the values it was opened with. The play states
 * (hit points, slots) don't come from here (OwnCharacterLinks.tsx).
 */
import { useCallback, useRef, useState } from 'react';
import { fetchCampaignRecords, fetchOwnCharacters } from '../../lib/characters/client';
import { freshRecords } from '../../lib/characters/freshRecords';
import type { CampaignCharacterRecord, CharacterRecord } from '../../lib/characters/wire';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { untilCalm } from '../../lib/ui/calm';
import { ENCOUNTER_PARAM } from './encounterPages';

/** An edit that was taken over leaves this table */
const TABLES = ['character_edits'] as const;

const busy = () => document.querySelector('dialog[open]') !== null || new URLSearchParams(window.location.search).has(ENCOUNTER_PARAM);

export function useLiveCharacters(campaignId: string, initial: { records: CampaignCharacterRecord[]; ownRecords: CharacterRecord[] }, enabled: boolean) {
  const [held, setHeld] = useState(initial);
  const loads = useRef(0);
  const own = initial.ownRecords.length > 0;
  const reload = useCallback(async () => {
    const load = ++loads.current;
    try {
      const [records, ownRecords] = await Promise.all([fetchCampaignRecords(campaignId), own ? fetchOwnCharacters() : []]);
      await untilCalm(busy);
      // A newer answer is on its way
      if (load !== loads.current) return;
      setHeld((now) => {
        const next = { records: freshRecords(now.records, records), ownRecords: freshRecords(now.ownRecords, ownRecords) };
        return next.records === now.records && next.ownRecords === now.ownRecords ? now : next;
      });
    } catch (err) {
      console.error('[encounters] Loading the changed characters failed:', err);
    }
  }, [campaignId, own]);
  useRealtime(campaignId, TABLES, (signals) => {
    if (signals.length === 0 || signals.some(({ op }) => op === 'DELETE')) void reload();
  }, { throttleMs: 1500, enabled });
  return held;
}
