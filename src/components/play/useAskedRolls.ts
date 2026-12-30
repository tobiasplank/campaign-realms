/**
 * The rolls DM roles ask for (src/lib/play/requests.ts) as they wait on the
 * server: every window of the owner shows the same list. One that is rolled,
 * declined or withdrawn leaves it everywhere, and only the window that takes
 * it off the server rolls it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchPlayRequests, openPlayRequest, takeRollRequest, type RollAsk } from '../../lib/play/requests';
import { useRealtime } from '../../lib/realtime/useRealtime';
import type { PlayRequestLink } from './usePlayRequests';

const TABLES = ['character_play_requests'] as const;
const AGAIN_MS = 2_000;
const AGAIN_MAX_MS = 120_000;

export interface AskedRoll {
  id: string;
  roll: RollAsk;
}

export interface AskedRollList {
  /** Oldest first */
  asks: readonly AskedRoll[];
  /** They were loaded once */
  loaded: boolean;
  /** Takes one off the list; false when it was gone. Throws when the server did not answer: it may still wait */
  take: (id: string) => Promise<boolean>;
}

export function useAskedRolls({ link, stateKey, enabled }: { link: PlayRequestLink | null; stateKey: { key: Uint8Array; keyVersion: number } | null; enabled: boolean }): AskedRollList {
  const characterId = link?.characterId ?? null;
  const active = enabled && stateKey !== null;
  const [asks, setAsks] = useState<readonly AskedRoll[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [run, setRun] = useState(0);
  const opened = useRef(new Map<string, RollAsk>());
  const gone = useRef(new Set<string>());
  useRealtime(link?.campaignId ?? null, TABLES, () => setRun((count) => count + 1), { enabled: active && link !== null, throttleMs: 300, catchUp: true });

  useEffect(() => {
    if (!active || !characterId || !stateKey) return;
    let here = true;
    let timer: number | null = null;
    const look = async (wait: number) => {
      try {
        const list: AskedRoll[] = [];
        for (const stored of await fetchPlayRequests(characterId)) {
          if (stored.kind !== 'roll' || gone.current.has(stored.id)) continue;
          let roll = opened.current.get(stored.id);
          if (!roll) {
            const body = await openPlayRequest(stateKey.key, characterId, stateKey.keyVersion, stored);
            // The page that stores the play state removes what can't be read (usePlayRequests.ts)
            if (body?.kind !== 'roll') continue;
            opened.current.set(stored.id, (roll = body.roll));
          }
          list.push({ id: stored.id, roll });
        }
        if (!here) return;
        // Taken while this was loading
        const left = list.filter(({ id }) => !gone.current.has(id));
        setAsks((current) => (current.length === left.length && current.every(({ id }, index) => id === left[index]?.id) ? current : left));
        setLoaded(true);
      } catch (err) {
        console.error('[play] Loading asked rolls failed:', err);
        if (here && wait <= AGAIN_MAX_MS) timer = window.setTimeout(() => void look(wait * 2), wait);
      }
    };
    void look(AGAIN_MS);
    return () => {
      here = false;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [active, characterId, stateKey, run]);

  const take = useCallback(
    async (id: string) => {
      if (!characterId) return false;
      const taken = await takeRollRequest(characterId, id);
      gone.current.add(id);
      setAsks((current) => current.filter((ask) => ask.id !== id));
      return taken;
    },
    [characterId],
  );
  return { asks, loaded, take };
}
