/**
 * Sides of a pursuit (phase E6, house rule) as the state of an encounter has
 * them (split from state.ts, fix plan
 * documentation/20261223_audit_2a_fixplan.md, S9). Pure.
 */
import { frontRunner, mayEscape, nearestDistance } from './pursuitTrack';
import type { Combatant, EncounterState, TrackPursuit, TrackRunner } from './stateTypes';

/** Whether a combatant can still move (pursuits): not defeated, dying or dead */
export const canMove = (item: Combatant) => (item.kind === 'pc' ? !(item.pc && (item.pc.dying || item.pc.dead)) : item.health !== 'defeated');

/** A combatant's part in the pursuit: fleeing, pursuing or none (neutral, down, no pursuit) */
export function pursuitSide(state: EncounterState, item: Combatant): 'quarry' | 'pursuer' | null {
  if (!state.pursuit || !canMove(item)) return null;
  const { camp } = item;
  if (camp === 'neutral') return null;
  const quarryCamp = state.pursuit.quarry === 'players' ? 'friend' : 'foe';
  return camp === quarryCamp ? 'quarry' : 'pursuer';
}

/** Where a pursuit on the distance track stands (plan 20261221/05, phase 2) */
export interface PursuitStanding {
  /** Round of the pursuit, from 1 */
  round: number;
  /** Quarries still running, with the feet to their closest pursuer and whether they may try to slip away at the end of the round */
  quarry: { runner: TrackRunner; nearest: number | null; mayEscape: boolean }[];
  pursuers: TrackRunner[];
  /** The pursuer closest to a quarry */
  front: TrackRunner | null;
}

/** Whoever left the fight, is down or out of breath no longer counts */
export function pursuitStanding(state: EncounterState, { quarry, pursuers }: TrackPursuit): PursuitStanding | null {
  const { track } = state;
  if (!track) return null;
  const running = (pids: readonly string[]) =>
    track.runners.filter((runner) => {
      const item = state.combatants.find((entry) => entry.pid === runner.pid);
      return pids.includes(runner.pid) && runner.out === null && !!item && canMove(item);
    });
  const round = Math.max(1, state.round - track.since + 1);
  const hunters = running(pursuers);
  const hunted = running(quarry);
  return {
    round,
    quarry: hunted.map((runner) => {
      const nearest = nearestDistance(runner, hunters);
      return { runner, nearest, mayEscape: mayEscape(track.rules, round, nearest) };
    }),
    pursuers: hunters,
    front: frontRunner(hunted, hunters),
  };
}
