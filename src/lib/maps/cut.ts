/**
 * Cuts a picture into locked map files (plan 09, phase 2). Runs in the
 * worker (`cut.worker.ts`) and, where none starts, on the page. Every tile is
 * drawn straight from the picture: no canvas is larger than one tile, since
 * phones refuse large ones. Drawing it anew also drops what cameras write
 * into a file, such as the place it was taken.
 */
import { lockTile, tileKey } from './tileKeys';
import { packPlan, storedSize, tileArea, tilePixels, TILE_EDGE, type MapSize } from './tiles';

/** Quality of painted tiles, from the measurements of phase 1 */
const QUALITY = 0.82;

export interface CutFile {
  /** The locked tiles one after the other, in the order of `packPlan` */
  bytes: Uint8Array;
  lengths: number[];
}

export interface Cutter {
  /** Size the map is stored in */
  size: MapSize;
  /** One file of `packPlan(size)` */
  file: (index: number) => Promise<CutFile>;
  /** Frees the picture */
  close: () => void;
}

interface Sheet {
  draw: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  /** The drawn tile in a compressed format */
  picture: () => Promise<Blob>;
}

/** WebP, or JPEG where the browser can't write WebP (Safari answers with a far larger PNG) */
async function compressed(write: (type: string) => Promise<Blob | null>): Promise<Blob> {
  const webp = await write('image/webp');
  if (webp?.type === 'image/webp') return webp;
  const jpeg = await write('image/jpeg');
  if (jpeg?.type !== 'image/jpeg') throw new Error('tile not written');
  return jpeg;
}

function newSheet(): Sheet {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(TILE_EDGE, TILE_EDGE);
    const draw = canvas.getContext('2d');
    if (draw) return { draw, picture: () => compressed((type) => canvas.convertToBlob({ type, quality: QUALITY })) };
  }
  const canvas = document.createElement('canvas');
  const draw = canvas.getContext('2d');
  if (!draw) throw new Error('canvas unavailable');
  return { draw, picture: () => compressed((type) => new Promise((resolve) => canvas.toBlob(resolve, type, QUALITY))) };
}

/** Null when the browser can't read the picture */
export async function openCutter(picture: Blob, mapKey: Uint8Array): Promise<Cutter | null> {
  const bitmap = await createImageBitmap(picture).catch(() => null);
  if (!bitmap) return null;
  const source = { width: bitmap.width, height: bitmap.height };
  const size = storedSize(source);
  const plan = packPlan(size);
  const sheet = newSheet();
  return {
    size,
    close: () => bitmap.close(),
    file: async (index) => {
      const tiles = plan[index];
      if (!tiles) throw new Error('no such map file');
      const parts: Uint8Array[] = [];
      for (const tile of tiles) {
        const area = tileArea(size, tile);
        const { width, height } = tilePixels(size, tile);
        const [across, down] = [source.width / size.width, source.height / size.height];
        // Setting the size also empties the sheet
        sheet.draw.canvas.width = width;
        sheet.draw.canvas.height = height;
        sheet.draw.imageSmoothingQuality = 'high';
        sheet.draw.drawImage(bitmap, area.x * across, area.y * down, area.width * across, area.height * down, 0, 0, width, height);
        const drawn = new Uint8Array(await (await sheet.picture()).arrayBuffer());
        parts.push(await lockTile(await tileKey(mapKey, tile), tile, drawn));
      }
      const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
      let at = 0;
      for (const part of parts) {
        bytes.set(part, at);
        at += part.length;
      }
      return { bytes, lengths: parts.map((part) => part.length) };
    },
  };
}
