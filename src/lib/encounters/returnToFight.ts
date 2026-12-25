/**
 * From a pursuit back into the fight (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5, house rule): only whoever a DM role sends back fights on, with the
 * pursuers that still ran; everyone else stays out until a DM role brings them back.
 * Initiative stays or is rolled anew. Pure, dice come in as `roll`.
 */
import type { ChaseOffEvent, InitiativeDie, InitiativeRoll, PublicEvent } from './events';
import { chaseEnding, type EndChoice } from './pursuitState';
import type { Combatant, EncounterState } from './stateTypes';
import { isDown } from './turns';

/** Rolls initiative for a combatant with its modifier */
export type RollFor = (item: Combatant) => InitiativeRoll;

/** Who fights once the pursuit is over: nobody that fled unless it was chosen, no pursuer that turned back or ran out of breath, everyone else who isn't away already */
export function fightersAfter({ track, combatants }: EncounterState, chosen: ReadonlyMap<string, EndChoice>): Combatant[] {
  const quarry = new Set(track?.pursuits.flatMap((pursuit) => pursuit.quarry) ?? []);
  const out = new Set(track?.runners.flatMap((runner) => (runner.out === null ? [] : [runner.pid])) ?? []);
  return combatants.filter((item) => (quarry.has(item.pid) ? chosen.get(item.pid) === 'open' : !item.away && !out.has(item.pid)));
}

/** Nobody still standing would be against the others */
export const unopposed = (fighters: readonly Combatant[]): boolean => (['friend', 'foe'] as const).some((camp) => !fighters.some((item) => item.camp === camp && !isDown(item)));

/** The one event that ends the pursuit and goes on with the fight; who that is and whose turn it is follow from it in every reader (foldReturn.ts) */
export function returnToFight(state: EncounterState, chosen: ReadonlyMap<string, EndChoice>, roll: RollFor | null): ChaseOffEvent {
  const rolls = roll ? fightersAfter(state, chosen).map((item): InitiativeDie => rolledDie(item.pid, roll(item))) : [];
  return { ...chaseEnding(state, chosen), fight: true, ...(rolls.length > 0 ? { rolls } : {}) };
}

const rolledDie = (pid: string, { value, mod }: InitiativeRoll): InitiativeDie => [pid, value - mod, mod];

/** Brings someone back who stayed out, with its initiative or a new one; the others keep their places */
export const comeBack = (item: Combatant, roll: RollFor | null): PublicEvent => ({ t: 'away', pid: item.pid, on: false, ...(roll ? { init: roll(item) } : {}) });
