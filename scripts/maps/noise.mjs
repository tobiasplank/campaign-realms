/** Seamless noise for the drawn pictures of maps (paper.mjs, materials.mjs); the same for the same seed */

function random(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth noise from 0 to 1 that repeats after `columns` x `rows` cells */
export function noise(seed, columns, rows) {
  const next = random(seed);
  const cells = Float32Array.from({ length: columns * rows }, next);
  const at = (x, y) => cells[(((y % rows) + rows) % rows) * columns + (((x % columns) + columns) % columns)];
  const soft = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  return (u, v) => {
    const [x, y] = [u * columns, v * rows];
    const [x0, y0] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [soft(x - x0), soft(y - y0)];
    const upper = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
    return upper * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
  };
}

/** Layers of noise, each finer and weaker */
export function layers(seed, columns, rows, count, fade = 0.5) {
  const all = Array.from({ length: count }, (_, n) => ({ of: noise(seed + n * 101, columns << n, rows << n), weight: fade ** n }));
  const sum = all.reduce((total, { weight }) => total + weight, 0);
  return (u, v) => all.reduce((total, { of, weight }) => total + of(u, v) * weight, 0) / sum;
}
export const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
export const step = (low, high, value) => {
  const t = clamp((value - low) / (high - low));
  return t * t * (3 - 2 * t);
};
