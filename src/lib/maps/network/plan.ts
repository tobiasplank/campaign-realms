/**
 * A journey as somebody plans it (plan 10, phase 3): from stop to stop with
 * what they travel by. Stops need not lie on a road: the way there leads
 * cross-country to the nearest one that connects them all. Only the lines the
 * reader brings count, so an answer never tells of a hidden one. Pure.
 */
import { VESSELS, type Pace, type Terrain, type Vessel } from '../../rules/srd521/travel';
import { closestOn, crossingsOf, JOIN, withoutBridges } from './graph';
import { isWaterway, type RoadBridge, type RoadLine } from './roads';
import { findRoutes, joinRoutes, ownWay, roadmapOf, speedOn, type MapScale, type Route, type RouteWishes, type TravelMode } from './route';
import type { OwnMeans } from '../travel/means';
import { USUAL_DAY, type TravelDay } from '../travel/schedule';
import type { Point } from '../grid';

/** `mount`: with horse or wagon; over a whole day the SRD knows no difference to walking */
export const MEANS = ['foot', 'mount', ...VESSELS] as const;
export type SrdMeans = (typeof MEANS)[number];
/** What a group travels by: one of the SRD or one the campaign made up */
export type Means = SrdMeans | OwnMeans;

const isOwn = (means: Means): means is OwnMeans => typeof means !== 'string';
export const vesselOf = (means: Means): Vessel | undefined => (isOwn(means) || means === 'foot' || means === 'mount' ? undefined : means);
export const modeOf = (means: Means, pace: Pace): TravelMode => {
  const vessel = vesselOf(means);
  if (isOwn(means)) return { pace, own: means };
  return { pace, ...(vessel ? { vessel } : {}) };
};

/** Goes straight to the goal and needs no road */
export const flies = (means: Means): boolean => (isOwn(means) ? means.way === 'air' : means === 'airship');
/** Travels by water, and on land on foot */
export const floats = (means: Means): boolean => (isOwn(means) ? means.way === 'water' : vesselOf(means) !== undefined && !flies(means));
/** The pace says how fast somebody walks: means of one's own have a speed of theirs */
export const hasPace = (means: Means): boolean => !flies(means) && (!isOwn(means) || floats(means));

/** Ships have a crew that sails on while others sleep */
const SHIPS: readonly SrdMeans[] = ['sailing_ship', 'warship', 'longship', 'galley', 'airship'];
const DAY_AND_NIGHT: TravelDay = { travel: 24 * 60, pause: 0 };
/** A ship goes on through the night when no part of the way leads over land */
export function dayOf({ sections }: Route, means: Means): TravelDay {
  const afloat = sections.every(({ kind }) => kind !== null && isWaterway(kind));
  // Whoever leaves the boat walks, and walkers need their night
  if (isOwn(means)) return means.way === 'water' && !afloat ? USUAL_DAY : { travel: means.hours * 60, pause: 0 };
  return means === 'airship' || (SHIPS.includes(means) && afloat) ? DAY_AND_NIGHT : USUAL_DAY;
}

/** The lines in groups that hang together */
function networksOf(lines: readonly RoadLine[], bridges: readonly RoadBridge[]): RoadLine[][] {
  const group = lines.map((_, index) => index);
  const root = (index: number): number => {
    let at = index;
    while (group[at] !== at) at = group[at] = group[group[at]];
    return at;
  };
  for (const { lines: [one, other] } of withoutBridges(lines, crossingsOf(lines), bridges)) group[root(one)] = root(other);
  const networks = new Map<number, RoadLine[]>();
  lines.forEach((line, index) => networks.set(root(index), [...(networks.get(root(index)) ?? []), line]));
  return [...networks.values()];
}

const apart = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

export interface Journey {
  lines: readonly RoadLine[];
  bridges: readonly RoadBridge[];
  /** Start, stops on the way, destination */
  stops: readonly Point[];
  scale: MapScale;
  means: Means;
  pace: Pace;
  avoid?: RouteWishes['avoid'];
}

/** Other ways offered beside the best one, on journeys without stops */
const OTHERS = 2;

/** The quickest way first; empty when no way leads there */
export function planJourney({ lines, bridges, stops, scale, means, pace, avoid }: Journey): Route[] {
  const mode = modeOf(means, pace);
  if (stops.length < 2) return [];
  if (flies(means)) return [ownWay(stops, 'grassland', scale, mode)];
  const open = lines.filter((line) => !(avoid?.water && isWaterway(line.kind)) && !(line.terrain && avoid?.terrains?.includes(line.terrain)) && !avoid?.lines?.includes(line.id) && (speedOn(line, false, mode) !== null || speedOn(line, true, mode) !== null));
  // Where each network is reached; the one that lies closest to all stops first
  const networks = networksOf(open, bridges)
    .map((network) => {
      const reached = stops.flatMap((stop) => {
        const on = closestOn(network, stop);
        return on ? [{ point: { x: on.x, y: on.y }, line: network[on.line], away: on.distance }] : [];
      });
      return { network, reached, away: reached.reduce((sum, { away }) => sum + away, 0) };
    })
    .sort((a, b) => a.away - b.away);
  // Beside the roads, too, except with what only floats
  const walking: TravelMode = isOwn(means) && means.way === 'land' ? mode : { pace };
  for (const { network, reached } of networks) {
    const points = reached.map(({ point }) => point);
    const roadmap = roadmapOf(network, bridges, points, scale, mode);
    const across = (index: number, there: boolean): Route[] => {
      const { point, line, away } = reached[index];
      if (away <= JOIN) return [];
      return [ownWay(there ? [stops[index], point] : [point, stops[index]], line.terrain ?? 'grassland', scale, walking)];
    };
    const legs = points.slice(1).map((to, index) => (apart(points[index], to) <= JOIN ? [joinRoutes([])] : findRoutes(roadmap, points[index], to, 'time', points.length === 2 ? OTHERS : 0)));
    if (legs.some((ways) => ways.length === 0)) continue;
    if (legs.length === 1) return legs[0].map((way) => joinRoutes([...across(0, true), way, ...across(1, false)])).filter(({ sections }) => sections.length > 0);
    // At a stop beside the road the group goes there and back
    return [joinRoutes(legs.flatMap(([way], index) => [...across(index, true), way, ...across(index + 1, false)]))].filter(({ sections }) => sections.length > 0);
  }
  return [];
}

/** What a member calls a route by: the named lines it follows longest */
export function namesAlong({ sections }: Route, nameOf: (line: string) => string | undefined, most = 2): string[] {
  const miles = new Map<string, number>();
  for (const { line, miles: length } of sections) {
    const name = line === null ? undefined : nameOf(line);
    if (name) miles.set(name, (miles.get(name) ?? 0) + length);
  }
  const longest = new Set([...miles].sort((a, b) => b[1] - a[1]).slice(0, most).map(([name]) => name));
  // In the order the group comes along them
  return [...miles.keys()].filter((name) => longest.has(name));
}

/** The terrains of the lines, for what can be avoided */
export const terrainsOf = (lines: readonly RoadLine[]): Terrain[] => [...new Set(lines.flatMap(({ terrain }) => (terrain ? [terrain] : [])))];
