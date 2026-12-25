/**
 * The way from a pursuit back into the fight in the state of an encounter
 * (plan documentation/20261221_plan_next_stage/05_pursuits_and_factions.md,
 * phase 5, house rule): one event ends the pursuit, says who fights on and
 * whose turn it is, so a lost connection or a second window never leaves half
 * of it. Changes the fold it is given.
 */
import type { ChaseOffEvent, InitiativeRoll } from './events';
import { find, reorder, type Fold } from './fold';
import { beginTurn, endTrack } from './foldTrack';
import { chaseEnds } from './pursuitState';
import { fightersAfter } from './returnToFight';
import type { Combatant } from './stateTypes';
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
  for (const { pid } of track.runners) {
    const item = find(fold, pid);
    if (item) item.away = !fighters.has(pid);
  }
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
    const first = state.combatants.find((item) => fighters.has(item.pid) && item.initiative !== null);
    if (first) beginTurn(fold, { pid: first.pid, round: state.round + 1 }, seq);
  } else if (fighters.size > 0 && !fighters.has(state.turn)) {
    const next = nextTurn(state);
    if (next) beginTurn(fold, next, seq);
  }
}

function setInitiative(item: Combatant, { value, dice, mod }: InitiativeRoll): void {
  item.initiative = value;
  item.initMod = mod;
  item.dice = dice;
}

/** Someone who stayed out fights again, with the initiative it had or a new one, and never twice in a round */
export function comesBack(fold: Fold, item: Combatant, roll: InitiativeRoll | undefined, seq: number): void {
  const { state } = fold;
  // Another window was faster: its roll stays
  if (!item.away) return;
  item.away = false;
  if (state.turns.some((turn) => turn.pid === item.pid && turn.round === state.round)) item.acted = state.round;
  if (roll) {
    setInitiative(item, roll);
    // Out of an order set by hand, otherwise the new value would not move it; the others keep their places
    fold.fixed = fold.fixed.filter((pid) => pid !== item.pid);
    reorder(fold);
  }
  if (chaseEnds(state).has(item.pid)) state.chaseMarks.push({ seq, kind: 'back', pid: item.pid });
}
