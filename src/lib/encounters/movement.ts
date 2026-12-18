/**
 * Movement per turn (plan 20261215_plan_encounter_gui.md, G5): how far a
 * combatant may move on its turn, shown beside Action, Bonus Action and
 * Reaction. SRD 5.2.1: conditions that set the Speed to 0, minus 5 feet per
 * Exhaustion level, and every Dash of the turn adds the Speed once more.
 * Display only: moves on the grid are not tracked.
 */
import { speedWithConditions } from '../play/conditions';
import type { Combatant, EncounterState } from './state';

/** Feet the combatant may move this turn; null without a known Speed */
export function turnMovement(state: EncounterState, item: Combatant, speed: number | undefined, exhaustion = 0): number | null {
  if (speed === undefined) return null;
  const base = speedWithConditions(
    speed,
    item.conditions.map((condition) => ({ condition, from: null })),
    exhaustion,
  );
  const dashes = state.turn === item.pid ? state.acts.filter((act) => act.pid === item.pid && act.action === 'dash' && act.seq > state.turnSeq).length : 0;
  return base * (1 + dashes);
}
