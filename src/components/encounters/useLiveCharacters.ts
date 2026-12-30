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
import { ENCOUNTER_PARAM } from './encounterPages';

/** The first changes with every stored section, so also with every hit point; the second when DM roles may read another one */
const TABLES = ['characters', 'character_key_grants'] as const;

/** The code that follows the characters; the page asks for it early, as the first change may come without network */
export const loadWatch = () => import('../../lib/encounters/newerCharacters');

const NONE: ReadonlyMap<string, number> = new Map();

const busy = () => document.querySelector('dialog[open]') !== null || new URLSearchParams(window.location.search).has(ENCOUNTER_PARAM);

export function useLiveCharacters(campaignId: string, userId: string, { records, ownRecords, isDm }: PageCharacters & { isDm: boolean }, enabled: boolean): PageCharacters & { plays: ReadonlyMap<string, number> } {
  const [held, setHeld] = useState<PageCharacters>({ records, ownRecords });
  const latest = useRef(held);
  // DM roles: the revision of each play state, for what others wear (WornSheets.tsx)
  const [plays, setPlays] = useState<ReadonlyMap<string, number>>(NONE);
  const watch = useRef<Promise<() => Promise<void>> | null>(null);
  const look = useCallback(() => {
    watch.current ??= loadWatch().then(({ characterWatch }) =>
      characterWatch(campaignId, userId, {
        held: () => latest.current,
        onPlays: isDm ? setPlays : null,
        onNewer: (next) => setHeld((latest.current = next)),
        busy,
      }),
    );
    watch.current
      .then((again) => again())
      .catch((err: unknown) => {
        console.error('[encounters] Loading what follows the characters failed:', err);
        watch.current = null;
      });
  }, [campaignId, userId, isDm]);
  useRealtime(campaignId, TABLES, look, { throttleMs: 2000, enabled, catchUp: true });
  return { ...held, plays };
}
