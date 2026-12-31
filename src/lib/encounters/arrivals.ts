/**
 * Who joins the fight in a later round (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 6, house rule). Such a combatant is in the fight with its initiative but
 * stays out until its round begins; then every reader lets it in on its own
 * (foldTrack.ts). Those players may not know of stand in events for DM roles
 * only (`reserve`) and join for everyone when their round is near; in the state they are apart from
 * the combatants (`reserve`). Pure.
 */
import { clip, isObject } from '../validate';
import { COMBATANT_NAME_MAX, initChunks, joinChunks, type DmEvent, type EventScope, type InitEntry, type JoinedCombatant, type PublicEvent } from './events';
import type { Combatant, EncounterState, Reserve } from './stateTypes';
import { numbered } from './trackView';
import { turnAfter } from './turns';

/**
 * Rounds until someone gets there who runs all the way: within one move it is
 * there at once, otherwise with a Dash each round. Null without Speed.
 */
export function roundsAway(feet: number, speed: number): number | null {
  if (feet <= speed) return 0;
  return speed > 0 ? Math.ceil(feet / (2 * speed)) : null;
}

/** The round someone gets there in, counted from the one that runs, or from the first before the fight */
export function arrivalRound(state: Pick<EncounterState, 'round'>, feet: number, speed: number): number | null {
  const rounds = roundsAway(feet, speed);
  return rounds === null ? null : Math.max(1, state.round) + rounds;
}

/** Whoever is still on the way, the next one first */
export const onTheWay = (state: Pick<EncounterState, 'combatants'>): (Combatant & { arrives: number })[] =>
  state.combatants.filter((item): item is Combatant & { arrives: number } => item.away && item.arrives !== null).sort((a, b) => a.arrives - b.arrives);

/**
 * DM roles: secret reinforcements everyone has to learn of now. That is with
 * the last turn before their round, so whoever ends it already hands the turn
 * to the right one, also when that is one of them.
 */
export function dueReserve(state: EncounterState): Reserve[] {
  if (state.ended || state.turn === null) return [];
  const next = turnAfter(state);
  const round = next && next.round > state.round ? next.round : state.round;
  return state.reserve.filter(({ item }) => item.arrives !== null && item.arrives <= round);
}

/** `Goblin 3` is the third of the goblins, `Goblin` the only one so far */
const numbering = (name: string) => numbered(name) ?? { stem: name, number: 1 };

/**
 * The names under which players learn of `items`. A number that is taken, or
 * that would tell of others who are still secret, gives way to the next free
 * one.
 */
export function openNames({ combatants, reserve }: Pick<EncounterState, 'combatants' | 'reserve'>, items: readonly { pid: string; name: string }[]): Map<string, string> {
  const pids = new Set(items.map((item) => item.pid));
  const known = combatants.filter((item) => !item.hidden && !pids.has(item.pid)).map((item) => item.name);
  const names = new Map<string, string>();
  for (const { pid, name } of items) {
    const { stem } = numbering(name);
    const alike = (other: string) => numbering(other).stem === stem;
    const taken = new Set([...known, ...names.values()].filter(alike).map((other) => numbering(other).number));
    const isTelling = reserve.some(({ join }) => !pids.has(join.pid) && alike(join.name));
    if (!isTelling && !taken.has(numbering(name).number)) {
      names.set(pid, name);
      continue;
    }
    let number = 1;
    while (taken.has(number)) number++;
    const isOnly = taken.size === 0 && items.filter((other) => alike(other.name)).length === 1;
    names.set(pid, isOnly ? stem : `${clip(stem, COMBATANT_NAME_MAX - 4)} ${number}`);
  }
  return names;
}

/** What makes secret reinforcements known to everyone: they join and still arrive in their round */
export function reserveJoins(state: Pick<EncounterState, 'combatants' | 'reserve'>, items: readonly Reserve[]): PublicEvent[] {
  const names = openNames(state, items.flatMap(({ join }) => (join.hidden ? [] : [join])));
  const joining = items.flatMap(({ join, item }): JoinedCombatant[] => (item.arrives === null ? [] : [{ ...join, name: names.get(join.pid) ?? join.name, arrives: item.arrives }]));
  const rolls = items.flatMap(({ item: { pid, arrives, initiative, dice, initMod } }): InitEntry[] => (arrives !== null && initiative !== null ? [{ pid, value: initiative, dice, mod: initMod }] : []));
  return [...joinChunks(joining).map((combatants): PublicEvent => ({ t: 'join', combatants })), ...initChunks(rolls).map((part): PublicEvent => ({ t: 'inits', rolls: part }))];
}

/** Whether an event for everyone names a reinforcement players don't know of; one that joins with these events they do know from then on */
export function tellsOfReserve(events: readonly { scope: EventScope; event: PublicEvent | DmEvent }[], { reserve }: Pick<EncounterState, 'reserve'>): boolean {
  const secret = new Set(reserve.map(({ item }) => item.pid));
  const names = (value: unknown): boolean => (typeof value === 'string' ? secret.has(value) : Array.isArray(value) ? value.some(names) : isObject(value) && Object.entries(value).some(([key, entry]) => secret.has(key) || names(entry)));
  return events.some(({ scope, event }) => {
    if (scope !== 'all') return false;
    if (event.t === 'join') for (const { pid } of event.combatants) secret.delete(pid);
    return names(event);
  });
}
