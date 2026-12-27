/**
 * The clouds that lie over what a group hasn't seen of a map (plan
 * 20261225_plan_map_fog.md): seamless tiles for the dark and the light
 * interface. Drawn by this script, no foreign material.
 *
 *   node scripts/maps/clouds.mjs
 */
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { clamp, layers, step } from './noise.mjs';

const OUT = fileURLToPath(new URL('../../public/maps/', import.meta.url));
const SIZE = 768;
/** Valleys and heights of the clouds */
const TONES = {
  dark: [[27, 33, 36], [96, 106, 108]],
  light: [[141, 151, 153], [237, 236, 228]],
};

const bend = [layers(41, 4, 4, 3), layers(42, 4, 4, 3)];
const body = layers(43, 5, 6, 6, 0.52);
const fine = layers(44, 20, 28, 3);

for (const [name, [low, high]] of Object.entries(TONES)) {
  const pixels = Buffer.alloc(SIZE * SIZE * 3);
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const [u, v] = [x / SIZE, y / SIZE];
      // Bent by other noise, so that they curl instead of standing in heaps
      const [du, dv] = [(bend[0](u, v) - 0.5) * 0.42, (bend[1](u, v) - 0.5) * 0.34];
      const tone = clamp(step(0.3, 0.72, body(u + du, v + dv)) + (fine(u + du * 1.4, v + dv) - 0.5) * 0.22);
      for (let color = 0; color < 3; color += 1) pixels[(y * SIZE + x) * 3 + color] = low[color] + (high[color] - low[color]) * tone;
    }
  }
  await sharp(pixels, { raw: { width: SIZE, height: SIZE, channels: 3 } }).webp({ quality: 58, effort: 6 }).toFile(`${OUT}clouds-${name}.webp`);
}
