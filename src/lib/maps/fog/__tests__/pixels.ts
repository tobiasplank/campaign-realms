/** Pictures of tiles for tests: the pixels as they are, with their size in front */
import type { TilePixels } from '../burn';
import type { TileCodec } from '../make';
import { TILE_EDGE } from '../../tiles';

const HEAD = 8;

export const plain = ({ width, height, data }: TilePixels): Uint8Array => {
  const bytes = new Uint8Array(HEAD + data.length);
  new Uint32Array(bytes.buffer, 0, 2).set([width, height]);
  bytes.set(data, HEAD);
  return bytes;
};

export const pixelsOf = (picture: Uint8Array): TilePixels => {
  const [width, height] = new Uint32Array(picture.slice(0, HEAD).buffer);
  return { width, height, data: new Uint8ClampedArray(picture.slice(HEAD)) };
};

export const codec: TileCodec = {
  decode: async (picture) => pixelsOf(picture),
  encode: async (pixels) => plain(pixels),
  random: (bytes) => bytes.fill(7),
};

/** A tile of level 0 in one color, which tells it from the others */
export const tileOf = (red: number, { width, height } = { width: TILE_EDGE, height: TILE_EDGE }): TilePixels => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let at = 0; at < data.length; at += 4) data.set([red, 100, 200, 255], at);
  return { width, height, data };
};

export const pixelAt = ({ width, data }: TilePixels, x: number, y: number): number[] => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
