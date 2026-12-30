/**
 * What the maps page shows besides the map itself (plan 09, building plan 4
 * and 6): folders with search, the way back through the maps, the map of a
 * place and the facts in the window at a place. Everything is counted from
 * what the reader could open, so numbers never tell of hidden content.
 */
import { descendantIds, matchesKind, type WorldGraph, type WorldNode } from '../world';
import { compareLabels } from '../ui/collate';
import type { MapPlace } from './map';
import type { MapMarks } from './marks';

export interface ListedMap {
  id: string;
  title: string;
  folder: string;
  marks: MapMarks;
}

export interface MapFolder<T extends ListedMap> {
  /** Empty for maps without a folder, which come first */
  name: string;
  maps: T[];
}

/** Every reload opens equal pictures as new objects; unchanged ones keep theirs, so previews and an open map don't start anew */
export function keepScenes<T extends { id: string; version: string; scene: object }>(before: readonly T[], after: readonly T[]): T[] {
  const known = new Map(before.map((map) => [map.id, map]));
  return after.map((map) => {
    const old = known.get(map.id);
    return old && old.version === map.version ? { ...map, scene: old.scene } : map;
  });
}

/** Whether every word of the query stands in the text; without a query all do */
export function hasWords(text: string, query: string, lang: string): boolean {
  const inside = text.toLocaleLowerCase(lang);
  return query.toLocaleLowerCase(lang).split(/\s+/).every((word) => inside.includes(word));
}

/** Folders with their maps; every word of the query must stand in the title, the folder or the name of the place it shows */
export function mapFolders<T extends ListedMap>(maps: readonly T[], query: string, graph: WorldGraph | null, lang: string): MapFolder<T>[] {
  const folders = new Map<string, T[]>();
  for (const map of maps) {
    const place = map.marks.placeId === null ? '' : (graph?.byId.get(map.marks.placeId)?.payload.title ?? '');
    if (!hasWords(`${map.title} ${map.folder} ${place}`, query, lang)) continue;
    folders.set(map.folder, [...(folders.get(map.folder) ?? []), map]);
  }
  return [...folders]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : compareLabels(a, b, lang)))
    .map(([name, list]) => ({ name, maps: list.sort((a, b) => compareLabels(a.title, b.title, lang)) }));
}

const firstByTitle = <T extends ListedMap>(maps: readonly T[]): T | null => [...maps].sort((a, b) => compareLabels(a.title, b.title) || (a.id < b.id ? -1 : 1))[0] ?? null;

/** The map that shows a place as a whole */
export const mapOfPlace = <T extends ListedMap>(maps: readonly T[], nodeId: string): T | null => firstByTitle(maps.filter((map) => map.marks.placeId === nodeId));

/** Maps above a map, from the top: each has the place of the next one on it */
export function mapsAbove<T extends ListedMap>(maps: readonly T[], id: string): T[] {
  const path: T[] = [];
  const seen = new Set([id]);
  let placeId = maps.find((map) => map.id === id)?.marks.placeId ?? null;
  while (placeId !== null) {
    const wanted = placeId;
    const above = firstByTitle(maps.filter((map) => !seen.has(map.id) && map.marks.places.some((place) => place.nodeId === wanted)));
    if (!above) break;
    seen.add(above.id);
    path.unshift(above);
    placeId = above.marks.placeId;
  }
  return path;
}

const TEXT_MAX = 260;

/** The first two sentences, cut at a word when they are long */
export function shortText(text: string, lang: string): string {
  const plain = text.replace(/\s+/g, ' ').trim();
  const sentences = [...new Intl.Segmenter(lang, { granularity: 'sentence' }).segment(plain)].map(({ segment }) => segment);
  const start = sentences.slice(0, 2).join('').trim();
  if (start.length <= TEXT_MAX) return start;
  const cut = start.slice(0, TEXT_MAX);
  const word = cut.lastIndexOf(' ');
  return `${(word > TEXT_MAX / 2 ? cut.slice(0, word) : cut).replace(/[\s,;:.]+$/, '')}…`;
}

/** Persons the register knows at a place or inside it */
export function personsAt(graph: WorldGraph, nodeId: string): WorldNode[] {
  return [...descendantIds(graph, nodeId)].flatMap((id) => {
    const node = graph.byId.get(id);
    return node && matchesKind(node.payload.type, 'person') ? [node] : [];
  });
}

/** The marks with a place at a point; a place stands on a map once, so it moves there */
export function withPlace(marks: MapMarks, nodeId: string, { x, y }: { x: number; y: number }, newId: () => string): MapMarks {
  const there = marks.places.find((place) => place.nodeId === nodeId);
  const next: MapPlace = { ...(there ?? { id: newId(), nodeId }), x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  return { ...marks, places: there ? marks.places.map((place) => (place === there ? next : place)) : [...marks.places, next] };
}

export const withoutPlace = (marks: MapMarks, nodeId: string): MapMarks => ({ ...marks, places: marks.places.filter((place) => place.nodeId !== nodeId) });

/** The map of the address is there no longer, or was never the reader's; one that only can't be opened has a hint of its own */
export const isMapGone = (mapId: string | null, maps: readonly { id: string }[], lockedIds: readonly string[]): boolean => mapId !== null && !maps.some(({ id }) => id === mapId) && !lockedIds.includes(mapId);
