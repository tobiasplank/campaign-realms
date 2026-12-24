/**
 * Pictures of the map view (plan 09): the parchment a map lies on, its worn
 * edge and the brass compass. All drawn by this script, no foreign material.
 *
 *   node scripts/maps/paper.mjs
 *
 * parchment.webp  seamless tile
 * edge.webp       upper half: how far the edge is worn off (alpha), lower half: the stain along it
 * compass.webp    north up
 */
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const OUT = fileURLToPath(new URL('../../public/maps/', import.meta.url));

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
function noise(seed, columns, rows) {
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
function layers(seed, columns, rows, count, fade = 0.5) {
  const all = Array.from({ length: count }, (_, n) => ({ of: noise(seed + n * 101, columns << n, rows << n), weight: fade ** n }));
  const sum = all.reduce((total, { weight }) => total + weight, 0);
  return (u, v) => all.reduce((total, { of, weight }) => total + of(u, v) * weight, 0) / sum;
}
const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const step = (low, high, value) => {
  const t = clamp((value - low) / (high - low));
  return t * t * (3 - 2 * t);
};

/** Takes the glare from it beside the dark interface */
const SHADE = [4, 6, 8];

async function parchment() {
  // Two pixels for one of the screen (PARCHMENT_FINE in src/lib/maps/view/draw.ts)
  const size = 960;
  const clouds = layers(1, 3, 3, 5);
  const stains = layers(2, 4, 4, 4);
  const fibres = layers(3, 10, 90, 3, 0.6);
  const height = layers(4, 24, 24, 4, 0.62);
  const specks = noise(5, 150, 150);
  const pixels = Buffer.alloc(size * size * 3);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const [u, v] = [x / size, y / size];
      const light = (height(u, v) - height(u + 1.5 / 640, v + 1.5 / 640)) * 1.5;
      const stain = step(0.54, 0.76, stains(u, v));
      let tone = 0.9 + (clouds(u, v) - 0.5) * 0.36 + (fibres(u, v) - 0.5) * 0.1 + light;
      tone *= 1 - stain * 0.16;
      if (specks(u, v) > 0.93) tone *= 0.93;
      const warm = stain * 0.07;
      for (const [index, base] of [214, 189, 143].entries()) pixels[(y * size + x) * 3 + index] = clamp(tone * (1 - warm * index), 0, 1.12) * base * 0.7 + SHADE[index];
    }
  }
  await sharp(pixels, { raw: { width: size, height: size, channels: 3 } }).webp({ quality: 62, effort: 6 }).toFile(`${OUT}parchment.webp`);
}

/** The outer side lies at the top */
async function edge() {
  // Three pixels for one of the screen (EDGE in src/lib/maps/view/draw.ts)
  const [width, height] = [2304, 108];
  const coast = layers(11, 9, 1, 6, 0.58);
  const nicks = noise(12, 26, 1);
  const grain = layers(13, 160, 10, 3, 0.7);
  const pixels = Buffer.alloc(width * height * 2 * 4);
  for (let x = 0; x < width; x += 1) {
    const u = x / width;
    const depth = 5 + coast(u, 0) * 34 + step(0.8, 1, nicks(u, 0)) * 16;
    for (let y = 0; y < height; y += 1) {
      const rough = (grain(u, y / height) - 0.5) * 9;
      const inside = y - depth + rough;
      const worn = 1 - step(-1.4, 1.4, inside);
      const at = (y * width + x) * 4;
      pixels[at + 3] = worn * 255;
      // Browned along the edge, strongest right at it, on the map as on the parchment
      const near = inside > 0 ? Math.exp(-inside / 14) * 0.62 : 0.62;
      const fade = step(height, height - 24, y);
      const below = at + width * height * 4;
      [pixels[below], pixels[below + 1], pixels[below + 2]] = [58, 34, 14];
      pixels[below + 3] = clamp(near * fade * (0.75 + grain(u + 0.3, y / height) * 0.5)) * 255;
    }
  }
  await sharp(pixels, { raw: { width, height: height * 2, channels: 4 } }).webp({ quality: 60, alphaQuality: 70, effort: 6 }).toFile(`${OUT}edge.webp`);
}

const point = (angle, radius) => {
  const turn = ((angle - 90) * Math.PI) / 180;
  return [500 + Math.cos(turn) * radius, 500 + Math.sin(turn) * radius].map((value) => value.toFixed(1)).join(' ');
};

/** Brass that mirrors its surroundings: light and dark along the ring */
function ring(outer, inner, shift) {
  const parts = [];
  for (let angle = 0; angle < 360; angle += 2) {
    const turn = ((angle + shift) * Math.PI) / 180;
    const shine = clamp(0.5 + 0.3 * Math.cos(turn - 5.4) + 0.2 * Math.cos(3 * turn + 0.6) + 0.12 * Math.cos(7 * turn));
    const [dark, bright] = [[84, 52, 16], [255, 226, 146]];
    const color = dark.map((low, index) => Math.round(low + (bright[index] - low) * shine ** 1.25));
    parts.push(`<path d="M${point(angle - 0.4, outer)}L${point(angle + 2.4, outer)}L${point(angle + 2.4, inner)}L${point(angle - 0.4, inner)}Z" fill="rgb(${color})"/>`);
  }
  return parts.join('');
}
/** One point of the rose, its left half in the light and its right half in the shadow */
const ray = (angle, length, width, light, dark) =>
  `<path d="M${point(angle, length)}L${point(angle - 45, width)}L500 500Z" fill="${light}"/><path d="M${point(angle, length)}L${point(angle + 45, width)}L500 500Z" fill="${dark}"/>`;

async function compass() {
  const ticks = Array.from({ length: 72 }, (_, n) => {
    const long = n % 9 === 0 ? 34 : n % 3 === 0 ? 24 : 14;
    return `<path d="M${point(n * 5, 352)}L${point(n * 5, 352 - long)}" stroke="#3b2510" stroke-width="${n % 9 === 0 ? 7 : 4}"/>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 1000 1000">
  <defs>
    <radialGradient id="dial" cx="42%" cy="36%" r="70%"><stop offset="0" stop-color="#f6e8c4"/><stop offset=".55" stop-color="#e2c994"/><stop offset="1" stop-color="#9d7a42"/></radialGradient>
    <radialGradient id="hollow" cx="50%" cy="50%" r="50%"><stop offset=".8" stop-color="#1c0f04" stop-opacity="0"/><stop offset="1" stop-color="#1c0f04" stop-opacity=".62"/></radialGradient>
    <radialGradient id="hub" cx="36%" cy="30%" r="75%"><stop offset="0" stop-color="#fff0be"/><stop offset=".4" stop-color="#cf9c44"/><stop offset="1" stop-color="#4d2f0c"/></radialGradient>
    <linearGradient id="glass" x1=".15" y1="0" x2=".7" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset=".42" stop-color="#fff" stop-opacity=".05"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="14"/></filter>
    <filter id="low" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="7"/></filter>
    <filter id="age" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".014" numOctaves="4" seed="8"/><feColorMatrix values="0 0 0 0 .32  0 0 0 0 .19  0 0 0 0 .06  1.5 0 0 0 -.62"/><feComposite in2="SourceGraphic" operator="in"/></filter>
  </defs>
  <circle cx="506" cy="520" r="456" fill="#000" opacity=".5" filter="url(#soft)"/>
  ${ring(460, 424, 0)}
  ${ring(426, 402, 180)}
  ${ring(404, 372, 24)}
  <circle cx="500" cy="500" r="460" fill="none" stroke="#3a2208" stroke-width="5"/>
  <circle cx="500" cy="500" r="425" fill="none" stroke="#3a2208" stroke-width="4" opacity=".8"/>
  <circle cx="500" cy="500" r="403" fill="none" stroke="#3a2208" stroke-width="4" opacity=".8"/>
  <circle cx="500" cy="500" r="374" fill="url(#dial)"/>
  <circle cx="500" cy="500" r="374" fill="#fff" filter="url(#age)"/>
  <circle cx="500" cy="500" r="354" fill="none" stroke="#3b2510" stroke-width="4"/>
  <circle cx="500" cy="500" r="300" fill="none" stroke="#3b2510" stroke-width="3" opacity=".6"/>
  ${ticks}
  <g opacity=".85">${[45, 135, 225, 315].map((angle) => ray(angle, 178, 52, '#b98a45', '#6d4619')).join('')}</g>
  ${[90, 180, 270].map((angle) => ray(angle, 262, 68, '#a8763a', '#4e3013')).join('')}
  ${ray(0, 214, 68, '#a8763a', '#4e3013')}
  <g transform="translate(500 232)"><path d="M-46 44V-44h22l46 58v-58h24v88h-22l-46-58v58z" fill="#2c1908" stroke="#f0dcae" stroke-width="14" paint-order="stroke"/></g>
  <circle cx="500" cy="500" r="374" fill="url(#hollow)"/>
  <g transform="translate(10 20)" opacity=".5" filter="url(#low)"><path d="M500 304L540 500L500 734L460 500Z" fill="#000"/></g>
  <path d="M500 296L462 500H500Z" fill="#d9503c"/><path d="M500 296L538 500H500Z" fill="#8a1f16"/>
  <path d="M500 726L462 500H500Z" fill="#cdd5db"/><path d="M500 726L538 500H500Z" fill="#66727d"/>
  <path d="M500 296L538 500L500 726L462 500Z" fill="none" stroke="#1d1206" stroke-width="4"/>
  <circle cx="500" cy="500" r="42" fill="url(#hub)" stroke="#2f1c07" stroke-width="4"/>
  <path d="M500 134a366 366 0 0 1 340 230c-120-90-420-120-640 60a366 366 0 0 1 300-290z" fill="url(#glass)"/>
  </svg>`;
  await sharp(Buffer.from(svg)).resize(264, 264, { kernel: 'lanczos3' }).webp({ quality: 84, alphaQuality: 90, effort: 6 }).toFile(`${OUT}compass.webp`);
}

await Promise.all([parchment(), edge(), compass()]);
