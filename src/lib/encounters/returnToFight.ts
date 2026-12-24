/**
 * From a pursuit back into the fight (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5, house rule): only whoever a DM role sends back fights on, with the
 * pursuers that still ran; everyone else stays out until a DM role brings them back.
 * Initiative stays or is rolled anew. Pure, dice come in as `roll`.
 */
import { initChunks, type InitiativeRoll, type PublicEvent } from './events';
import { chaseEnding, type EndChoice } from './pursuitState';
import type { Combatant, EncounterState } from './stateTypes';
import { nextTurn, turnOrder } from './turns';

/** Rolls initiative for a combatant with its modifier */
export type RollFor = (item: Combatant) => InitiativeRoll;

/** Who fights once the pursuit is over: nobody that fled unless it was chosen, no pursuer that turned back or ran out of breath, everyone else who isn't away already */
export function fightersAfter({ track, combatants }: EncounterState, chosen: ReadonlyMap<string, EndChoice>): Combatant[] {
  const quarry = new Set(track?.pursuits.flatMap((pursuit) => pursuit.quarry) ?? []);
  const out = new Set(track?.runners.flatMap((runner) => (runner.out === null ? [] : [runner.pid])) ?? []);
  return combatants.filter((item) => (quarry.has(item.pid) ? chosen.get(item.pid) === 'open' : !item.away && !out.has(item.pid)));
}

/** Nobody of the fight would stand against the others */
export const unopposed = (fighters: readonly Combatant[]): boolean => !fighters.some((item) => item.camp === 'friend') || !fighters.some((item) => item.camp === 'foe');

/**
 * The events that end the pursuit and go on with the fight. Whoever has no
 * choice stays out without an end being named for it: another window may have
 * entered one this one doesn't show yet.
 */
export function returnToFight(state: EncounterState, chosen: ReadonlyMap<string, EndChoice>, roll: RollFor | null): PublicEvent[] {
  const { track } = state;
  if (!track) return [];
  const present = new Set(fightersAfter(state, chosen).map((item) => item.pid));
  const away = new Set(state.combatants.flatMap((item) => (item.away ? [item.pid] : [])));
  const events: PublicEvent[] = [chaseEnding(state, chosen), ...track.runners.flatMap(({ pid }): PublicEvent[] => (!present.has(pid) || away.has(pid) ? [{ t: 'away', pid, on: !present.has(pid) }] : []))];
  const rolls = roll ? state.combatants.filter((item) => present.has(item.pid)).map((item) => ({ pid: item.pid, ...roll(item) })) : [];
  // An order set by hand would hold the new values back
  if (rolls.length > 0) events.push({ t: 'order', pids: [] }, ...initChunks(rolls).map((part): PublicEvent => ({ t: 'inits', rolls: part })));
  const turn = turnAfter(state, present, new Map(rolls.map(({ pid, value, mod }) => [pid, { initiative: value, initMod: mod }])));
  return turn ? [...events, { t: 'turn', ...turn }] : events;
}

/** Whose turn begins; null when the current one goes on */
function turnAfter(state: EncounterState, present: ReadonlySet<string>, rolled: ReadonlyMap<string, Pick<Combatant, 'initiative' | 'initMod'>>): { pid: string; round: number } | null {
  // New values, or a round that was just closing: the first in order begins a new round
  if (rolled.size > 0 || state.track?.closing) {
    const items = state.combatants.map((item) => ({ ...item, ...rolled.get(item.pid) }));
    const first = (rolled.size > 0 ? turnOrder(items, []) : items).find((item) => present.has(item.pid) && item.initiative !== null);
    return first ? { pid: first.pid, round: state.round + 1 } : null;
  }
  if (state.turn === null || present.has(state.turn)) return null;
  return nextTurn({ ...state, track: null, combatants: state.combatants.map((item) => ({ ...item, away: !present.has(item.pid) })) });
}

/** Brings someone back who stayed out, with its initiative or a new one; the others keep their places */
export function comeBack(state: EncounterState, item: Combatant, roll: RollFor | null): PublicEvent[] {
  const back: PublicEvent = { t: 'away', pid: item.pid, on: false };
  if (!roll) return [back];
  // Out of an order set by hand first, otherwise the new value would not move it
  const others = state.combatants.filter((other) => other.pid !== item.pid && other.initiative !== null).map((other) => other.pid);
  return [{ t: 'order', pids: others }, { t: 'init', pid: item.pid, ...roll(item) }, back];
}
