/**
 * Play requests in the owner's browser (src/lib/play/requests.ts): changes
 * DM roles made on the sheet are applied to the play state; the rolls they
 * ask for wait on the server for useAskedRolls.ts. Applied and unreadable requests are
 * deleted, a change only once the play state that holds it is stored: until
 * then nothing else has it. Nothing is applied twice.
 *
 * Rests of the whole group go the same way (src/lib/rests/, plan
 * 20261229_plan_shared_rest.md): both are booked in the order in which they
 * happened, so a rest never heals what came after it. Fights that stopped
 * before a rest are booked ahead of it (src/lib/rests/fightsBefore.ts), later
 * ones wait for `rested`.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ALL_SUPPLIES } from '../../lib/campaign/supplyRules';
import { loadSupplies } from '../../lib/campaign/supplyRulesPage';
import { bookedChanges, forgetBooked, rememberBooked } from '../../lib/play/bookedChanges';
import { applyPlayPatch, deletePlayRequests, fetchPlayRequests, openPlayRequest, type PlayRequestBody } from '../../lib/play/requests';
import type { CharacterPlayState, PlayLimits } from '../../lib/play/state';
import { useRealtime } from '../../lib/realtime/useRealtime';
import type { Identity } from '../../lib/crypto/identity';
import { fetchWaitingRests, sendRestAction } from '../../lib/rests/wire';
import type { StartedRest, TakenRest } from '../../lib/rests/take';
import type { RestingCharacter } from '../../lib/rests/waiting';
import { showToast } from '../../lib/ui/toast';
import type { PlayStateStore } from './usePlayState';

const REQUEST_TABLES = ['character_play_requests'] as const;
const REST_TABLES = ['campaign_rests'] as const;

/** Lets the character take part in the rests of the group */
export interface RestTaker extends RestingCharacter {
  identity: Identity;
  /** The sheet took a rest over */
  onRest?: (taken: TakenRest, rest: StartedRest) => void;
}

export interface PlayRequestLink {
  campaignId: string;
  characterId: string;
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
  rests = null,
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
  /** Without it rests of the group go on waiting */
  rests?: RestTaker | null;
}): { idle: boolean; /** No rest from before now can come any more: a fight may be booked on top */ rested: boolean } {
  // Whoever was never played has no state changes could be sealed for, but rests like everyone else
  const active = enabled && link !== null && (stateKey !== null || rests !== null);
  const keyed = stateKey !== null;
  const [run, setRun] = useState(0);
  /** Changes taken over, but not yet stored */
  const [applied, setApplied] = useState<string[]>([]);
  /** What waited was looked through */
  const [passed, setPassed] = useState(false);
  const seen = useRef(new Set<string>());
  const latest = useRef(state);
  latest.current = state;
  const reload = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(link?.campaignId ?? null, REQUEST_TABLES, reload, { enabled: active, throttleMs: 300, catchUp: true });
  const [rested, setRested] = useState(false);
  /** Rests were not asked for since the last signal about them */
  const restsDue = useRef(true);
  const restSignal = useCallback(() => {
    restsDue.current = true;
    setRested(false);
    reload();
  }, [reload]);
  useRealtime(link?.campaignId ?? null, REST_TABLES, restSignal, { enabled: active && rests !== null, throttleMs: 300, catchUp: true });
  /** Rests the state holds, but the server does not know it yet */
  const [takenRests, setTakenRests] = useState<string[]>([]);
  const restTaker = useRef(rests);
  restTaker.current = rests;

  // One pass at a time; a signal during a pass runs another one afterwards
  const running = useRef(false);
  const again = useRef(false);
  /** A request may be all there is: no other signal would load it once the network is back */
  const retry = useRef<{ timer: number | null; wait: number }>({ timer: null, wait: AGAIN_MS });
  const pass = useRef<() => Promise<void>>(async () => {});
  pass.current = async () => {
    if (!active || !link) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    if (retry.current.timer !== null) window.clearTimeout(retry.current.timer);
    retry.current.timer = null;
    const begun = Date.now();
    try {
      const taker = restTaker.current;
      const asksRests = taker !== null && restsDue.current;
      restsDue.current = restsDue.current && !asksRests;
      const [requests, { rests: waiting, supplies }] = await Promise.all([
        stateKey ? fetchPlayRequests(link.characterId) : [],
        asksRests
          ? fetchWaitingRests(link.campaignId, link.characterId)
              .then(async (rests) => ({ rests, supplies: rests.length > 0 ? await loadSupplies(link.campaignId) : ALL_SUPPLIES }))
              .catch((err: unknown) => {
                restsDue.current = true;
                throw err;
              })
          : { rests: [], supplies: ALL_SUPPLIES },
      ]);
      const stored = requests.filter((item) => !seen.current.has(item.id));
      const resting = taker && waiting.length > 0 ? await import('../../lib/rests/waiting') : null;
      const started = resting && taker ? await resting.openWaitingRests(link.campaignId, taker.identity, waiting) : [];
      const before = started.length > 0 && taker ? await import('../../lib/rests/fightsBefore') : null;
      const fights = before && taker ? await before.loadStoppedFights(link.campaignId, link.characterId, taker.identity) : null;
      // All are opened first: from the state now to the changed one nothing may come between
      const opened: { id: string; at: number; body: PlayRequestBody | null }[] = [];
      if (stateKey) for (const item of stored) opened.push({ id: item.id, at: Date.parse(item.createdAt), body: await openPlayRequest(stateKey.key, link.characterId, stateKey.keyVersion, item) });
      if (before && opened.some(({ body }) => body?.kind === 'change' && body.fight)) {
        const ends = await before.fightEnds(link.campaignId);
        for (const item of opened) if (item.body?.kind === 'change' && item.body.fight) item.at = Math.min(item.at, ends.get(item.body.fight) ?? item.at);
        opened.sort((a, b) => a.at - b.at);
      }
      const booking = opened.some(({ body }) => body?.kind === 'change' && body.result) ? await import('../../lib/encounters/handedOver') : null;
      // The state another device stored may hold these changes and what came after them; that device is about to remove them
      if (opened.length + started.length > 0 && taken.current.at > begun - AGAIN_MS) {
        restsDue.current ||= started.length > 0;
        if (retry.current.wait <= AGAIN_MAX_MS) retry.current.timer = window.setTimeout(() => void pass.current(), AGAIN_MS);
        return;
      }
      const booked = bookedChanges(link.characterId);
      let next = latest.current;
      let changed = 0;
      const done: string[] = [];
      const changes: string[] = [];
      const ahead = [...started];
      const facts = started.length > 0 && resting && taker ? resting.restFacts(taker, supplies) : null;
      const held: string[] = [];
      let rest = false;
      /** Rests that started before `until`, the oldest first */
      const takeRests = (until: number) => {
        while (ahead.length > 0 && ahead[0].at <= until && resting && facts) {
          const [waitingRest] = ahead.splice(0, 1);
          held.push(waitingRest.id);
          const result = resting.bookRest(next, limits, waitingRest, facts, link.characterId, (now) => (before && fights ? before.bookStoppedFights(now, limits, fights, waitingRest.at) : now));
          // The state holds it already, only the server didn't hear of it
          if (!result) continue;
          next = result.state;
          taker?.onRest?.(result, waitingRest);
          rest = true;
        }
      };
      for (const { id, at, body } of opened) {
        takeRests(at);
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
        } else if (!body) {
          done.push(id);
        }
      }
      takeRests(Infinity);
      if (changed > 0 || rest) {
        // Another device of the player may have applied them too
        update(next, true);
        if (changed > 0) showToast(changedText, 'info');
      }
      if (held.length > 0) setTakenRests((current) => [...current, ...held]);
      if (!restsDue.current) setRested(true);
      if (changes.length > 0) setApplied((current) => [...current, ...changes]);
      await deletePlayRequests(link.characterId, done, false);
      retry.current.wait = AGAIN_MS;
      setPassed(true);
    } catch (err) {
      console.error('[play] Loading play requests failed:', err);
      const { wait } = retry.current;
      if (wait <= AGAIN_MAX_MS) retry.current = { timer: window.setTimeout(() => void pass.current(), wait), wait: wait * 2 };
      // A fight has to go on even where the rests can't be asked for
      else setRested(true);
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
  }, [active, run, keyed]);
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

  useEffect(() => {
    if (!settled || takenRests.length === 0 || !link) return;
    setTakenRests([]);
    const tell = (wait: number) =>
      sendRestAction(link.campaignId, { action: 'take', characterId: link.characterId, ids: takenRests }).catch((err: unknown) => {
        console.error('[rests] Telling that a rest is stored failed:', err);
        if (wait <= AGAIN_MAX_MS) window.setTimeout(() => void tell(wait * 2), wait);
      });
    void tell(AGAIN_MS);
  }, [settled, takenRests, link]);

  // Without the right to store, nothing is left to do here
  return { idle: !active || (passed && applied.length === 0 && takenRests.length === 0 && settled), rested: !active || rests === null || rested };
}
