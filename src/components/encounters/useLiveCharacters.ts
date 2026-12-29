/**
 * Characters of an open encounters page as they are now: a sheet that its
 * owner or a DM role changed counts from the next action on, and a character
 * finished or brought into the campaign meanwhile can take part, without
 * loading the page again. It waits while a dialog or the encounter wizard is
 * open, so an attack or a rest ends with the values it was opened with. The
 * play states (hit points, slots) don't come from here (OwnCharacterLinks.tsx).
 */
import { useCallback, useRef, useState } from 'react';
import type { PageCharacters } from '../../lib/encounters/newerCharacters';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { untilCalm } from '../../lib/ui/calm';
import { ENCOUNTER_PARAM } from './encounterPages';

/** Changes with every stored section, so also with every hit point */
const TABLES = ['characters'] as const;

const busy = () => document.querySelector('dialog[open]') !== null || new URLSearchParams(window.location.search).has(ENCOUNTER_PARAM);

export function useLiveCharacters(campaignId: string, userId: string, { records, ownRecords }: PageCharacters, enabled: boolean): PageCharacters {
  const [held, setHeld] = useState<PageCharacters>({ records, ownRecords });
  const latest = useRef(held);
  // One look at a time: what changes meanwhile, or while a dialog holds the page, is asked for afterwards
  const looking = useRef(false);
  const again = useRef(false);
  const look = useCallback(async () => {
    again.current = true;
    if (looking.current) return;
    looking.current = true;
    while (again.current) {
      again.current = false;
      try {
        const { newerCharacters } = await import('../../lib/encounters/newerCharacters');
        const take = await newerCharacters(campaignId, userId, latest.current);
        if (!take) continue;
        await untilCalm(busy);
        latest.current = take(latest.current);
        setHeld(latest.current);
      } catch (err) {
        console.error('[encounters] Loading the changed characters failed:', err);
      }
    }
    looking.current = false;
  }, [campaignId, userId]);
  useRealtime(campaignId, TABLES, () => void look(), { throttleMs: 2000, enabled, catchUp: true });
  return held;
}
