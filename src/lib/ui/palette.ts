/**
 * Picks a few colors from an image (the portrait aura of the paper doll).
 * The browser part draws the image small onto a canvas; `pickColors` then
 * chooses random, clearly different and not too dull colors from the pixels.
 */

export type Rgb = readonly [number, number, number];

const saturation = ([r, g, b]: Rgb) => {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
};
const lightness = ([r, g, b]: Rgb) => (Math.max(r, g, b) + Math.min(r, g, b)) / 510;
const distance = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Up to `count` colors from RGBA pixel data: skips transparent, near black
 * and near white pixels, prefers saturated ones and keeps picks apart.
 * Dull images still give colors (the threshold drops when too few remain).
 */
export function pickColors(data: ArrayLike<number>, count: number, random: () => number = Math.random): Rgb[] {
  const pixels: Rgb[] = [];
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const pixel: Rgb = [data[i], data[i + 1], data[i + 2]];
    const light = lightness(pixel);
    if (light < 0.08 || light > 0.94) continue;
    pixels.push(pixel);
  }
  for (const minSaturation of [0.35, 0.15, 0]) {
    const pool = pixels.filter((pixel) => saturation(pixel) >= minSaturation);
    if (pool.length < count) continue;
    const picks: Rgb[] = [];
    for (let attempt = 0; attempt < pool.length * 2 && picks.length < count; attempt++) {
      const pixel = pool[Math.floor(random() * pool.length)];
      if (picks.every((pick) => distance(pick, pixel) > 48)) picks.push(pixel);
    }
    if (picks.length > 0) return picks;
  }
  return [];
}

/** Colors of an image element (same origin or blob URL); empty when it can't be read */
export function imageColors(image: HTMLImageElement, count: number): Rgb[] {
  if (!image.complete || image.naturalWidth === 0) return [];
  const size = 24;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return [];
  try {
    context.drawImage(image, 0, 0, size, size);
    return pickColors(context.getImageData(0, 0, size, size).data, count);
  } catch {
    // A tainted canvas (foreign image) can't be read
    return [];
  }
}

export const rgbText = ([r, g, b]: Rgb) => `rgb(${r} ${g} ${b})`;
