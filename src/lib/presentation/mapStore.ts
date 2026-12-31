/**
 * Puts a map on the table (plan 07b): draws what players may see of it
 * (mapSheet.ts) as one picture, stores it locked and shows it. Whatever goes
 * wrong before the last step, the table keeps what lies there. Loaded late,
 * with the code that draws maps.
 */
import { bytesToHex, utf8ToBytes } from '../crypto/encoding';
import { keyedRowId } from '../crypto/rowId';
import { surelyNotStored } from '../campaignContent/client';
import { encodePicture } from '../images/encode';
import { fetchFogGroups } from '../maps/fog/client';
import { drawMap, neededTiles } from '../maps/view/draw';
import { openFogPainter } from '../maps/view/fogPaint';
import { drawGrid } from '../maps/view/gridLines';
import { openTilePictures, type TilePictures } from '../maps/view/tilePictures';
import { MAP_EDGE_MAX, type MapView } from '../maps/tiles';
import { deleteWikiImage } from '../wiki/images';
import { uploadScaledImage, type ScaledImage } from '../wiki/imageUpload';
import { forgetFile, rememberFile } from './mapFiles';
import { MAP_PIECE_LIMITS, type MapPiece } from './mapPiece';
import { drawnArea, stateWords, wordsOf, type MapSheet, type ShowableMap } from './mapSheet';
import { renewed, type StagePayload } from './stage';
import { keepShown } from './shownSheets';
import { changeStage, showPiece, takeOff, type Opened } from './store';


function dmKeyOf({ keys }: Opened): Uint8Array {
  if (!keys.keys.dm) throw new Error('keys missing');
  return keys.keys.dm.key;
}

/** `group`: whose view of a map with fog it is */
export const stageIdOf = (context: Opened, mapId: string, group: string | null): Promise<string> => keyedRowId('table-map', context.campaignId, `${mapId} ${group ?? ''}`, dmKeyOf(context));

/** Before a map is deleted: off the table, whoever's view of its fog lies there, and out of the queue */
export async function takeOffMap(context: Opened, mapId: string): Promise<void> {
  const groups = (await fetchFogGroups(context.campaignId)).filter(({ map }) => map === mapId).map(({ group }) => group);
  await takeOff(context, mapId, await Promise.all([null, ...groups].map((group) => stageIdOf(context, mapId, group))));
}

export async function stateOf(context: Opened, sheet: MapSheet): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', utf8ToBytes(stateWords(sheet)).slice().buffer);
  return keyedRowId('table-map-state', context.campaignId, bytesToHex(new Uint8Array(digest)), dmKeyOf(context));
}

/** Without the pictures of the fog it is plain, but covers as well */
const FOG_WAIT_MS = 6000;
/** More than a picture of `edge` ever needs */
const TILES_KEPT = 2 * (MAP_EDGE_MAX / 512) ** 2;

const surface = (width: number, height: number): HTMLCanvasElement => Object.assign(document.createElement('canvas'), { width, height });

/** All tiles of a part, sharp enough for the picture */
function loadTiles(source: MapSheet['scene']['parts'][number], view: MapView, opened: TilePictures[]): Promise<TilePictures> {
  const wanted = neededTiles(source.sheet, { ...view, x: view.x - source.x, y: view.y - source.y }, 1).filter((tile) => source.source.place(tile) !== null);
  return new Promise((resolve, reject) => {
    const tiles: TilePictures = openTilePictures(source.source, { onChange: () => done(), onProblem: () => reject(new Error('tiles missing')), kept: TILES_KEPT });
    opened.push(tiles);
    const done = () => {
      if (wanted.every((tile) => tiles.get(tile))) resolve(tiles);
    };
    tiles.want(wanted);
    done();
  });
}

async function drawFog(context: CanvasRenderingContext2D, { scene }: MapSheet, view: MapView): Promise<void> {
  const { fog, size, start } = scene;
  if (!fog) return;
  const veil = surface(view.width, view.height);
  await new Promise<void>((resolve) => {
    const painter = openFogPainter(veil, { as: 'player', size }, () => finish());
    const end = window.setTimeout(() => finish(), FOG_WAIT_MS);
    const finish = () => {
      window.clearTimeout(end);
      painter.draw(view, 1);
      painter.close();
      resolve();
    };
    painter.set(fog, start);
    painter.draw(view, 1);
  });
  context.drawImage(veil, 0, 0);
}

/** The map with grid and fog, its long side at most `edge` */
export async function drawnMap(sheet: MapSheet, edge: number): Promise<HTMLCanvasElement> {
  const { scene, grid } = sheet;
  const area = drawnArea(scene);
  const scale = Math.min(1, edge / Math.max(area.width, area.height));
  const [width, height] = [Math.max(1, Math.round(area.width * scale)), Math.max(1, Math.round(area.height * scale))];
  const view: MapView = { x: -area.room, y: -area.room, scale, width, height };
  const canvas = surface(width, height);
  const opened: TilePictures[] = [];
  try {
    const layers = await Promise.all(scene.parts.map(async (part) => ({ sheet: part.sheet, x: part.x, y: part.y, get: (await loadTiles(part, view, opened)).get })));
    drawMap(canvas, scene.size, view, 1, layers, null);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas unavailable');
    if (grid) drawGrid(context, grid, scene.size, view, 1);
    await drawFog(context, sheet, view);
    return canvas;
  } finally {
    for (const tiles of opened) tiles.close();
  }
}

/** Tried in this order until the file is small enough: pictures share the campaign's room with everything else */
const STEPS = [
  { edge: MAP_PIECE_LIMITS.edge, qualities: [0.82, 0.7] },
  { edge: 3072, qualities: [0.75] },
  { edge: 2048, qualities: [0.8, 0.6] },
] as const;
const GOOD_BYTES = 2.5 * 1024 * 1024;

async function pictureOf(sheet: MapSheet): Promise<ScaledImage> {
  let best: ScaledImage | null = null;
  for (const { edge, qualities } of STEPS) {
    const canvas = await drawnMap(sheet, edge);
    const { width, height } = canvas;
    for (const quality of qualities) {
      const blob = await encodePicture(canvas, quality);
      if (!best || blob.size < best.blob.size) best = { blob, width, height };
      if (best.blob.size <= GOOD_BYTES) break;
    }
    // Safari keeps the memory of a canvas until it is empty
    canvas.width = canvas.height = 0;
    if (best && best.blob.size <= GOOD_BYTES) break;
  }
  if (!best) throw new Error('nothing drawn');
  return best;
}

/** Draws and stores the picture, then lets `put` lay the piece on the table; true when it lies there */
async function lay(context: Opened, { stageId, state, sheet }: ShowableMap, put: (piece: MapPiece) => Promise<StagePayload>): Promise<boolean> {
  const image = await uploadScaledImage(context.campaignId, await pictureOf(sheet));
  rememberFile(context.campaignId, image.path);
  const drop = async () => {
    await deleteWikiImage(image.path);
    forgetFile(image.path);
  };
  try {
    const { shown } = await put({ type: 'map', id: stageId, at: new Date().toISOString(), image, state, ...wordsOf(sheet) });
    if (shown?.type === 'map' && shown.image.path === image.path) {
      keepShown(state, sheet);
      return true;
    }
    await drop();
    return false;
  } catch (err) {
    // Without an answer it may lie there; if not, the next visit deletes it
    if (surelyNotStored(err)) await drop();
    throw err;
  }
}

export const showMap = (context: Opened, map: ShowableMap): Promise<boolean> => lay(context, map, (piece) => showPiece(context, piece));

/** The map that lies there as it is now; false when something else lies there by now */
export const renewMap = (context: Opened, map: ShowableMap): Promise<boolean> => lay(context, map, (piece) => changeStage(context, (stage) => renewed(stage, piece)));
