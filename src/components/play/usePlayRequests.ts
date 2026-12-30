/**
 * Play requests in the owner's browser (src/lib/play/requests.ts): changes
 * DM roles made on the sheet are applied to the play state, asked rolls wait
 * as a queue for the roll dialog. Applied and unreadable requests are
 * deleted, a change only once the play state that holds it is stored: until
 * then nothing else has it. Nothing is applied twice.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { bookedChanges, forgetBooked, rememberBooked } from '../../lib/play/bookedChanges';
import { applyPlayPatch, deletePlayRequests, fetchPlayRequests, openPlayRequest, type PlayRequestBody, type RollAsk } from '../../lib/play/requests';
import type { CharacterPlayState, PlayLimits } from '../../lib/play/state';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { showToast } from '../../lib/ui/toast';
import type { PlayStateStore } from './usePlayState';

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
  limits,
  update,
  taken,
  enabled,
  settled,
  changedText,
}: {
  link: PlayRequestLink | null;
  /** Key of the stored play state; requests need it */
  stateKey: { key: Uint8Array; keyVersion: number } | null;
  state: CharacterPlayState;
  limits: PlayLimits;
  update: (next: CharacterPlayState, repeated?: boolean) => void;
  /** What the page last took over from another device (`usePlayState`) */
  taken: PlayStateStore['taken'];
  enabled: boolean;
  /** Every change of the play state is stored (`usePlayState`) */
  settled: boolean;
  /** Toast after applying changes */
  changedText: string;
}): { asks: AskedRoll[]; dismiss: (id: string) => void; idle: boolean } {
  const active = enabled && link !== null && stateKey !== null;
  const [run, setRun] = useState(0);
  const [asks, setAsks] = useState<AskedRoll[]>([]);
  /** Changes taken over, but not yet stored */
  const [applied, setApplied] = useState<string[]>([]);
  /** What waited was looked through */
  const [passed, setPassed] = useState(false);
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
    const started = Date.now();
    try {
      const stored = (await fetchPlayRequests(link.characterId)).filter((item) => !seen.current.has(item.id));
      // All are opened first: from the state now to the changed one nothing may come between
      const opened: { id: string; body: PlayRequestBody | null }[] = [];
      for (const item of stored) opened.push({ id: item.id, body: await openPlayRequest(stateKey.key, link.characterId, stateKey.keyVersion, item) });
      const booking = opened.some(({ body }) => body?.kind === 'change' && body.result) ? await import('../../lib/encounters/handedOver') : null;
      // The state another device stored may hold these changes and what came after them; that device is about to remove them
      if (opened.length > 0 && taken.current.at > started - AGAIN_MS) {
        if (retry.current.wait <= AGAIN_MAX_MS) retry.current.timer = window.setTimeout(() => void pass.current(), AGAIN_MS);
        return;
      }
      const booked = bookedChanges(link.characterId);
      let next = latest.current;
      let changed = 0;
      const done: string[] = [];
      const changes: string[] = [];
      const rolls: AskedRoll[] = [];
      for (const { id, body } of opened) {
        seen.current.add(id);
        if (booked.has(id)) {
          // Stored already, only its removal failed: its old values must not come over what changed since
          changes.push(id);
        } else if (body?.kind === 'change') {
          const patched = body.result && body.fight && booking ? booking.takeOver(next, limits, body.fight, body.result) : applyPlayPatch(next, body.patch, body.merge);
          // It leads to no valid state: the DM role has to learn that it doesn't count
          if (!patched) {
            done.push(id);
            continue;
          }
          // A change that changes nothing isn't stored (no save back to the DM roles)
          if (JSON.stringify(patched) !== JSON.stringify(next)) {
            next = patched;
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
      if (changes.length > 0) setApplied((current) => [...current, ...changes]);
      if (rolls.length > 0) setAsks((current) => [...current, ...rolls]);
      await deletePlayRequests(link.characterId, done, false);
      retry.current.wait = AGAIN_MS;
      setPassed(true);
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
    if (!settled || applied.length === 0 || !link) return;
    setApplied([]);
    rememberBooked(link.characterId, applied);
    const remove = (wait: number) =>
      deletePlayRequests(link.characterId, applied, true)
        .then(() => forgetBooked(link.characterId, applied))
        .catch((err) => {
          console.error('[play] Removing changes that are stored failed:', err);
          if (wait <= AGAIN_MAX_MS) window.setTimeout(() => void remove(wait * 2), wait);
        });
    void remove(AGAIN_MS);
  }, [settled, applied, link]);

  const dismiss = useCallback(
    (id: string) => {
      setAsks((current) => current.filter((ask) => ask.id !== id));
      if (link) void deletePlayRequests(link.characterId, [id], true).catch((err) => console.error('[play] Removing a roll request failed:', err));
    },
    [link],
  );
  // Without the right to store, nothing is left to do here
  return { asks, dismiss, idle: !active || (passed && applied.length === 0 && settled) };
}
