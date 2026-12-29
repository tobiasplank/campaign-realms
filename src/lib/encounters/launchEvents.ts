/**
 * The events a fight begins with and those of someone who joins later, in their order (phase P5d; split from
 * useEncounterStart.ts): title, participants, values, factions, notes, what
 * the lobby shows, slides, reward, initiative, kind of place and the planned
 * pursuit. Loaded with the start of a fight, the page opens without it.
 */
import type { OutgoingEvent } from './client';
import { concealOpponents } from './conceal';
import type { Difficulty } from './difficulty';
import { initChunks, joinChunks, PLACE_MAX, statsChunks, type RewardPlan } from './events';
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

export function launchEvents({ payload, built, kinds, sideNames, graph, difficulty, reward }: LaunchEventsInput): OutgoingEvent[] {
  // Members of a hidden faction are hidden too, and join without their side (plan 20261221/05)
  const factions = launchFactions(payload.pursuit ? { participants: [] } : payload, built, sideNames);
  const hides = (item: { pid: string; side: EncounterSide }) => factions.secret.has(item.pid) || (payload.hideOpponents === true && !payload.pursuit && campOf(item.side) === 'foe');
  const concealed = concealOpponents(built.combatants, built.stats, kinds ? (source) => kinds.get(source) ?? null : undefined, hides);
  const launch = { ...built, combatants: withoutSides(concealed.combatants, factions.secret), stats: concealed.stats };
  const events: OutgoingEvent[] = [{ scope: 'all', event: { t: 'start', title: payload.name } }];
  for (const combatants of joinChunks(launch.combatants)) events.push({ scope: 'all', event: { t: 'join', combatants } });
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
  for (const rolls of initChunks(launch.initiatives)) events.push({ scope: 'all', event: { t: 'inits', rolls } });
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

/** Someone joins the running fight on `side` */
export function joiningEvents(launch: Launch, side: EncounterSide, state: Pick<EncounterState, 'combatants' | 'factions'>): OutgoingEvent[] {
  // Monsters of the same kind are numbered on
  const [first] = launch.combatants;
  const same = state.combatants.filter((item) => item.name === first.name || item.name.startsWith(`${first.name} `)).length;
  const combatants = launch.combatants.length === 1 && first.kind !== 'pc' && same > 0 ? [{ ...first, name: `${first.name} ${same + 1}` }] : launch.combatants;
  const events: OutgoingEvent[] = joinChunks(combatants).map((part) => ({ scope: 'all', event: { t: 'join', combatants: part } }));
  for (const entries of statsChunks(launch.stats)) events.push({ scope: 'gm', event: { t: 'stats', entries } });
  // In a fight with factions they join the first one of their side that everyone knows
  const faction = state.factions.find((item) => !item.hidden && item.side === side);
  if (faction) events.push({ scope: 'all', event: { t: 'belong', faction: faction.id, pids: combatants.map((item) => item.pid) } });
  for (const rolls of initChunks(launch.initiatives)) events.push({ scope: 'all', event: { t: 'inits', rolls } });
  return events;
}
