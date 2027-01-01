/**
 * The events a fight begins with and those of someone who joins later, in their order (phase P5d; split from
 * useEncounterStart.ts): title, participants, values, factions, notes, what
 * the lobby shows, slides, reward, initiative, kind of place and the planned
 * pursuit. Loaded with the start of a fight, the page opens without it.
 */
import type { OutgoingEvent } from './client';
import { openNames } from './arrivals';
import { concealOpponents } from './conceal';
import type { Difficulty } from './difficulty';
import { initChunks, joinChunks, PLACE_MAX, statsChunks, type JoinedCombatant, type ReservedCombatant, type RewardPlan } from './events';
import { launchFactions, withoutSides } from './factionLaunch';
import type { CreatureType } from '../srd/schema';
import type { Launch } from './launch';
import { placeSurroundings } from './placeSurroundings';
import { campOf, type EncounterPayload, type EncounterSide } from './prepared';
import type { EncounterState } from './state';
import { clip } from '../validate';
import { parseWorldRef, type WorldGraph } from '../world';

export interface LaunchEventsInput {
  payload: EncounterPayload;
  built: Launch;
  /** Creature types by `source:ref` when players see the kind of hidden opponents, otherwise null */
  kinds: ReadonlyMap<string, CreatureType> | null;
  sideNames: Record<EncounterSide, string>;
  graph: WorldGraph | null;
  difficulty: Difficulty | null;
  reward: RewardPlan;
}

type LateEntry = Launch['late'][number];

/**
 * Those who come later as the events say it: known ones join with their round
 * and their initiative, secret ones stand in events for DM roles only.
 */
function splitLate({ late, initiatives }: Pick<Launch, 'late' | 'initiatives'>) {
  const lateBy = new Map(late.map((entry) => [entry.pid, entry]));
  const rolled = new Map(initiatives.map(({ pid, ...roll }) => [pid, roll]));
  const withRound = <T extends JoinedCombatant>(item: T, { arrives }: LateEntry) => {
    const init = rolled.get(item.pid);
    return { ...item, arrives, ...(init ? { init } : {}) };
  };
  return {
    secret: new Set(late.filter((entry) => entry.secret).map((entry) => entry.pid)),
    known: (item: JoinedCombatant): JoinedCombatant => {
      const entry = lateBy.get(item.pid);
      return entry ? withRound(item, entry) : item;
    },
    reserved: (item: JoinedCombatant): ReservedCombatant[] => {
      const entry = lateBy.get(item.pid);
      const { characterId: _characterId, ...rest } = item;
      return entry ? [withRound(rest, entry)] : [];
    },
    /** Of those who are there from the start */
    initiatives: initiatives.filter(({ pid }) => !lateBy.has(pid)),
  };
}

const reserveEvents = (combatants: readonly ReservedCombatant[]): OutgoingEvent[] => joinChunks(combatants).map((part) => ({ scope: 'gm', event: { t: 'reserve', combatants: part } }));

export function launchEvents({ payload, built, kinds, sideNames, graph, difficulty, reward }: LaunchEventsInput): OutgoingEvent[] {
  // Members of a hidden faction are hidden too, and join without their side (plan 20261221/05)
  const late = splitLate(built);
  const factions = launchFactions(payload.pursuit ? { participants: [] } : payload, built, sideNames, late.secret);
  const hidesFoes = (item: { side: EncounterSide }) => payload.hideOpponents === true && !payload.pursuit && campOf(item.side) === 'foe';
  const kindOf = kinds ? (source: string) => kinds.get(source) ?? null : undefined;
  const concealed = concealOpponents(built.combatants.filter((item) => !late.secret.has(item.pid)), built.stats, kindOf, (item) => factions.secret.has(item.pid) || hidesFoes(item));
  // A secret reinforcement of a hidden faction is masked when it joins, if the faction still is hidden then (arrivals.ts)
  const reserve = concealOpponents(built.combatants.filter((item) => late.secret.has(item.pid)), concealed.stats, kindOf, hidesFoes);
  const launch = { combatants: withoutSides(concealed.combatants, factions.secret).map(late.known), stats: reserve.stats };
  const events: OutgoingEvent[] = [{ scope: 'all', event: { t: 'start', title: payload.name } }];
  for (const combatants of joinChunks(launch.combatants)) events.push({ scope: 'all', event: { t: 'join', combatants } });
  events.push(...reserveEvents(reserve.combatants.flatMap(late.reserved)));
  for (const entries of statsChunks(launch.stats)) events.push({ scope: 'gm', event: { t: 'stats', entries } });
  events.push(...factions.events);
  if (payload.dmNotes) events.push({ scope: 'gm', event: { t: 'notes', text: payload.dmNotes } });
  // The lobby: description, place and presentation for every member; a place hidden from players stays out
  const locationId = payload.location ? parseWorldRef(payload.location) : null;
  const node = locationId ? graph?.byId.get(locationId) : undefined;
  const place = node && node.visibility === 'party' ? clip(node.payload.title, PLACE_MAX) : undefined;
  if (payload.description || place || difficulty)
    events.push({ scope: 'all', event: { t: 'brief', ...(payload.description ? { description: payload.description } : {}), ...(place ? { place } : {}), ...(difficulty ? { difficulty } : {}) } });
  if (payload.slides?.length) events.push({ scope: 'all', event: { t: 'story', slides: payload.slides } });
  // Planned loot and XP stay with the DM until the fight is won
  events.push({ scope: 'gm', event: { t: 'reward', ...reward } });
  for (const rolls of initChunks(late.initiatives)) events.push({ scope: 'all', event: { t: 'inits', rolls } });
  // The kind of place stays with the DM roles: even that would say something about a hidden one
  const ground = placeSurroundings(graph, locationId);
  if (ground) events.push({ scope: 'gm', event: { t: 'ground', surroundings: ground } });
  // The lobby's pursuit set-up opens with what was prepared (plan 20261221/05, phase 4)
  if (payload.pursuit) {
    const { quarry, distance, surroundings } = payload.pursuit;
    events.push({ scope: 'gm', event: { t: 'planned', quarry, ...(distance !== undefined ? { distance } : {}), ...(surroundings ? { surroundings } : {}) } });
  }
  return events;
}

/** Someone joins the running fight on `side`, at once or in a later round */
export function joiningEvents(launch: Launch, side: EncounterSide, state: Pick<EncounterState, 'combatants' | 'factions' | 'reserve'>): OutgoingEvent[] {
  const late = splitLate(launch);
  // Monsters of the same kind are numbered on; secret reinforcements get their number when players learn of them
  const open = launch.combatants.filter((item) => !late.secret.has(item.pid));
  const names = openNames(state, open.filter((item) => item.kind !== 'pc'));
  const combatants = open.map((item) => late.known({ ...item, name: names.get(item.pid) ?? item.name }));
  const reserve = launch.combatants.filter((item) => late.secret.has(item.pid)).flatMap(late.reserved);
  const events: OutgoingEvent[] = joinChunks(combatants).map((part) => ({ scope: 'all', event: { t: 'join', combatants: part } }));
  events.push(...reserveEvents(reserve));
  for (const entries of statsChunks(launch.stats)) events.push({ scope: 'gm', event: { t: 'stats', entries } });
  // In a fight with factions they join the first one of their side that everyone knows
  const faction = state.factions.find((item) => !item.hidden && item.side === side);
  if (faction) for (const [scope, members] of [['all', combatants], ['gm', reserve]] as const) if (members.length > 0) events.push({ scope, event: { t: 'belong', faction: faction.id, pids: members.map((item) => item.pid) } });
  for (const rolls of initChunks(late.initiatives)) events.push({ scope: 'all', event: { t: 'inits', rolls } });
  return events;
}
