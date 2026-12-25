/**
 * "Done" (plan 20261224_plan_map_drawing.md, section 4): makes the map
 * players see from a drawing. The first time it creates the map, later it
 * replaces its picture under a new key; until the map is stored the old
 * picture stays untouched. Nothing secret reaches picture or map, and
 * nothing is sent when players would see no difference.
 */
import type { CampaignKeys } from '../../campaign/keys';
import { ContentRequestError, requestContentOutline, saveCampaignContent, type ContentHandle } from '../../campaignContent/client';
import { saveWithRetry } from '../../campaignContent/library';
import { bytesToBase64 } from '../../crypto/encoding';
import type { Identity } from '../../crypto/identity';
import { cutterBeside } from '../cutBeside';
import { MAP_CONTENT } from '../kinds';
import type { MapPayload, MapPicture } from '../map';
import type { MapMarks } from '../marks';
import { knownFrom, loadMaps, marksOf, saveMarks, type OpenMap } from '../marksStore';
import { createMap, deleteMap, surelyNotStored } from '../store';
import { MAP_EDGE_MAX } from '../tiles';
import { UPLOAD_PARTS, uploadMapPicture, type MapSource, type MapUploadOptions } from '../upload';
import { DrawingRequestError, sendDrawingAction } from './client';
import { gridLines } from './measures';
import type { DrawnScene } from './paint';
import type { DrawingPart } from './parts';
import { openPictureCutter } from './picture';
import type { DrawingSettings } from './settings';
import { pictureParts } from './visible';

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
export const pictureScene = ({ width, height, ground }: DrawingSettings, parts: readonly DrawingPart[]) => ({ width, height, base: ground, parts: pictureParts(parts) }) satisfies DrawnScene;

const gridOf = ({ grid }: DrawingSettings, pixels: number): MapPayload['grid'] => {
  if (!grid) return null;
  const lines = gridLines(grid.shape);
  return { ...grid, size: pixels, originX: lines.originX * pixels, originY: lines.originY * pixels };
};

async function digestOf(scene: DrawnScene, { cell, grid }: DrawingSettings, pixels: number): Promise<string> {
  // The name of a room is only a note for DMs
  const parts = scene.parts.map((part) => (part.kind === 'room' ? { ...part, name: '' } : part));
  const text = JSON.stringify([{ ...scene, parts }, cell, grid, pixels]);
  return bytesToBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
}

/** Marks at the same spots of a picture with other pixels; what lies beyond a new edge stands at the edge */
export function marksIn(marks: MapMarks, factor: number, { width, height }: { width: number; height: number }): MapMarks {
  const move = <T extends { x: number; y: number }>(mark: T): T => ({ ...mark, x: Math.min(width, mark.x * factor), y: Math.min(height, mark.y * factor) });
  return { ...marks, places: marks.places.map(move), links: marks.links.map(move) };
}

export interface FinishInput {
  campaignId: string;
  drawing: { id: string; mapId: string | null };
  settings: DrawingSettings;
  parts: readonly DrawingPart[];
}

export interface FinishResult {
  mapId: string;
  /** Belongs into the settings of the drawing */
  finished: Finished;
  outcome: 'new' | 'changed' | 'same';
  /** False when the map was stored without its place */
  placed: boolean;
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

export async function finishDrawing({ campaignId, drawing, settings, parts }: FinishInput, keys: CampaignKeys, identity: Identity, options: MapUploadOptions = {}): Promise<FinishResult> {
  const pixels = pixelsFor(settings);
  const scene = pictureScene(settings, parts);
  const finished = { pixels, digest: await digestOf(scene, settings, pixels) };
  const source: MapSource = (key) =>
    cutterBeside(
      () => new Worker(new URL('./picture.worker.ts', import.meta.url), { type: 'module' }),
      { scene, pixels, key },
      async () => openPictureCutter(scene, pixels, key),
    );
  const [grid, cell] = [gridOf(settings, pixels), settings.cell];
  const find = async (): Promise<OpenMap | null> => {
    if (drawing.mapId === null) return null;
    const { maps, locked } = await loadMaps(campaignId, keys, identity);
    // It exists, so a second map would be wrong
    if (locked.some(({ id }) => id === drawing.mapId)) throw new Error('map locked');
    return maps.find(({ id }) => id === drawing.mapId) ?? null;
  };

  const before = await find();
  if (!before) {
    const { handle, placed } = await createMap({ campaignId, title: settings.title, folder: '', placeId: settings.placeId ?? null, picture: source, grid, cell }, keys, identity, options);
    try {
      await sendDrawingAction(campaignId, { action: 'link', drawingId: drawing.id, mapId: handle.id });
    } catch (err) {
      // Without the link nobody would know the drawing it belongs to, and the next "Done" would make a second map
      await deleteMap(campaignId, { id: handle.id, secretIds: [] }).catch(() => undefined);
      throw isStatus(err, 409) ? new FinishConflictError() : err;
    }
    return { mapId: handle.id, finished, outcome: 'new', placed };
  }
  const mapId = before.id;
  if (settings.finished?.digest === finished.digest) return { mapId, finished, outcome: 'same', placed: true };

  const tidy = (map: { revision: number }, keep: string[], replaced: string[]) => sendDrawingAction(campaignId, { action: 'tidy', drawingId: drawing.id, mapId, revision: map.revision, keep, replaced });
  /** Files of a picture that never came into force */
  const takeBack = async (paths: readonly string[]) => {
    const now = await find();
    if (now) await tidy(now.map.handle, pathsOf(now.map.payload.picture), [...paths]);
  };
  const picture = await uploadMapPicture({ campaignId, mapId }, source, options, { ...UPLOAD_PARTS, remove: (_campaign, paths) => takeBack(paths) });

  const store = async (open: OpenMap): Promise<{ handle: ContentHandle; old: MapPicture; open: OpenMap; marks: MapMarks }> => {
    const { payload, handle, rekeyRequired } = open.map;
    const factor = settings.finished ? pixels / settings.finished.pixels : 1;
    const marks = marksIn(marksOf(open), factor, picture);
    const { places, links } = marksIn({ placeId: null, places: payload.places ?? [], links: payload.links }, factor, picture);
    const next: MapPayload = { ...payload, picture, grid, cell, links, ...(payload.places ? { places } : {}) };
    // A new key for chosen players needs their list, as in saveMarks
    const rekey = rekeyRequired && handle.visibility !== 'selected';
    const saved = await saveWithRetry(() => saveCampaignContent(MAP_CONTENT, { campaignId, kind: 'map', visibility: handle.visibility, payload: next, previous: handle, rekey }, keys, identity));
    return { handle: saved, old: payload.picture, marks, open: { ...open, map: { ...open.map, payload: next, handle: saved, rekeyRequired: rekeyRequired && !rekey } } };
  };
  let stored: Awaited<ReturnType<typeof store>> | null = null;
  for (let tries = 1; !stored; tries += 1) {
    const open = tries === 1 ? before : await find();
    try {
      if (!open) throw new FinishConflictError();
      stored = await store(open);
    } catch (err) {
      if (isStatus(err, 409) && tries < CONFLICTS_MAX) continue;
      if (surelyNotStored(err)) await takeBack(pathsOf(picture)).catch(() => undefined);
      throw isStatus(err, 409) ? new FinishConflictError() : err;
    }
  }
  // Hidden marks stand in the DM part; they follow only when spots have moved
  if (JSON.stringify(stored.marks) !== JSON.stringify(marksOf(stored.open))) {
    await saveMarks(campaignId, stored.open, stored.marks, knownFrom(await requestContentOutline(campaignId)), keys, identity).catch((err: unknown) => {
      console.error('[maps] Moving hidden places of a map failed:', err instanceof Error ? err.name : 'unknown');
    });
  }
  await tidyUp(stored.handle, stored.old);
  return { mapId, finished, outcome: 'changed', placed: true };

  /** The old picture goes. The map is right without it: what stays now goes with the next "Done", in an archived campaign with the map. */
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
