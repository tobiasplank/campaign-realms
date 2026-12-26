/**
 * Play requests in the owner's browser (src/lib/play/requests.ts): changes
 * DM roles made on the sheet are applied to the play state, asked rolls wait
 * as a queue for the roll dialog. Applied and unreadable requests are
 * deleted, a fight a DM role handed over only once the play state that holds
 * it is stored; nothing is applied twice.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { applyPlayPatch, deletePlayRequests, fetchPlayRequests, openPlayRequest, type PlayRequestBody, type RollAsk } from '../../lib/play/requests';
import type { CharacterPlayState, PlayLimits } from '../../lib/play/state';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { showToast } from '../../lib/ui/toast';

const REQUEST_TABLES = ['character_play_requests'] as const;

export interface PlayRequestLink {
  campaignId: string;
  characterId: string;
}

export interface AskedRoll {
  id: string;
  roll: RollAsk;
}

export function useOwnerPlayRequests({
  link,
  stateKey,
  state,
  limits,
  update,
  enabled,
  settled,
  changedText,
}: {
  link: PlayRequestLink | null;
  /** Key of the stored play state; requests need it */
  stateKey: { key: Uint8Array; keyVersion: number } | null;
  state: CharacterPlayState;
  limits: PlayLimits;
  update: (next: CharacterPlayState) => void;
  enabled: boolean;
  /** Every change of the play state is stored (`usePlayState`) */
  settled: boolean;
  /** Toast after applying changes */
  changedText: string;
}): { asks: AskedRoll[]; dismiss: (id: string) => void } {
  const active = enabled && link !== null && stateKey !== null;
  const [run, setRun] = useState(0);
  const [asks, setAsks] = useState<AskedRoll[]>([]);
  /** Taken over, but not yet stored */
  const [taken, setTaken] = useState<string[]>([]);
  const seen = useRef(new Set<string>());
  const latest = useRef(state);
  latest.current = state;
  const reload = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(link?.campaignId ?? null, REQUEST_TABLES, reload, { enabled: active, throttleMs: 300 });

  // One pass at a time; a signal during a pass runs another one afterwards
  const running = useRef(false);
  const again = useRef(false);
  const pass = useRef<() => Promise<void>>(async () => {});
  pass.current = async () => {
    if (!active || !link || !stateKey) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    try {
      const stored = (await fetchPlayRequests(link.characterId)).filter((item) => !seen.current.has(item.id));
      // All are opened first: from the state now to the changed one nothing may come between
      const opened: { id: string; body: PlayRequestBody | null }[] = [];
      for (const item of stored) opened.push({ id: item.id, body: await openPlayRequest(stateKey.key, link.characterId, stateKey.keyVersion, item) });
      const booking = opened.some(({ body }) => body?.kind === 'change' && body.result) ? await import('../../lib/encounters/handedOver') : null;
      let next = latest.current;
      let changed = 0;
      const done: string[] = [];
      const handed: string[] = [];
      const rolls: AskedRoll[] = [];
      for (const { id, body } of opened) {
        seen.current.add(id);
        if (body?.kind === 'change') {
          const applied = body.result && body.fight && booking ? booking.takeOver(next, limits, body.fight, body.result) : applyPlayPatch(next, body.patch, body.merge);
          // A change that changes nothing isn't stored (no save back to the DM roles)
          if (applied && JSON.stringify(applied) !== JSON.stringify(next)) {
            next = applied;
            changed += 1;
          }
          (body.result ? handed : done).push(id);
        } else if (body?.kind === 'roll') {
          // Rolls stay stored until the player rolled or declined (reloading keeps them)
          rolls.push({ id, roll: body.roll });
        } else {
          done.push(id);
        }
      }
      if (changed > 0) {
        update(next);
        showToast(changedText, 'info');
      }
      if (handed.length > 0) setTaken((current) => [...current, ...handed]);
      if (rolls.length > 0) setAsks((current) => [...current, ...rolls]);
      await deletePlayRequests(link.characterId, done);
    } catch (err) {
      console.error('[play] Loading play requests failed:', err);
    } finally {
      running.current = false;
      if (again.current) {
        again.current = false;
        void pass.current();
      }
    }
  };

  useEffect(() => {
    void pass.current();
  }, [active, run]);

  // What a fight changed exists nowhere else once the fight was deleted, so it goes last
  useEffect(() => {
    if (!settled || taken.length === 0 || !link) return;
    setTaken([]);
    deletePlayRequests(link.characterId, taken).catch((err) => console.error('[play] Removing a handed over fight failed:', err));
  }, [settled, taken, link]);

  const dismiss = useCallback(
    (id: string) => {
      setAsks((current) => current.filter((ask) => ask.id !== id));
      if (link) void deletePlayRequests(link.characterId, [id]).catch((err) => console.error('[play] Removing a roll request failed:', err));
    },
    [link],
  );
  return { asks, dismiss };
}
