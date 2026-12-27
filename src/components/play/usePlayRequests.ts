/**
 * Play requests in the owner's browser (src/lib/play/requests.ts): changes
 * DM roles made on the sheet are applied to the play state, asked rolls wait
 * as a queue for the roll dialog. Applied and unreadable requests are
 * deleted, a change only once the play state that holds it is stored: until
 * then nothing else has it. Nothing is applied twice.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { applyPlayPatch, deletePlayRequests, fetchPlayRequests, openPlayRequest, type PlayRequestBody, type RollAsk } from '../../lib/play/requests';
import type { CharacterPlayState } from '../../lib/play/state';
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

/** What failed (loading requests, removing what is stored) is tried again after this, then after twice as long, up to the second */
const AGAIN_MS = 2_000;
const AGAIN_MAX_MS = 120_000;

export function useOwnerPlayRequests({
  link,
  stateKey,
  state,
  update,
  enabled,
  settled,
  changedText,
}: {
  link: PlayRequestLink | null;
  /** Key of the stored play state; requests need it */
  stateKey: { key: Uint8Array; keyVersion: number } | null;
  state: CharacterPlayState;
  update: (next: CharacterPlayState, repeated?: boolean) => void;
  enabled: boolean;
  /** Every change of the play state is stored (`usePlayState`) */
  settled: boolean;
  /** Toast after applying changes */
  changedText: string;
}): { asks: AskedRoll[]; dismiss: (id: string) => void } {
  const active = enabled && link !== null && stateKey !== null;
  const [run, setRun] = useState(0);
  const [asks, setAsks] = useState<AskedRoll[]>([]);
  /** Changes taken over, but not yet stored */
  const [taken, setTaken] = useState<string[]>([]);
  const seen = useRef(new Set<string>());
  const latest = useRef(state);
  latest.current = state;
  const reload = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(link?.campaignId ?? null, REQUEST_TABLES, reload, { enabled: active, throttleMs: 300, catchUp: true });

  // One pass at a time; a signal during a pass runs another one afterwards
  const running = useRef(false);
  const again = useRef(false);
  /** A request may be all there is: no other signal would load it once the network is back */
  const retry = useRef<{ timer: number | null; wait: number }>({ timer: null, wait: AGAIN_MS });
  const pass = useRef<() => Promise<void>>(async () => {});
  pass.current = async () => {
    if (!active || !link || !stateKey) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    if (retry.current.timer !== null) window.clearTimeout(retry.current.timer);
    retry.current.timer = null;
    try {
      const stored = (await fetchPlayRequests(link.characterId)).filter((item) => !seen.current.has(item.id));
      // All are opened first: from the state now to the changed one nothing may come between
      const opened: { id: string; body: PlayRequestBody | null }[] = [];
      for (const item of stored) opened.push({ id: item.id, body: await openPlayRequest(stateKey.key, link.characterId, stateKey.keyVersion, item) });
      let next = latest.current;
      let changed = 0;
      const done: string[] = [];
      const changes: string[] = [];
      const rolls: AskedRoll[] = [];
      for (const { id, body } of opened) {
        seen.current.add(id);
        if (body?.kind === 'change') {
          const applied = applyPlayPatch(next, body.patch, body.merge);
          // A change that changes nothing isn't stored (no save back to the DM roles)
          if (applied && JSON.stringify(applied) !== JSON.stringify(next)) {
            next = applied;
            changed += 1;
          }
          changes.push(id);
        } else if (body?.kind === 'roll') {
          // Rolls stay stored until the player rolled or declined (reloading keeps them)
          rolls.push({ id, roll: body.roll });
        } else {
          done.push(id);
        }
      }
      if (changed > 0) {
        // Another device of the player may have applied them too
        update(next, true);
        showToast(changedText, 'info');
      }
      if (changes.length > 0) setTaken((current) => [...current, ...changes]);
      if (rolls.length > 0) setAsks((current) => [...current, ...rolls]);
      await deletePlayRequests(link.characterId, done);
      retry.current.wait = AGAIN_MS;
    } catch (err) {
      console.error('[play] Loading play requests failed:', err);
      const { wait } = retry.current;
      if (wait <= AGAIN_MAX_MS) retry.current = { timer: window.setTimeout(() => void pass.current(), wait), wait: wait * 2 };
    } finally {
      running.current = false;
      if (again.current) {
        again.current = false;
        void pass.current();
      }
    }
  };

  useEffect(() => {
    // A signal means the server is there again
    retry.current.wait = AGAIN_MS;
    void pass.current();
  }, [active, run]);
  useEffect(
    () => () => {
      if (retry.current.timer !== null) window.clearTimeout(retry.current.timer);
      retry.current = { timer: null, wait: Infinity };
    },
    [],
  );

  useEffect(() => {
    if (!settled || taken.length === 0 || !link) return;
    setTaken([]);
    // One that stays would set its old values again when the sheet is opened next
    const remove = (wait: number) =>
      deletePlayRequests(link.characterId, taken).catch((err) => {
        console.error('[play] Removing changes that are stored failed:', err);
        if (wait <= AGAIN_MAX_MS) window.setTimeout(() => void remove(wait * 2), wait);
      });
    void remove(AGAIN_MS);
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
