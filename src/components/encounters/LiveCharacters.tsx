/**
 * Characters of an open encounters page as DM roles and their owners change
 * them: a new sheet counts from the next action on, without loading the page
 * again. It waits while a dialog or the encounter wizard is open, so an
 * attack or a rest ends with the values it was opened with. The play states
 * (hit points, slots) don't come from here (OwnCharacterLinks.tsx). Loaded
 * when the first change arrived, shows nothing.
 */
import { useCallback, useEffect, useRef } from 'react';
import { fetchCampaignRecords, fetchOwnCharacters } from '../../lib/characters/client';
import { freshRecords } from '../../lib/characters/freshRecords';
import { untilCalm } from '../../lib/ui/calm';
import { ENCOUNTER_PARAM, type HeldCharacters } from './encounterPages';

const busy = () => document.querySelector('dialog[open]') !== null || new URLSearchParams(window.location.search).has(ENCOUNTER_PARAM);

interface LiveCharactersProps {
  campaignId: string;
  /** The reader has characters of their own here */
  own: boolean;
  /** Loads anew whenever it goes up */
  look: number;
  onFresh: (next: (held: HeldCharacters) => HeldCharacters) => void;
}

export default function LiveCharacters({ campaignId, own, look, onFresh }: LiveCharactersProps) {
  const loads = useRef(0);
  const reload = useCallback(async () => {
    const load = ++loads.current;
    try {
      const [records, ownRecords] = await Promise.all([fetchCampaignRecords(campaignId), own ? fetchOwnCharacters() : []]);
      await untilCalm(busy);
      // A newer answer is on its way
      if (load !== loads.current) return;
      onFresh((held) => {
        const next = { records: freshRecords(held.records, records), ownRecords: freshRecords(held.ownRecords, ownRecords) };
        return next.records === held.records && next.ownRecords === held.ownRecords ? held : next;
      });
    } catch (err) {
      console.error('[encounters] Loading the changed characters failed:', err);
    }
  }, [campaignId, own, onFresh]);
  useEffect(() => void reload(), [look, reload]);
  return null;
}
