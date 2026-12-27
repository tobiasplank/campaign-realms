/** Pictures of tiles to pixels and back (plan 20261225_plan_map_fog.md); in the worker and on the page */
import { newSheet, type Sheet } from '../cut';
import type { TileCodec } from './make';

/** `getRandomValues` fills at most this many bytes at once */
const RANDOM_MAX = 65_536;

export function browserCodec(): TileCodec {
  let sheet: Sheet | null = null;
  const empty = (width: number, height: number): Sheet => {
    sheet ??= newSheet();
    // Setting the size also empties the sheet
    Object.assign(sheet.draw.canvas, { width, height });
    return sheet;
  };
  return {
    decode: async (picture) => {
      const bitmap = await createImageBitmap(new Blob([picture.slice().buffer]));
      const { width, height } = bitmap;
      const { draw } = empty(width, height);
      draw.drawImage(bitmap, 0, 0);
      bitmap.close();
      return { width, height, data: draw.getImageData(0, 0, width, height).data };
    },
    encode: async ({ width, height, data }) => {
      const { draw, picture } = empty(width, height);
      draw.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
      return new Uint8Array(await (await picture()).arrayBuffer());
    },
    random: (bytes) => {
      for (let at = 0; at < bytes.length; at += RANDOM_MAX) crypto.getRandomValues(bytes.subarray(at, at + RANDOM_MAX) as Uint8Array<ArrayBuffer>);
    },
  };
}
