/**
 * Sides of a pursuit (phase E6, house rule) as the state of an encounter has
 * them (split from state.ts, fix plan
 * documentation/20261223_audit_2a_fixplan.md, S9). Pure.
 */
import { campOf } from './prepared';
import type { Combatant, EncounterState } from './stateTypes';

/** Whether a combatant can still move (pursuits): not defeated, dying or dead */
const canMove = (item: Combatant) => (item.kind === 'pc' ? !(item.pc && (item.pc.dying || item.pc.dead)) : item.health !== 'defeated');

/** A combatant's part in the pursuit: fleeing, pursuing or none (neutral, down, no pursuit) */
export function pursuitSide(state: EncounterState, item: Combatant): 'quarry' | 'pursuer' | null {
  if (!state.pursuit || !canMove(item)) return null;
  const camp = campOf(item.side);
  if (camp === 'neutral') return null;
  const quarryCamp = state.pursuit.quarry === 'players' ? 'friend' : 'foe';
  return camp === quarryCamp ? 'quarry' : 'pursuer';
}
