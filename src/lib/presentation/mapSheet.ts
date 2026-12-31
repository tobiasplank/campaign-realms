/**
 * Maps as they may lie on the table (plan 20261221_plan_next_stage/07b). A
 * DM's browser knows more than players may see: hidden places, links, notes,
 * what lies under the fog. This is the one way from there to the table, and
 * it takes only what is named here: of a map with fog what one group sees,
 * from the pictures made for this group, so nothing covered is ever loaded.
 * mapStore.ts draws it. Pure.
 */
import type { MapGridSettings, MapPayload, MapPlace } from '../maps/map';
import type { SeenMap } from '../maps/fog/views';
import type { MapSize } from '../maps/tiles';
import { sceneOfMap, type MapScene } from '../maps/view/scene';
import type { CampaignContentVisibility } from '../../types/database.types';
import { clip } from '../validate';
import { MAP_PIECE_LIMITS, type MapPart, type MapPiece, type ShownPlace } from './mapPiece';

export interface MapSheet {
  scene: MapScene;
  /** Everyone may read the title where the map belongs anyway */
  title?: string;
  /** Only one that players see as well */
  grid: MapGridSettings | null;
  /** In pixels of the scene */
  places: ShownPlace[];
  /** Names the picture it is drawn from; stays in the DM's browser */
  source: string;
}

/** A map or what one group sees of it, as it can lie on the table now */
export interface ShowableMap {
  /** Id of its piece on the table */
  stageId: string;
  state: string;
  sheet: MapSheet;
}

/** `names`: places every member knows, by the id of their node */
function placesFor(places: readonly MapPlace[], names: ReadonlyMap<string, string>, { width, height }: MapSize): ShownPlace[] {
  return places.flatMap(({ x, y, nodeId }) => {
    const name = clip(names.get(nodeId) ?? '', MAP_PIECE_LIMITS.name);
    return name && x >= 0 && y >= 0 && x <= width && y <= height ? [{ x, y, name }] : [];
  });
}

const gridFor = (grid: MapGridSettings | null): MapGridSettings | null => (grid?.shown ? grid : null);

/** A map without fog; one with fog is never shown whole */
export function wholeSheet(payload: MapPayload, visibility: CampaignContentVisibility, names: ReadonlyMap<string, string>): MapSheet | null {
  if (payload.fog) return null;
  const scene = sceneOfMap(payload.picture);
  return { scene, ...(visibility === 'party' ? { title: payload.title } : {}), grid: gridFor(payload.grid), places: placesFor(payload.places ?? [], names, scene.size), source: payload.picture.files[0].path };
}

/** What one group sees of a map with fog; `source` names the picture its view was made from */
export const seenSheet = ({ scene, title, grid, places }: Pick<SeenMap, 'scene' | 'title' | 'grid' | 'places'>, names: ReadonlyMap<string, string>, source: string): MapSheet => ({
  scene,
  title,
  grid: gridFor(grid),
  places: placesFor(places, names, scene.size),
  source,
});

/** Room around what a group sees, so that the fog closes around it; in pixels of the map */
const FOG_ROOM = 48;

/** What is drawn: all of the scene, in fog with some room around it */
export function drawnArea({ size, fog }: Pick<MapScene, 'size' | 'fog'>): MapSize & { room: number } {
  const room = fog ? FOG_ROOM : 0;
  return { width: size.width + 2 * room, height: size.height + 2 * room, room };
}

const share = (value: number, whole: number): number => Math.min(1, Math.max(0, Math.round((value / whole) * 1e4) / 1e4));

/** Everything about a sheet that lies on the table, except its picture */
export function wordsOf({ scene, title, places }: MapSheet): Pick<MapPiece, 'title' | 'places'> {
  const { width, height, room } = drawnArea(scene);
  const shown = places.slice(0, MAP_PIECE_LIMITS.places).map(({ x, y, name }) => ({ x: share(x + room, width), y: share(y + room, height), name }));
  return { ...(title ? { title } : {}), ...(shown.length > 0 ? { places: shown } : {}) };
}

/** Runs of covered and uncovered cells: short, and the same only for the same fog */
function runs(open: Uint8Array): string {
  const lengths: number[] = [];
  let [last, length] = [0, 0];
  for (const value of open) {
    if (value !== last) {
      lengths.push(length);
      [last, length] = [value, 0];
    }
    length += 1;
  }
  return [...lengths, length].join(' ');
}

/** What a stored state is made from (mapStore.ts): the same words mean that players would see the same */
export function stateWords({ scene, title, grid, places, source }: MapSheet): string {
  const { fog, size, start } = scene;
  return JSON.stringify([source, size.width, size.height, start.x, start.y, fog && [fog.look, fog.cells.columns, runs(fog.cells.open)], title ?? null, grid, places.map(({ x, y, name }) => [x, y, name])]);
}

/** Something everyone sees on the table is no longer meant for them */
export function hidesMore(before: MapSheet, after: MapSheet): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) < 1;
  const stays = ({ x, y, name }: ShownPlace) => after.places.some((place) => place.name === name || (near(place.x + after.scene.start.x, x + before.scene.start.x) && near(place.y + after.scene.start.y, y + before.scene.start.y)));
  if (!before.places.every(stays) || (before.title && !after.title)) return true;
  const [one, other] = [before.scene, after.scene];
  if (!one.fog || !other.fog) return other.fog !== null;
  const [from, to] = [one.fog.cells, other.fog.cells];
  const cell = one.size.width / from.columns;
  const [across, down] = [(one.start.x - other.start.x) / cell, (one.start.y - other.start.y) / cell];
  return from.open.some((seen, index) => {
    if (!seen) return false;
    const [column, row] = [(index % from.columns) + across, Math.floor(index / from.columns) + down];
    return column < 0 || row < 0 || column >= to.columns || row >= to.rows || to.open[row * to.columns + column] === 0;
  });
}

/** How the map differs from what lies on the table: `closed` can't be shown any more, of `unsure` only the page that showed it knows more */
export type MapNews = 'changed' | 'hidden' | 'unsure' | 'closed';

/** `before`: what was shown, if this page still knows it; `now`: null when nothing of it may be shown */
export function newsOf(state: string, before: MapSheet | null, now: Pick<ShowableMap, 'state' | 'sheet'> | null): MapNews | null {
  if (!now) return 'closed';
  if (now.state === state) return null;
  if (!before) return 'unsure';
  return hidesMore(before, now.sheet) ? 'hidden' : 'changed';
}

/**
 * What a DM is told beside their other work, where no table stands: only what
 * everyone still sees although it is hidden by now. `first`: the map when this
 * page first saw it on the table, for one it didn't show itself.
 */
export function hiddenNews(state: string, before: MapSheet | null, first: MapSheet | null, now: Pick<ShowableMap, 'state' | 'sheet'> | null): 'hidden' | 'closed' | null {
  const news = newsOf(state, before, now);
  if (news === 'unsure') return first && now && hidesMore(first, now.sheet) ? 'hidden' : null;
  return news === 'changed' ? null : news;
}

/** The part a view of the picture shows, in shares; undefined for all of it */
export function partOf(size: MapSize, view: { x: number; y: number; width: number; height: number; scale: number }): MapPart | undefined {
  const [left, top] = [Math.max(0, view.x), Math.max(0, view.y)];
  const [right, bottom] = [Math.min(size.width, view.x + view.width / view.scale), Math.min(size.height, view.y + view.height / view.scale)];
  if (right - left > size.width * 0.99 && bottom - top > size.height * 0.99) return undefined;
  const side = (from: number, to: number, whole: number) => {
    const length = Math.max(MAP_PIECE_LIMITS.part, share(to - from, whole));
    return { from: Math.min(share(from, whole), Math.round((1 - length) * 1e4) / 1e4), length };
  };
  const [x, y] = [side(left, right, size.width), side(top, bottom, size.height)];
  return { x: x.from, y: y.from, width: x.length, height: y.length };
}
