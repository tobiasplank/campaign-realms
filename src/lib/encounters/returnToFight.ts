/**
 * From a pursuit back into the fight (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5, house rule): only whoever a DM role sends back fights on, with the
 * pursuers that still ran; everyone else stays out until a DM role brings them back.
 * Initiative stays or is rolled anew. Pure, dice come in as `roll`.
 */
import type { ChaseOffEvent, InitiativeDie, InitiativeRoll, LateRunner, PublicEvent } from './events';
import { roundsAway } from './arrivals';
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

/** The first round of the fight that goes on: a new one after new initiative or when the round is closing, otherwise the one that runs */
export const roundAfter = ({ round, track }: Pick<EncounterState, 'round' | 'track'>, reroll: boolean): number => (reroll || track?.closing ? round + 1 : round);

/**
 * How many rounds later than the first pursuer everyone gets there, from
 * their places on the track and their Speed. The fight is where those who
 * fled and fight on were reached: beside the one who is furthest back.
 * Whoever is there at once is left out.
 */
export function roundsLater(state: EncounterState, chosen: ReadonlyMap<string, EndChoice>): Map<string, number> {
  const fighters = new Set(fightersAfter(state, chosen).map((item) => item.pid));
  const runners = (state.track?.runners ?? []).filter((runner) => fighters.has(runner.pid));
  const isQuarry = (pid: string) => state.track?.pursuits.some((pursuit) => pursuit.quarry.includes(pid)) === true;
  const quarry = runners.filter((runner) => isQuarry(runner.pid));
  if (quarry.length === 0) return new Map();
  const place = Math.min(...quarry.map((runner) => runner.position));
  const ways = runners.map(({ pid, position, speed }) => ({ pid, rounds: roundsAway(Math.abs(place - position), speed) ?? 0 }));
  const pursuers = ways.filter(({ pid }) => !isQuarry(pid));
  const first = pursuers.length > 0 ? Math.min(...pursuers.map(({ rounds }) => rounds)) : 0;
  return new Map(ways.flatMap(({ pid, rounds }): [string, number][] => (rounds > first ? [[pid, rounds - first]] : [])));
}

/** The one event that ends the pursuit and goes on with the fight; who that is and whose turn it is follow from it in every reader (foldReturn.ts). `later`: rounds until someone gets there */
export function returnToFight(state: EncounterState, chosen: ReadonlyMap<string, EndChoice>, roll: RollFor | null, later: ReadonlyMap<string, number> = new Map()): ChaseOffEvent {
  const fighters = fightersAfter(state, chosen);
  const rolls = roll ? fighters.map((item): InitiativeDie => rolledDie(item.pid, roll(item))) : [];
  const from = roundAfter(state, roll !== null);
  const arrives = fighters.flatMap(({ pid }): LateRunner[] => ((later.get(pid) ?? 0) > 0 ? [[pid, from + (later.get(pid) ?? 0)]] : []));
  return { ...chaseEnding(state, chosen), fight: true, ...(rolls.length > 0 ? { rolls } : {}), ...(arrives.length > 0 ? { arrives } : {}) };
}

const rolledDie = (pid: string, { value, mod }: InitiativeRoll): InitiativeDie => [pid, value - mod, mod];

/** Brings someone back who stayed out, with its initiative or a new one; the others keep their places */
export const comeBack = (item: Combatant, roll: RollFor | null): PublicEvent => ({ t: 'away', pid: item.pid, on: false, ...(roll ? { init: roll(item) } : {}) });
