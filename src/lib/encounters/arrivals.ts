/**
 * Who joins the fight in a later round (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 6, house rule). Such a combatant is in the fight with its initiative but
 * stays out until its round begins; then every reader lets it in on its own
 * (foldTrack.ts). Those players may not know of stand in events for DM roles
 * only (`reserve`) and join for everyone when their round is near; in the
 * state they are apart from the combatants. Pure.
 */
import { clip, isObject } from '../validate';
import type { OutgoingEvent } from './client';
import { COMBATANT_NAME_MAX, joinChunks, type DmEvent, type EventScope, type InitiativeRoll, type JoinedCombatant, type PublicEvent } from './events';
import type { RollFor } from './returnToFight';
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
 * When players learn of a secret reinforcement: `turnBefore` with the last
 * turn before its round, so whoever ends that hands the turn to the right one,
 * also when that is one of them; `round` once its round has begun, where one
 * whose place in the order is past acts from the next round on.
 */
export type ReserveShows = 'turnBefore' | 'round';
export const RESERVE_SHOWS: ReserveShows = 'turnBefore';

/** DM roles: secret reinforcements everyone has to learn of now */
export function dueReserve(state: EncounterState, shows: ReserveShows = RESERVE_SHOWS): Reserve[] {
  if (state.ended || state.turn === null) return [];
  const next = shows === 'turnBefore' ? turnAfter(state) : null;
  const round = Math.max(state.round, next?.round ?? 0);
  return state.reserve.filter(({ item }) => item.arrives !== null && item.arrives <= round);
}

/** `Goblin 3` is the third of the goblins, `Goblin` the only one so far */
const numbering = (name: string) => numbered(name) ?? { stem: name, number: 1 };

function numberedOn(stem: string, taken: ReadonlySet<number>): string {
  let number = 1;
  while (taken.has(number)) number++;
  return `${clip(stem, COMBATANT_NAME_MAX - 4)} ${number}`;
}

/** The name itself, or its next free number when somebody has it */
export function freeName(name: string, others: readonly string[]): string {
  if (!others.includes(name)) return name;
  const { stem } = numbering(name);
  return numberedOn(stem, new Set(others.map(numbering).filter((other) => other.stem === stem).map((other) => other.number)));
}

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
    const isOnly = taken.size === 0 && items.filter((other) => alike(other.name)).length === 1;
    names.set(pid, isOnly ? stem : numberedOn(stem, taken));
  }
  return names;
}

/** What DM roles read in their list: the numbers the secret ones will have when they come one after the other */
export const reserveNames = ({ combatants, reserve }: Pick<EncounterState, 'combatants' | 'reserve'>): Map<string, string> =>
  openNames({ combatants, reserve: [] }, [...reserve].sort((a, b) => (a.item.arrives ?? Infinity) - (b.item.arrives ?? Infinity)).map(({ item }) => item));

/**
 * What makes secret reinforcements known to everyone: they join with their
 * initiative and their faction, and arrive in their round, or in `round` when
 * a DM role sets another one. Those without a round stay secret.
 */
export function reserveJoins(state: Pick<EncounterState, 'combatants' | 'reserve' | 'factions'>, pids: readonly string[], round?: number): OutgoingEvent[] {
  const chosen = state.reserve.filter(({ item }) => pids.includes(item.pid) && (round ?? item.arrives) !== null);
  // Members of a hidden faction join as at the start of a fight (launchEvents.ts): unknown, and without their side
  const isMasked = ({ item }: Reserve) => item.faction?.hidden === true;
  const names = openNames(state, chosen.flatMap((entry) => (entry.join.hidden || isMasked(entry) ? [] : [entry.join])));
  const joining = chosen.flatMap((entry): JoinedCombatant[] => {
    const { join, item } = entry;
    const arrives = round ?? item.arrives;
    const { init: _init, image, ...rest } = join;
    const shown = isMasked(entry) ? { name: '', side: 'neutral' as const, hidden: true as const, ...(join.hidden && image ? { image } : {}) } : { name: names.get(join.pid) ?? join.name, ...(image ? { image } : {}) };
    return arrives === null ? [] : [{ ...rest, ...shown, arrives, ...(item.initiative !== null ? { init: { value: item.initiative, dice: item.dice, mod: item.initMod } } : {}) }];
  });
  // Said to the DM roles first: a round that differs from theirs is one another DM role set meanwhile
  const moved = chosen.filter(({ item }) => round !== undefined && item.arrives !== round).map(({ item }) => item.pid);
  const members = new Map<string, string[]>();
  for (const { item } of chosen) {
    const faction = item.faction ?? state.factions.find((other) => !other.hidden && other.side === item.side);
    if (faction && !faction.hidden) members.set(faction.id, [...(members.get(faction.id) ?? []), item.pid]);
  }
  return [
    ...(round !== undefined && moved.length > 0 ? [{ scope: 'gm' as const, event: { t: 'arrive' as const, pids: moved, round } }] : []),
    ...joinChunks(joining).map((combatants) => ({ scope: 'all' as const, event: { t: 'join' as const, combatants } })),
    ...[...members].map(([faction, of]) => ({ scope: 'all' as const, event: { t: 'belong' as const, faction, pids: of } })),
  ];
}

/** Another round for these, or none for now: said to everyone only of those everyone knows */
export function moveArrival({ reserve }: Pick<EncounterState, 'reserve'>, pids: readonly string[], round: number | null): OutgoingEvent[] {
  const secret = pids.filter((pid) => reserve.some(({ item }) => item.pid === pid));
  const known = pids.filter((pid) => !secret.includes(pid));
  return ([['gm', secret], ['all', known]] as const).flatMap(([scope, of]): OutgoingEvent[] => (of.length > 0 ? [{ scope, event: { t: 'arrive', pids: of, round } }] : []));
}

/** DM roles: rounds that were set while another DM role announced these; everyone has yet to learn of them */
export const movedArrivals = ({ combatants, moved }: Pick<EncounterState, 'combatants' | 'moved'>): PublicEvent[] =>
  moved.filter(({ pid }) => combatants.some((item) => item.pid === pid && item.away && !item.there)).map(({ pid, round }) => ({ t: 'arrive', pids: [pid], round }));

/** DM roles: everything that has to be said by now */
export const dueArrivals = (state: EncounterState): OutgoingEvent[] =>
  state.ended ? [] : [...reserveJoins(state, dueReserve(state).map(({ item }) => item.pid)), ...movedArrivals(state).map((event) => ({ scope: 'all' as const, event }))];

export const isReserved = ({ reserve }: Pick<EncounterState, 'reserve'>, pid: string): boolean => reserve.some(({ item }) => item.pid === pid);

/** Secret reinforcements as DM roles read them, with the numbers they will have */
export function reservedCombatants(state: Pick<EncounterState, 'combatants' | 'reserve'>): Reserve['item'][] {
  const names = reserveNames(state);
  return state.reserve.map(({ item }) => ({ ...item, name: names.get(item.pid) ?? item.name }));
}

/** They are there at once, also one players did not know of; `roll` for whoever has no initiative yet */
export function bringNow(state: EncounterState, pid: string, roll: RollFor): OutgoingEvent[] {
  const now = (init?: InitiativeRoll): OutgoingEvent => ({ scope: 'all', event: { t: 'away', pid, on: false, ...(init ? { init } : {}) } });
  // Before the first round nobody arrives yet, so it is said
  if (isReserved(state, pid)) return [...reserveJoins(state, [pid], Math.max(1, state.round)), ...(state.round === 0 ? [now()] : [])];
  const item = state.combatants.find((other) => other.pid === pid);
  return item?.away ? [now(item.initiative === null && state.round > 0 ? roll(item) : undefined)] : [];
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
