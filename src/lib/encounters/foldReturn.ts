/**
 * The way from a pursuit back into the fight in the state of an encounter
 * (plan documentation/20261221_plan_next_stage/05_pursuits_and_factions.md,
 * phase 5, house rule): one event ends the pursuit, says who fights on and
 * whose turn it is, so a lost connection or a second window never leaves half
 * of it. Changes the fold it is given.
 */
import type { ChaseOffEvent } from './events';
import { find, reorder, type Fold } from './fold';
import { place, setInitiative } from './foldArrivals';
import { beginTurn, endTrack } from './foldTrack';
import { fightersAfter } from './returnToFight';
import { nextTurn } from './turns';

/** Ends the pursuit; with `fight` whoever fights on is back, everyone else on the track stays out. Nothing happens once it is over */
export function endPursuit(fold: Fold, event: ChaseOffEvent, seq: number): void {
  const { state } = fold;
  const { track } = state;
  if (!track) return;
  const fighters = event.fight ? new Set(fightersAfter(state, new Map(event.fates?.map(({ pid, fate }) => [pid, fate]))).map((item) => item.pid)) : null;
  // Whoever ran with others had its turn with theirs, also once the plain order counts again
  for (const { pid } of track.runners.filter((runner) => runner.led === state.round)) {
    const item = find(fold, pid);
    if (item) item.acted = state.round;
  }
  endTrack(fold, event, seq);
  if (!fighters) return;
  const late = new Map((event.arrives ?? []).filter(([pid, round]) => round > state.round && fighters.has(pid) && track.runners.some((runner) => runner.pid === pid)));
  // A fight needs somebody who is there
  if (late.size === fighters.size) late.clear();
  for (const { pid } of track.runners) {
    const item = find(fold, pid);
    if (!item) continue;
    place(fold, item, !fighters.has(pid) || late.has(pid));
    item.arrives = late.get(pid) ?? null;
  }
  /** Whoever is there when the fight goes on */
  const isThere = (pid: string) => fighters.has(pid) && !late.has(pid);
  let rolled = false;
  for (const [pid, die, mod] of event.rolls ?? []) {
    const item = fighters.has(pid) ? find(fold, pid) : undefined;
    if (!item) continue;
    setInitiative(item, { value: die + mod, dice: [die], mod });
    rolled = true;
  }
  if (rolled) {
    // An order set by hand would hold the new values back
    fold.fixed = [];
    reorder(fold);
  }
  if (state.turn === null) return;
  if (rolled || track.closing) {
    const first = state.combatants.find((item) => isThere(item.pid) && item.initiative !== null);
    if (first) beginTurn(fold, { pid: first.pid, round: state.round + 1 }, seq);
  } else if (fighters.size > 0 && !isThere(state.turn)) {
    const next = nextTurn(state);
    if (next) beginTurn(fold, next, seq);
  }
}
