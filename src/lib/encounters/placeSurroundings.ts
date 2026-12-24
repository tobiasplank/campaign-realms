/**
 * What the surroundings of a fight look like, from the place it happens at
 * (plan documentation/20261221_plan_next_stage/05_pursuits_and_factions.md):
 * a cave shows a cave, a street its town. Players may learn the kind of
 * surroundings of a place they don't know, never its name or id. Pure.
 */
import { worldPath, type WorldGraph } from '../world';
import type { WorldType } from '../world/node';
import { DEFAULT_PURSUIT, type PursuitSettings } from './pursuit';
import type { Surroundings } from './pursuitEvents';

/** Types that say what a place looks like; villages, outposts and buildings have no picture of their own yet, large areas may look like anything */
const OF_TYPE: Partial<Record<WorldType, Surroundings>> = { city: 'town', street: 'town', cave: 'caves' };

/** The surroundings of the place itself or of the closest one around it that has some; null when none says it */
export function placeSurroundings(graph: WorldGraph | null, id: string | null): Surroundings | null {
  if (!graph || !id) return null;
  return worldPath(graph, id).reduce<Surroundings | null>((found, node) => OF_TYPE[node.payload.type] ?? found, null);
}

/** A prepared pursuit after its encounter moved to another place: the surroundings follow, unless a DM role chose others by hand */
export function movedPursuit(pursuit: PursuitSettings, graph: WorldGraph | null, from: string | null, to: string | null): PursuitSettings {
  const suggested = (id: string | null) => placeSurroundings(graph, id) ?? DEFAULT_PURSUIT.surroundings;
  return pursuit.surroundings === suggested(from) ? { ...pursuit, surroundings: suggested(to) } : pursuit;
}
