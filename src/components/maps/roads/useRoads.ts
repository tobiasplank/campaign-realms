/**
 * What the tool "Roads" of an open map is about (plan 10): the list, one
 * road, one being drawn or bent, or a journey being planned. Nothing of a
 * journey or a way of one's own leaves the page.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Pace, Terrain } from '../../../lib/rules/srd521/travel';
import type { Point } from '../../../lib/maps/grid';
import type { MapMarks } from '../../../lib/maps/marks';
import { isWaterway, ROAD_LIMITS, tooManyRoads, type MapRoads, type RoadKind, type RoadLine } from '../../../lib/maps/network/roads';
import type { Route } from '../../../lib/maps/network/route';
import { snapped } from '../../../lib/maps/network/snap';
import { draftPainter, roadsPainter, routePainter, together } from '../../../lib/maps/view/roadLines';

/** A start, a stop or a goal; a place takes its spot from the map */
export type Stop = { nodeId: string } | { point: Point };
/** What the next click on the map sets */
export type Picking = 'from' | 'to' | 'own' | number;

export type RoadMode =
  | { kind: 'list'; picked: string | null }
  | { kind: 'road'; id: string }
  | { kind: 'draw'; line: RoadKind; secret: boolean; points: Point[] }
  | { kind: 'course'; id: string; points: Point[]; /** The bend that can be taken away */ picked: number | null }
  | { kind: 'plan'; picking: Picking | null; /** The choice of what to travel by, or the form for own means (`edit`: which, null for new ones) */ page?: 'means' | { edit: string | null } };

type Course = Extract<RoadMode, { kind: 'course' }>;
/** The course without the bend that is picked; two points always stay */
export const withoutPoint = (course: Course): Course => (course.picked === null || course.points.length <= 2 ? course : { ...course, points: course.points.filter((_, index) => index !== course.picked), picked: null });

export interface Trip {
  from: Stop | null;
  to: Stop | null;
  via: (Stop | null)[];
  /** One of `MEANS`, or the id of means the campaign made up */
  means: string;
  pace: Pace;
  avoidWater: boolean;
  avoidHidden: boolean;
  avoid: Terrain[];
  own: Point[];
  ownTerrain: Terrain;
}
const NEW_TRIP: Trip = { from: null, to: null, via: [], means: 'foot', pace: 'normal', avoidWater: false, avoidHidden: false, avoid: [], own: [], ownTerrain: 'grassland' };

export interface RoadPlace extends Point {
  nodeId: string;
  name: string;
  hidden?: boolean;
}

/** Builds on the roads as they are when it is its turn; the same object changes nothing */
export type RoadUpdate = (roads: MapRoads) => MapRoads;
export const withLine = (id: string, change: (line: RoadLine) => RoadLine): RoadUpdate => (roads) => (roads.lines.some((line) => line.id === id) ? { ...roads, lines: roads.lines.map((line) => (line.id === id ? change(line) : line)) } : roads);

/** How close a click has to be to something, in pixels of the screen */
const REACH_PX = 14;

interface RoadsInput {
  marks: MapMarks;
  places: readonly RoadPlace[];
  /** Stores the roads; missing for players */
  save?: (roads: MapRoads, done: string) => Promise<boolean>;
  /** A write of the page runs: the next change waits for it and builds on what it brought */
  saving: boolean;
  onFull: () => void;
  messages: { stored: string };
}

export function useRoads({ marks: { roads }, places, save, saving, onFull, messages }: RoadsInput) {
  const [mode, setMode] = useState<RoadMode | null>(null);
  const [trip, setTrip] = useState<Trip>(NEW_TRIP);
  /** The ways found for the trip, told by its panel */
  const [ways, setWays] = useState<{ routes: readonly Route[]; chosen: number }>({ routes: [], chosen: 0 });
  /** Screen pixels for one of the map; filled in by the layer */
  const scale = useRef(1);
  const { lines, hidden } = roads;
  const spotOf = (stop: Stop | null): Point | null => (stop === null ? null : 'point' in stop ? stop.point : (places.find(({ nodeId }) => nodeId === stop.nodeId) ?? null));
  const stops = [trip.from, ...trip.via, trip.to].map(spotOf);

  const write = async (update: RoadUpdate, done: string): Promise<boolean> => {
    const next = update(roads);
    if (!save || next === roads) return false;
    if (tooManyRoads(roads, next)) {
      onFull();
      return false;
    }
    return save(next, done);
  };
  const waiting = useRef<{ update: RoadUpdate; done: string; tell: (stored: boolean) => void }[]>([]);
  const store = (update: RoadUpdate, done: string): Promise<boolean> => (saving || waiting.current.length > 0 ? new Promise((tell) => waiting.current.push({ update, done, tell })) : write(update, done));
  useEffect(() => {
    if (saving) return;
    const next = waiting.current.shift();
    if (next) void write(next.update, next.done).then(next.tell);
  });

  const snap = (spot: Point, secret: boolean, besides?: string) =>
    snapped(
      spot,
      REACH_PX / scale.current,
      places.filter((place) => secret || !place.hidden),
      lines.filter(({ id }) => id !== besides && (secret || !hidden.has(id))),
    );
  const add = (points: Point[], point: Point): Point[] => {
    const last = points.at(-1);
    return points.length >= ROAD_LIMITS.linePoints || (last?.x === point.x && last.y === point.y) ? points : [...points, point];
  };

  const picking = mode?.kind === 'plan' ? mode.picking : null;
  const change = (part: Partial<Trip>) => setTrip((before) => ({ ...before, ...part }));
  const setStop = (at: Exclude<Picking, 'own'>, stop: Stop | null) => setTrip((before) => (typeof at === 'number' ? { ...before, via: before.via.map((old, index) => (index === at ? stop : old)) } : { ...before, [at]: stop }));

  /** Takes the next click on the map; missing while no click belongs to it */
  const onPoint =
    mode?.kind === 'draw'
      ? (spot: Point) => setMode({ ...mode, points: add(mode.points, snap(spot, mode.secret)) })
      : picking !== null
        ? (spot: Point) => {
            // Their own browser alone knows it, so all they see may catch the point
            const point = snap(spot, true);
            if (picking === 'own') return setTrip((before) => ({ ...before, own: add(before.own, point) }));
            const place = places.find(({ x, y }) => Math.hypot(x - point.x, y - point.y) <= 0.1);
            setStop(picking, place ? { nodeId: place.nodeId } : { point });
            setMode({ kind: 'plan', picking: null });
          }
        : undefined;

  const over = useMemo(() => {
    const always = lines.filter((line) => line.always);
    if (mode === null) return always.length > 0 ? roadsPainter(always, hidden) : null;
    if (mode.kind === 'plan') {
      const own = mode.picking === 'own' ? trip.own : [];
      return together(routePainter(lines, mode.picking === 'own' ? [] : ways.routes, ways.chosen, stops.filter((stop) => stop !== null)), own.length > 0 ? draftPainter(own, 'path', false) : null);
    }
    if (mode.kind === 'draw') return together(roadsPainter(lines, hidden), mode.points.length > 0 ? draftPainter(mode.points, mode.line, mode.secret) : null);
    if (mode.kind === 'course') {
      const line = lines.find(({ id }) => id === mode.id);
      return together(roadsPainter(lines.filter(({ id }) => id !== mode.id), hidden), line && draftPainter(mode.points, line.kind, hidden.has(line.id)));
    }
    return roadsPainter(lines, hidden, mode.kind === 'road' ? mode.id : mode.picked);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the stops are told by the trip and the places
  }, [lines, hidden, mode, ways, trip, places]);

  return {
    mode,
    setMode,
    roads,
    places,
    trip,
    change,
    setStop,
    stops,
    ways,
    setWays,
    scale,
    snap,
    onPoint,
    over,
    store,
    canEdit: save !== undefined,
    /** The map belongs to a tool or its grips: panels make room on phones */
    busy: mode?.kind === 'draw' || mode?.kind === 'course' || picking !== null,
    open: () => setMode({ kind: 'list', picked: null }),
    close: () => setMode(null),
    /** One step back; false when nothing of this tool is open any more */
    back: (): boolean => {
      if (mode === null || mode.kind === 'list') return false;
      if (mode.kind === 'plan' && mode.page) setMode({ kind: 'plan', picking: null, ...(mode.page === 'means' ? {} : { page: 'means' }) });
      else if (mode.kind === 'plan' && mode.picking !== null) {
        if (mode.picking === 'own') change({ own: [] });
        setMode({ kind: 'plan', picking: null });
      } else setMode(mode.kind === 'course' ? { kind: 'road', id: mode.id } : { kind: 'list', picked: null });
      return true;
    },
    /** Stores what was drawn and opens it */
    finish: async () => {
      if (mode?.kind === 'draw') {
        if (mode.points.length < 2) return;
        const id = crypto.randomUUID();
        const line: RoadLine = { id, kind: mode.line, ...(isWaterway(mode.line) ? {} : { terrain: 'grassland' as const }), points: mode.points };
        if (await store((now) => ({ ...now, lines: [...now.lines, line], hidden: mode.secret ? new Set([...now.hidden, id]) : now.hidden }), messages.stored)) setMode({ kind: 'road', id });
      } else if (mode?.kind === 'course') {
        const { id, points } = mode;
        if (await store(withLine(id, (line) => ({ ...line, own: true, points })), messages.stored)) setMode({ kind: 'road', id });
      }
    },
  };
}

export type Roads = ReturnType<typeof useRoads>;
