/**
 * "Done" (plan 20261224_plan_map_drawing.md, section 4): makes the map
 * players see from a drawing. The first time it creates the map, later it
 * replaces its picture under a new key; until the map is stored the old
 * picture stays untouched. Nothing secret reaches picture or map, and
 * nothing is sent when players would see no difference.
 */
import type { CampaignKeys } from '../../campaign/keys';
import { ContentRequestError, requestContentOutline, saveCampaignContent, surelyNotStored, type ContentHandle } from '../../campaignContent/client';
import { saveWithRetry } from '../../campaignContent/library';
import { bytesToBase64 } from '../../crypto/encoding';
import type { Identity } from '../../crypto/identity';
import { cutterBeside } from '../cutBeside';
import { MAP_CONTENT } from '../kinds';
import type { MapPayload, MapPicture } from '../map';
import type { MapMarks } from '../marks';
import { hasRoads, hideLine, NO_ROADS, roadsIn, splitRoads } from '../network/roads';
import { knownFrom, loadMaps, marksOf, saveMarks, type OpenMap } from '../marksStore';
import { createMap, deleteMap, uploadTooOld } from '../store';
import { MAP_EDGE_MAX } from '../tiles';
import { MapUploadError, UPLOAD_PARTS, uploadMapPicture, type MapSource, type MapUploadOptions } from '../upload';
import { DrawingRequestError, sendDrawingAction } from './client';
import { gridLines } from './measures';
import type { DrawnScene } from './paint';
import type { DrawingPart } from './parts';
import { followMap, marksWith, overwritten, placesOf, spotsOf, withFollowed, type Followed, type Overwritten } from './places';
import { openPictureCutter } from './picture';
import type { DrawingSettings } from './settings';
import { hiddenFirst, isForTravel, withDrawnRoads, type DrawnRoads, type RoadAnswer } from './roads';
import { idFrom, shownIdsOf, sourcesOf } from './traces';
import { pictureParts, placesHeldBack } from './visible';

/** Pixels of a cell in the finished picture; a small map is no sharper than its materials */
const PIXELS_MOST = 128;
const CONFLICTS_MAX = 3;

type Finished = NonNullable<DrawingSettings['finished']>;

/** As many as the largest map allows, a multiple of four; what the map has already stays as long as it fits, so its places keep their spots */
export function pixelsFor({ width, height, finished }: DrawingSettings): number {
  const side = Math.max(width, height);
  if (finished && finished.pixels * side <= MAP_EDGE_MAX) return finished.pixels;
  return Math.min(PIXELS_MOST, Math.max(1, Math.floor(MAP_EDGE_MAX / side / 4) * 4));
}

/** What players will see, without anything secret */
export const pictureScene = ({ width, height, ground }: Pick<DrawingSettings, 'width' | 'height' | 'ground'>, parts: readonly DrawingPart[]) => ({ width, height, base: ground, parts: pictureParts(parts) }) satisfies DrawnScene;

const gridOf = ({ grid }: DrawingSettings, pixels: number): MapPayload['grid'] => {
  if (!grid) return null;
  const lines = gridLines(grid.shape);
  return { ...grid, size: pixels, originX: lines.originX * pixels, originY: lines.originY * pixels };
};

/** The drawing says where the grid lies, the map how it looks: DMs change that there (GridPanel) */
export function gridOn(drawn: MapPayload['grid'], before: MapPayload['grid']): MapPayload['grid'] {
  if (!drawn || !before) return drawn;
  const { color, opacity, shown, dashed, exact } = before;
  return { ...drawn, color, opacity, shown, ...(dashed ? { dashed } : {}), ...(exact ? { exact } : {}) };
}

async function digestOf(scene: DrawnScene, { cell, grid }: DrawingSettings, pixels: number): Promise<string> {
  // The name of a room is only a note for DMs
  const parts = scene.parts.map((part) => (part.kind === 'room' ? { ...part, name: '' } : part));
  const text = JSON.stringify([{ ...scene, parts }, cell, grid, pixels]);
  return bytesToBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
}

/** Marks at the same spots of a picture with other pixels; what lies beyond a new edge stands at the edge */
export function marksIn(marks: MapMarks, factor: number, size: { width: number; height: number }): MapMarks {
  const { width, height } = size;
  const move = <T extends { x: number; y: number }>(mark: T): T => ({ ...mark, x: Math.min(width, mark.x * factor), y: Math.min(height, mark.y * factor) });
  return { ...marks, places: marks.places.map(move), links: marks.links.map(move), roads: roadsIn(marks.roads, factor, size) };
}

const byId = <T extends { id: string }>(marks: readonly T[]): T[] => [...marks].sort((a, b) => (a.id < b.id ? -1 : 1));
/** That a map is not for travelling is no news about it: maps from before this choice learn it with the next "Done" */
const spell = ({ placeId, places, links, roads: { off: _off, ...roads } }: MapMarks): string => JSON.stringify([placeId, byId(places), byId(links), splitRoads(roads)]);
const sameMarks = (one: MapMarks, other: MapMarks): boolean => spell(one) === spell(other);

export interface FinishInput {
  campaignId: string;
  drawing: { id: string; mapId: string | null };
  settings: DrawingSettings;
  parts: readonly DrawingPart[];
  /** Changes on the finished map the DM knows are replaced */
  agreed: readonly Overwritten[];
  /** What becomes of travel roads that were changed on the map, for those the DM was asked about */
  roadAnswers?: ReadonlyMap<string, RoadAnswer>;
}

export interface FinishResult {
  mapId: string;
  /** Belongs into the settings of the drawing */
  finished: Finished;
  outcome: 'new' | 'changed' | 'same';
  /** False when the map was stored without its place */
  placed: boolean;
  /** False when the map is right but its places are the old ones */
  marked: boolean;
  /** Places someone changed on the map, for the drawing */
  followed: Followed;
  /** Changes on the map while the picture was on its way that the drawing replaced; nobody could be asked any more */
  replacedLate: readonly Overwritten[];
  /** What became of the drawing's roads; null when they could not be stored, the next "Done" tries again */
  roads: Pick<DrawnRoads, 'taken' | 'hidden' | 'left' | 'waiting' | 'hiddenAgain'> | null;
}

const isStatus = (err: unknown, status: number) => (err instanceof ContentRequestError || err instanceof DrawingRequestError) && err.status === status;
const pathsOf = (picture: MapPicture) => picture.files.map(({ path }) => path);

/** Another DM finished the same drawing just now */
export class FinishConflictError extends Error {
  constructor() {
    super('drawing finished elsewhere');
    this.name = 'FinishConflictError';
  }
}

/** The line broke and nobody answers: the new picture may be in force or not. Another "Done" brings both in line. */
export class FinishUnknownError extends Error {
  constructor() {
    super('unknown whether the map was stored');
    this.name = 'FinishUnknownError';
  }
}

/** Changes on the finished map would be replaced that the DM was not told of; nothing was stored */
export class FinishOverwritesError extends Error {
  readonly places: readonly Overwritten[];

  constructor(places: readonly Overwritten[]) {
    super('places changed on the map');
    this.name = 'FinishOverwritesError';
    this.places = places;
  }
}

/**
 * The id of the first map a drawing makes, always the same: a map that was
 * stored without anybody hearing of it is found again by the next "Done",
 * also after the page was closed, and two DMs never make two maps.
 */
export function firstMapId(drawingId: string): Promise<string> {
  return idFrom(`map of drawing ${drawingId.toLowerCase()}`);
}

/** What "Done" would replace on the map as it is now */
export function replacedBy(settings: DrawingSettings, parts: readonly DrawingPart[], marks: MapMarks): Overwritten[] {
  const { finished } = settings;
  if (!finished) return [];
  const seen = finished.places ?? [];
  const held = placesHeldBack(withFollowed(parts, followMap(parts, seen, marks, finished.pixels)));
  return overwritten(parts, seen, marks, finished.pixels, held);
}

/** Travel roads a DM changed on the map while the drawing changed or lost their lines */
export async function roadQuestions(drawingId: string, settings: DrawingSettings, parts: readonly DrawingPart[], marks: MapMarks): Promise<DrawnRoads['questions']> {
  const pixels = pixelsFor(settings);
  const size = { width: settings.width * pixels, height: settings.height * pixels };
  const roads = roadsIn(marks.roads, settings.finished ? pixels / settings.finished.pixels : 1, size);
  return withDrawnRoads({ settings, parts, sources: await sourcesOf(drawingId, parts), shownIds: await shownIdsOf(settings.finished?.roads ?? []), roads, pixels, size, answers: new Map(), newId: () => crypto.randomUUID() }).questions;
}

export async function finishDrawing({ campaignId, drawing, settings, parts, agreed, roadAnswers = new Map() }: FinishInput, keys: CampaignKeys, identity: Identity, options: MapUploadOptions = {}): Promise<FinishResult> {
  const pixels = pixelsFor(settings);
  const sources = await sourcesOf(drawing.id, parts);
  const shownIds = await shownIdsOf(settings.finished?.roads ?? []);
  const scene = pictureScene(settings, parts);
  const finished = { pixels, digest: await digestOf(scene, settings, pixels) };
  const source: MapSource = (key) =>
    cutterBeside(
      () => new Worker(new URL('./picture.worker.ts', import.meta.url), { type: 'module' }),
      { scene, pixels, key },
      async () => openPictureCutter(scene, pixels, key),
    );
  const [grid, cell] = [gridOf(settings, pixels), settings.cell];
  const find = async (id = drawing.mapId): Promise<OpenMap | null> => {
    if (id === null) return null;
    const { maps, locked } = await loadMaps(campaignId, keys, identity);
    // It exists, so a second map would be wrong
    if (locked.some((map) => map.id === id)) throw new Error('map locked');
    return maps.find((map) => map.id === id) ?? null;
  };

  const seen = settings.finished?.places ?? [];
  /** Places and roads as the drawing knew them, when they could not be stored */
  const asBefore: Finished = { ...finished, places: seen, ...(settings.finished?.roads ? { roads: settings.finished.roads } : {}) };
  /** The drawing with what changed on the map, and its places that players must not get */
  const drawnWith = (marks: MapMarks) => {
    const followed = followMap(parts, seen, marks, pixels);
    const all = withFollowed(parts, followed);
    return { followed, all, held: placesHeldBack(all) };
  };
  /** Brings the places of the drawing onto the map. `marks`: those of the map, for its picture as it is now */
  const place = async (open: OpenMap, marks: MapMarks): Promise<Pick<FinishResult, 'finished' | 'followed' | 'marked' | 'roads'> & { changed: boolean }> => {
    const { followed, all, held } = drawnWith(marks);
    const size = open.map.payload.picture;
    const { roads, traces, questions: _questions, ...told } = withDrawnRoads({ settings, parts, sources, shownIds, roads: marks.roads, pixels, size, answers: roadAnswers, newId: () => crypto.randomUUID() });
    const next = { ...marksWith(marks, all, pixels, size, held, () => crypto.randomUUID()), roads };
    const before = marksOf(open);
    const changed = !sameMarks(next, before);
    try {
      if (changed || next.roads.off !== before.roads.off) await saveMarks(campaignId, open, next, knownFrom(await requestContentOutline(campaignId)), keys, identity);
      return { finished: { ...finished, places: spotsOf(next, pixels), ...(traces.length > 0 ? { roads: traces } : {}) }, followed, marked: true, changed, roads: told };
    } catch (err) {
      console.error('[maps] Storing the places of a drawn map failed:', err instanceof Error ? err.name : 'unknown');
      // As before, so the next "Done" tries again
      return { finished: asBefore, followed: { changed: [], removed: [] }, marked: false, changed: false, roads: null };
    }
  };

  const id = await firstMapId(drawing.id);
  const named = await find();
  // Stored by an earlier "Done" that never got an answer
  let before = named ?? (drawing.mapId === id ? null : await find(id));
  if (!before) {
    const { placed } = await createMap({ campaignId, id, title: settings.title, folder: settings.folder ?? '', placeId: settings.placeId ?? null, picture: source, grid, cell, noTravel: !isForTravel(settings) }, keys, identity, options).catch(async (err: unknown) => {
      // Another DM finished the same drawing first; or an earlier try is there after all, which the next "Done" finds
      if (isStatus(err, 409)) throw new FinishConflictError();
      if (surelyNotStored(err) || err instanceof MapUploadError) throw err;
      // The answer got lost: a map that was stored is this drawing's map
      const outline = await requestContentOutline(campaignId).catch(() => null);
      if (!outline?.some((row) => row.id === id)) throw new FinishUnknownError();
      return { placed: !settings.placeId };
    });
    try {
      await sendDrawingAction(campaignId, { action: 'link', drawingId: drawing.id, mapId: id });
    } catch (err) {
      // Without the link nobody would know the drawing it belongs to, and the next "Done" would make a second map
      const gone = await deleteMap(campaignId, { id, secretIds: [] }).then(
        () => true,
        () => false,
      );
      if (isStatus(err, 409)) throw new FinishConflictError();
      throw gone ? err : new FinishUnknownError();
    }
    const isPlain = placesOf(parts).length === 0 && !(isForTravel(settings) && parts.some(({ kind }) => kind === 'line'));
    const made = isPlain ? null : await find(id).catch(() => null);
    if (!made) return { mapId: id, finished, outcome: 'new', placed, marked: isPlain, followed: { changed: [], removed: [] }, replacedLate: [], roads: isPlain ? { taken: 0, hidden: 0, left: 0, waiting: [], hiddenAgain: [] } : null };
    const { changed: _changed, ...marks } = await place(made, marksOf(made));
    return { mapId: id, outcome: 'new', placed, replacedLate: [], ...marks };
  }
  const mapId = before.id;
  if (!named) {
    await sendDrawingAction(campaignId, { action: 'link', drawingId: drawing.id, mapId }).catch((err: unknown) => {
      throw isStatus(err, 409) ? new FinishConflictError() : err;
    });
  }
  const outcome = named ? 'changed' : 'new';
  const locked = before.secret === 'locked';
  /** Hidden places can't be read: the map keeps its places as they are, but for those players must not get */
  const keep = async (open: OpenMap, marks: MapMarks): ReturnType<typeof place> => {
    const held = placesHeldBack(parts);
    const closed = new Set(hiddenFirst(settings, parts, sources, shownIds, marks.roads));
    const next = { ...marks, places: marks.places.filter(({ nodeId }) => !held.has(nodeId)), roads: { ...marks.roads, lines: marks.roads.lines.filter((line) => !closed.has(line.id)) } };
    const changed = !sameMarks(next, marksOf(open));
    try {
      if (changed) await saveMarks(campaignId, open, next, knownFrom(await requestContentOutline(campaignId)), keys, identity);
    } catch (err) {
      console.error('[maps] Taking hidden places off a drawn map failed:', err instanceof Error ? err.name : 'unknown');
    }
    return { finished: asBefore, followed: { changed: [], removed: [] }, marked: false, changed, roads: null };
  };
  const known = new Set(agreed.map(({ nodeId, how }) => `${how} ${nodeId}`));
  const isNews = ({ nodeId, how }: Overwritten) => !known.has(`${how} ${nodeId}`);
  if (!locked) {
    const replaced = replacedBy(settings, parts, marksOf(before));
    if (replaced.some(isNews)) throw new FinishOverwritesError(replaced);
  }
  // A road into a room that is hidden now goes from players before the picture does, and keeps its name for DM roles
  const closed = locked ? [] : hiddenFirst(settings, parts, sources, shownIds, marksOf(before).roads);
  if (closed.length > 0) {
    const marks = marksOf(before);
    await saveMarks(campaignId, before, { ...marks, roads: closed.reduce(hideLine, marks.roads) }, knownFrom(await requestContentOutline(campaignId)), keys, identity);
    before = (await find(mapId)) ?? before;
  }
  if (settings.finished?.digest === finished.digest) {
    const { changed, ...marks } = await (locked ? keep : place)(before, marksOf(before));
    return { mapId, outcome: changed ? outcome : 'same', placed: true, replacedLate: [], ...marks };
  }

  const tidy = (map: { revision: number }, keep: string[], replaced: string[]) => sendDrawingAction(campaignId, { action: 'tidy', drawingId: drawing.id, mapId, revision: map.revision, keep, replaced });
  /** Files of a picture that never came into force */
  const takeBack = async (paths: readonly string[]) => {
    const now = await find();
    if (now) await tidy(now.map.handle, pathsOf(now.map.payload.picture), [...paths]);
  };
  const started = Date.now();
  const picture = await uploadMapPicture({ campaignId, mapId }, source, options, { ...UPLOAD_PARTS, remove: (_campaign, paths) => takeBack(paths) });

  const store = async (open: OpenMap): Promise<{ handle: ContentHandle; old: MapPicture; open: OpenMap; marks: MapMarks }> => {
    const { payload, handle, rekeyRequired } = open.map;
    const factor = settings.finished ? pixels / settings.finished.pixels : 1;
    const marks = marksIn(marksOf(open), factor, picture);
    // A place in a room that is hidden now goes together with the room, not a step later
    const held = locked ? placesHeldBack(parts) : drawnWith(marks).held;
    const { places, links } = marksIn({ placeId: null, places: (payload.places ?? []).filter(({ nodeId }) => !held.has(nodeId)), links: payload.links, roads: NO_ROADS }, factor, picture);
    const roads = splitRoads(marks.roads).open;
    const next: MapPayload = { ...payload, picture, grid: gridOn(grid, payload.grid), cell, links };
    if (places.length > 0) next.places = places;
    else delete next.places;
    if (hasRoads(roads)) next.roads = roads;
    else delete next.roads;
    // A new key for chosen players needs their list, as in saveMarks
    const rekey = rekeyRequired && handle.visibility !== 'selected';
    const saved = await saveWithRetry(() => {
      // Before every try: a device can fall asleep while it waits, too
      if (uploadTooOld(started)) throw new MapUploadError('failed');
      return saveCampaignContent(MAP_CONTENT, { campaignId, kind: 'map', visibility: handle.visibility, payload: next, previous: handle, rekey }, keys, identity);
    });
    return { handle: saved, old: payload.picture, marks, open: { ...open, map: { ...open.map, payload: next, handle: saved, rekeyRequired: rekeyRequired && !rekey } } };
  };
  let stored: Awaited<ReturnType<typeof store>> | null = null;
  let replacedLate: Overwritten[] = [];
  /** The picture in force before the last try */
  let old = before.map.payload.picture;
  /** The map, when an earlier try reached it although its answer got lost */
  const reached = (open: OpenMap | null) => (open?.map.payload.picture.key === picture.key ? { handle: open.map.handle, old, open, marks: marksOf(open) } : null);
  for (let tries = 1; !stored; tries += 1) {
    const open = tries === 1 ? before : await find().catch(() => Promise.reject(new FinishUnknownError()));
    stored = reached(open);
    if (stored) break;
    try {
      if (!open) throw new FinishConflictError();
      old = open.map.payload.picture;
      if (tries > 1 && open.secret !== 'locked') replacedLate = replacedBy(settings, parts, marksOf(open)).filter(isNews);
      stored = await store(open);
    } catch (err) {
      if (isStatus(err, 409) && tries < CONFLICTS_MAX) continue;
      if (err instanceof FinishConflictError) throw err;
      if (err instanceof MapUploadError) {
        await takeBack(pathsOf(picture)).catch(() => undefined);
        throw err;
      }
      // A conflict can also mean that a try before was stored without an answer
      if (isStatus(err, 409) || !surelyNotStored(err)) stored = reached(await find().catch(() => null));
      if (stored) break;
      // Not in force now, but the request may still be on its way: its files stay for a later run (leftovers.ts)
      if (!surelyNotStored(err)) throw new FinishUnknownError();
      await takeBack(pathsOf(picture)).catch(() => undefined);
      throw isStatus(err, 409) ? new FinishConflictError() : err;
    }
  }
  // Hidden marks stand in the DM part; they follow only when spots have moved
  const { changed: _changed, ...marks } = await (stored.open.secret === 'locked' ? keep : place)(stored.open, stored.marks);
  await tidyUp(stored.handle, stored.old);
  return { mapId, outcome, placed: true, replacedLate, ...marks };

  /** The old picture goes. The map is right without it: what stays now goes with the next "Done" or a day later by itself (`leftovers.ts`), in an archived campaign with the map. */
  async function tidyUp(handle: { revision: number }, old: MapPicture): Promise<void> {
    try {
      await tidy(handle, pathsOf(picture), pathsOf(old));
    } catch (err) {
      try {
        const now = isStatus(err, 409) ? await find() : null;
        if (!now || now.map.payload.picture.key !== picture.key) throw err;
        await tidy(now.map.handle, pathsOf(picture), pathsOf(old));
      } catch (last) {
        console.error('[maps] Deleting the replaced picture of a map failed:', last instanceof DrawingRequestError ? last.status : last instanceof Error ? last.name : 'unknown');
      }
    }
  }
}
