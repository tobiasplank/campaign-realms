/**
 * Drawings of the large frames (plan 20261221_plan_next_stage/04_audit_speed_and_structure.md,
 * FB-7, approved by the user on 2026-12-23): every small drawing grown for the
 * campaign banner and the head of the character sheet. Same lines, larger and
 * denser, with two strong corners and up to two quiet ones. Used by
 * scripts/generate-frames.mjs ("pnpm frames").
 */
import { MIRROR, PAD, compass, constellation, crack, frost, gilding, grain, marble, moss, ripple, rng, shards, sizeOf, splinters, twig, vine } from './drawings.mjs';

/** How far the ornaments' layer reaches outside the surface (px): the largest scale is 1.5 */
export const LARGE_PAD = PAD * 1.5;

/** Several drawings over each other, drawn from one seed */
const both =
  (...draws) =>
  (r, b, a) =>
    draws.map((draw) => draw(r, b, a)).reduce((all, part) => ({ gold: all.gold + part.gold, accent: all.accent + part.accent }), { gold: '', accent: '' });

const richVine = both(
  (r, b, a) => vine(r, b, a, 0.95),
  (r, b, a) => vine(r, b * 0.62, a * 0.6, 0.8),
);
const richTwig = both(
  (r, b, a) => twig(r, b, a, 14),
  (r, b, a) => twig(r, b * 0.55, a * 0.5, 8),
);
const richMoss = both(moss, (r, b, a) => moss(r, b * 0.5, a * 0.5));
const richCrack = both(crack, (r, b, a) => crack(r, b * 0.5, a * 0.45));
const richGrain = both(grain, (r, b, a) => grain(r, b * 0.62, a * 0.6));
const richShards = both(shards, (r, b, a) => shards(r, b * 0.45, a * 0.4));
const richSplinters = both(splinters, (r, b, a) => splinters(r, b * 0.7, a * 0.6));
const richMarble = both(marble, (r, b, a) => marble(r, b * 0.7, a * 0.7));
const fewLeaves = (r, b, a) => twig(r, b, a, 5);
const thinVine = (r, b, a) => vine(r, b, a, 0.7);

/** One ornament: how far it runs down (b) and along (a) from its corner, its seed and scale */
const at = (corner, b, a, seed, scale, draw) => ({ corner, b, a, seed, scale, draw });

/** Ornaments per drawing; the ids are those of the small frames (SMALL_FRAMES in src/lib/appearance.ts) */
const DRAWINGS = {
  vines: [at('tl', 82, 300, 4, 1.3, richVine), at('br', 70, 210, 9, 1.25, richVine), at('tr', 34, 70, 12, 1, vine), at('bl', 26, 84, 17, 1, vine)],
  moss: [at('bl', 64, 340, 3, 1.15, richMoss), at('br', 80, 200, 14, 1.1, richMoss), at('tr', 26, 90, 41, 1, thinVine)],
  twigs: [at('tl', 78, 300, 5, 1.3, richTwig), at('br', 80, 190, 11, 1.25, richTwig), at('tr', 26, 60, 18, 1, fewLeaves), at('bl', 24, 70, 33, 1, fewLeaves)],
  cracks: [at('tl', 84, 340, 6, 1.3, richCrack), at('br', 80, 240, 13, 1.3, richCrack), at('tr', 30, 70, 19, 1.05, crack), at('bl', 24, 60, 22, 1.05, crack)],
  gilding: [at('tl', 92, 380, 7, 1.3, gilding), at('br', 88, 300, 15, 1.3, gilding), at('tr', 40, 110, 20, 1.15, gilding), at('bl', 34, 90, 3, 1.15, gilding)],
  grain: [at('bl', 78, 220, 4, 1.35, richGrain), at('br', 74, 190, 25, 1.3, richGrain), at('tr', 44, 96, 10, 1.05, grain), at('tl', 34, 74, 31, 1.05, grain)],
  frost: [at('tl', 96, 220, 5, 1.1, frost), at('tr', 60, 130, 28, 1, frost), at('br', 90, 118, 12, 1, frost), at('bl', 44, 84, 33, 1, frost)],
  ripples: [at('bl', 50, 320, 4, 1.4, ripple), at('br', 40, 220, 9, 1.3, ripple), at('tl', 22, 90, 16, 1.1, ripple)],
  constellation: [at('tr', 84, 300, 3, 1.35, constellation), at('bl', 72, 220, 10, 1.3, constellation), at('tl', 36, 84, 26, 1.05, constellation)],
  shards: [at('tl', 80, 260, 6, 1.4, richShards), at('br', 80, 200, 11, 1.4, richShards), at('tr', 26, 64, 24, 1.1, shards), at('bl', 20, 50, 2, 1.1, shards)],
  marble: [at('tl', 90, 340, 4, 1.3, richMarble), at('br', 88, 260, 14, 1.3, richMarble), at('tr', 34, 90, 21, 1.1, marble), at('bl', 30, 80, 33, 1.1, marble)],
  splinters: [at('tl', 76, 300, 5, 1.4, richSplinters), at('br', 80, 210, 12, 1.4, richSplinters), at('tr', 28, 70, 29, 1.1, splinters)],
  compass: [at('tl', 80, 260, 5, 1.5, compass), at('br', 80, 200, 12, 1.5, compass), at('tr', 40, 90, 20, 1, compass), at('bl', 36, 80, 31, 1, compass)],
};

/** The two layers of a drawing, on phones shorter and less enlarged */
function layersOf(parts, phone) {
  const layers = { gold: [], accent: [] };
  for (const { corner, b, a, seed, scale, draw } of parts) {
    const down = Math.round(b * (phone ? 0.7 : 1)),
      along = Math.round(a * (phone ? 0.55 : 1)),
      s = phone ? 0.9 + (scale - 1) * 0.35 : scale;
    const drawing = draw(rng(seed), down, along);
    const { w, h } = sizeOf(down, along);
    for (const layer of ['gold', 'accent']) {
      if (!drawing[layer]) continue;
      layers[layer].push({
        corner,
        w: Math.round(w * s),
        h: Math.round(h * s),
        // The drawing's edge stays on the surface's edge, whatever its scale
        offset: Math.round((LARGE_PAD - PAD * s) * 10) / 10,
        svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w * s)}" height="${Math.round(h * s)}" viewBox="0 0 ${w} ${h}"><g transform="${MIRROR[corner](w, h)}">${drawing[layer]}</g></svg>`,
      });
    }
  }
  return layers;
}

/** Every drawing with its layers for wide screens and for phones */
export const largeFrames = () => Object.entries(DRAWINGS).map(([id, parts]) => ({ id, wide: layersOf(parts, false), phone: layersOf(parts, true) }));
