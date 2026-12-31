/**
 * Combatants who come into the fight in a later round, in the state of an
 * encounter (arrivals.ts says who that is). Changes the fold it is given.
 */
import type { ArriveEvent, InitiativeRoll } from './events';
import { find, reorder, type Fold } from './fold';
import { chaseEnds } from './pursuitState';
import type { Combatant } from './stateTypes';

/** Not on the own turn, which would never end, and not in a pursuit, where places on the track count */
export function mayArrive({ state }: Fold, { pids }: ArriveEvent): boolean {
  return !pids.includes(state.turn ?? '') && !state.track?.runners.some((runner) => pids.includes(runner.pid));
}

/** A DM role says when they come; who is in the fight already leaves it until then */
export function setArrival(fold: Fold, { pids, round }: ArriveEvent, seq: number): void {
  for (const pid of pids) {
    const item = find(fold, pid);
    // Whoever is there already stays, also when it is told to come
    if (!item || (!item.away && round !== null && round <= Math.max(1, fold.state.round))) continue;
    place(fold, item, true);
    item.arrives = round;
  }
  told(fold, pids);
  arrive(fold, seq);
}

/** Whoever's round has begun is there. Secret ones are not among the combatants. */
export function arrive(fold: Fold, seq: number): void {
  const { state } = fold;
  for (const item of state.combatants) {
    if (!item.away || item.arrives === null || item.arrives > state.round) continue;
    comesBack(fold, item, undefined, seq);
    state.arrivals.push({ seq, pid: item.pid, round: state.round });
  }
}

/** Puts someone in or out of the fight at once, whatever round it was to come in, or was set for it meanwhile */
export function place(fold: Fold, item: Combatant, away: boolean): void {
  told(fold, [item.pid]);
  item.away = away;
  item.arrives = null;
  if (!away) item.there = true;
}

/** Everyone knows the newest round of these, or they are gone */
export function told({ state }: Fold, pids: readonly string[]): void {
  state.moved = state.moved.filter((entry) => !pids.includes(entry.pid));
}

/** Another round was set for one that everyone knows of by now */
export function moveLater({ state }: Fold, pid: string, round: number | null): void {
  state.moved = [...state.moved.filter((entry) => entry.pid !== pid), { pid, round }];
}

export function setInitiative(item: Combatant, { value, dice, mod }: InitiativeRoll): void {
  item.initiative = value;
  item.initMod = mod;
  item.dice = dice;
}

/** Someone who stayed out fights again, with the initiative it had or a new one, and never twice in a round */
export function comesBack(fold: Fold, item: Combatant, roll: InitiativeRoll | undefined, seq: number): void {
  const { state } = fold;
  // Another window was faster: its roll stays
  if (!item.away) return;
  place(fold, item, false);
  if (state.turns.some((turn) => turn.pid === item.pid && turn.round === state.round)) item.acted = state.round;
  if (roll) {
    setInitiative(item, roll);
    // Out of an order set by hand, otherwise the new value would not move it; the others keep their places
    fold.fixed = fold.fixed.filter((pid) => pid !== item.pid);
    reorder(fold);
  }
  if (chaseEnds(state).has(item.pid)) state.chaseMarks.push({ seq, kind: 'back', pid: item.pid });
}
