// @ts-check
/**
 * Generates the ornaments of the frame sets (plan 20261219, phase 5) for the
 * initial, list rules and the classic large frame, the small frames of cards
 * and lists (plan 20261221_plan_next_stage/02_interface_polish.md, phase 2.1)
 * and the large frames grown from them (04_audit_speed_and_structure.md, FB-7).
 *
 * What every frame shares goes into src/styles/frames.generated.css, a part of
 * global.css. Each drawing is a stylesheet of its own in src/styles/frames/
 * (`small-<id>`, `large-<id>`, `large-classic-<set>`, `set-<set>`), so a page
 * loads only the chosen ones (src/lib/frameFiles.ts, plan
 * 20261223_audit_2a_fixplan.md, S6), with its pictures beside it.
 *
 * Every ornament is an SVG used as a CSS mask, so its color comes from the
 * theme tokens and a frame set switches without new markup:
 *   - `::before` carries the gold layer (lines, scrolls, stems),
 *   - `::after` the second layer (leaves and crystals in the accent color,
 *     the discs under the runic circles in the surface color).
 * Modules only set the level (`realm-frame realm-frame--hero|standard|list`,
 * `realm-initial`). Initials take the set from `data-frame` on <html>, heroes
 * the drawing from `data-large-frame` (`classic`: the set's own frame), cards
 * and lists from `data-small-frame`; neighbouring cards name another version
 * of it with `data-drawing="2"` or `"3"`.
 * The vines are drawn from fixed seeds, so they look the same on every build.
 *
 * Usage: pnpm frames
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAD, smallFrames } from './frames/drawings.mjs';
import { LARGE_PAD, largeFrames } from './frames/large.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** @param {number} n */
const f = (n) => Math.round(n * 10) / 10;

/** @param {string} svg */
const url = (svg) =>
  `url("data:image/svg+xml,${svg
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/"/g, "'")
    .replace(/[%#<>{}]/g, (c) => encodeURIComponent(c))}")`;

/**
 * @param {number} w
 * @param {number} h
 * @param {string} body
 */
const doc = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

/** Mirrors a top-left drawing into another corner. @param {'tl'|'tr'|'bl'|'br'} corner @param {number} w @param {number} h @param {string} body */
const mirror = (corner, w, h, body) =>
  corner === 'tl' ? body : `<g transform="${{ tr: `translate(${w} 0) scale(-1 1)`, bl: `translate(0 ${h}) scale(1 -1)`, br: `translate(${w} ${h}) scale(-1 -1)` }[corner]}">${body}</g>`;

const POSITION = { tl: 'left top', tr: 'right top', bl: 'left bottom', br: 'right bottom' };

/**
 * One mask layer: an image at a position with its size.
 * @param {string} image @param {string} position @param {string} size
 */
const layer = (image, position, size) => `${image} ${position} / ${size} no-repeat`;

/** A straight line as a mask layer @param {string} position @param {string} size @param {number} [alpha] */
const line = (position, size, alpha = 1) => layer(`linear-gradient(rgba(0,0,0,${alpha}) 0 0)`, position, size);

/** An empty mask: nothing of the layer shows */
const NONE = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"/>')}")`;

// -----------------------------------------------------------------------------
// Ranken: wild vines, every corner different (seeded)
// -----------------------------------------------------------------------------

/** @param {number} seed */
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** Catmull-Rom spline through points as cubic Béziers @param {number[][]} pts */
function smooth(pts) {
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d;
}

/** @param {number} x @param {number} y @param {number} deg @param {number} s */
const leaf = (x, y, deg, s) =>
  `<path transform="translate(${f(x)} ${f(y)}) rotate(${f(deg)})" d="M0 0C${f(s * 0.3)} ${f(-s * 0.38)} ${f(s * 0.78)} ${f(-s * 0.36)} ${s} 0C${f(s * 0.78)} ${f(s * 0.36)} ${f(s * 0.3)} ${f(s * 0.38)} 0 0Z" fill="rgba(0,0,0,.55)" stroke-width=".7"/><path transform="translate(${f(x)} ${f(y)}) rotate(${f(deg)})" d="M0 0L${f(s * 0.85)} 0" stroke-width=".7"/>`;

/** @param {number} x @param {number} y @param {number} dir @param {number} r */
const curl = (x, y, dir, r) =>
  `<path d="M${f(x)} ${f(y)}c${f(dir * r * 0.2)} ${f(-r)} ${f(dir * r * 1.3)} ${f(-r * 1.1)} ${f(dir * r * 1.3)} ${f(-r * 0.2)}c0 ${f(r * 0.6)} ${f(-dir * r * 0.7)} ${f(r * 0.6)} ${f(-dir * r * 0.55)} ${f(r * 0.05)}" stroke-width="1.1"/>`;

const VINE_PAD = 22;

/**
 * A vine for the top-left corner: it climbs `b` px down the left edge and
 * runs `a` px along the top. The card corner sits at (VINE_PAD, VINE_PAD).
 * @param {{ a: number; b: number; seed: number; leaves?: number; curls?: number; out?: number; scale?: number }} options
 */
function vine({ a, b, seed, leaves = 7, curls = 2, out = 8, scale = 1 }) {
  const r = rng(seed), P = VINE_PAD;
  /** @type {number[][]} */
  const pts = [];
  for (let y = P + b; y > P + 30; y -= 22 + r() * 14) pts.push([P + (r() - 0.55) * out, y]);
  pts.push([P + 3 + r() * 3, P + 12 + r() * 4], [P + 12 + r() * 4, P + 3 + r() * 3]);
  for (let x = P + 34; x < P + a; x += 24 + r() * 16) pts.push([x, P + (r() - 0.55) * out]);
  let gold = `<path d="${smooth(pts)}" stroke-width="1.6"/>`;
  const twin = pts.slice(Math.floor(pts.length * 0.3), Math.floor(pts.length * 0.75)).map(([x, y], i) => [x + (i % 2 ? 3 : -3), y + (i % 2 ? -3 : 3)]);
  if (twin.length > 2) gold += `<path d="${smooth(twin)}" stroke-width=".8" stroke="rgba(0,0,0,.55)"/>`;
  let accent = '';
  const step = Math.max(1, Math.floor(pts.length / leaves));
  for (let i = 1; i < pts.length - 1; i += step) {
    const [x, y] = pts[i], [nx, ny] = pts[i + 1];
    const tangent = (Math.atan2(ny - y, nx - x) * 180) / Math.PI;
    const side = i % 2 ? 1 : -1;
    accent += leaf(x, y, tangent + side * (40 + r() * 25), (11 + r() * 9) * scale);
    if (r() > 0.45) accent += leaf(x, y, tangent - side * (45 + r() * 20), (7 + r() * 6) * scale);
  }
  for (let c = 0; c < curls; c++) {
    const [x, y] = pts[Math.floor(r() * (pts.length - 2)) + 1];
    gold += curl(x, y, r() > 0.5 ? 1 : -1, (6 + r() * 6) * scale);
  }
  const [ex, ey] = pts[pts.length - 1];
  gold += `<circle cx="${f(ex)}" cy="${f(ey)}" r="1.8" fill="#000" stroke="none"/>`;
  return { w: P + a + 30, h: P + b + 30, gold, accent };
}

/**
 * Vines at the given corners as gold and accent mask layers.
 * @param {Partial<Record<'tl'|'tr'|'bl'|'br', Parameters<typeof vine>[0]>>} corners
 */
function vines(corners) {
  const gold = [], accent = [];
  for (const [corner, options] of /** @type {Array<['tl'|'tr'|'bl'|'br', Parameters<typeof vine>[0]]>} */ (Object.entries(corners))) {
    const v = vine(options);
    gold.push(layer(url(doc(v.w, v.h, mirror(corner, v.w, v.h, v.gold))), POSITION[corner], `${v.w}px ${v.h}px`));
    accent.push(layer(url(doc(v.w, v.h, mirror(corner, v.w, v.h, v.accent))), POSITION[corner], `${v.w}px ${v.h}px`));
  }
  return { gold, accent };
}

// -----------------------------------------------------------------------------
// Artwork of the other sets (top-left corner, origin at 0 0)
// -----------------------------------------------------------------------------

/** Gold hero: scrolls reaching out over the corner (96 x 96, card corner at 24 24) */
const OUTWARD = `<path d="M96 24H38C30 24 24 30 24 38V96" stroke-width="1.6"/><path d="M90 30H40C35 30 30 35 30 40V90" stroke-width=".8" stroke="rgba(0,0,0,.5)"/><path d="M44 24C44 12 34 5 24 7 16 9 15 19 22 20c5 1 7-4 3-6" stroke-width="1.5"/><path d="M24 44C12 44 5 34 7 24 9 16 19 15 20 22c1 5-4 7-6 3" stroke-width="1.5"/><path d="M14 14 5 5" stroke-width="1.3"/><path d="M5 5 1.5 6.5 3 3 6.5 1.5Z" fill="#000"/><path d="M58 24c4-5 10-5 13 0M24 58c-5 4-5 10 0 13" stroke-width="1.1" stroke="rgba(0,0,0,.8)"/><circle cx="38" cy="38" r="2" fill="#000" stroke="none"/>`;
/** Gold on phones: a double line with a dot and two notches in the corner (64 x 64) */
const FILIGREE = `<path d="M1.5 63V14C1.5 7 7 1.5 14 1.5H63" stroke-width="1.6"/><path d="M7.5 56V18C7.5 12 12 7.5 18 7.5H56" stroke-width=".8" stroke="rgba(0,0,0,.55)"/><circle cx="14" cy="14" r="2.3" fill="#000" stroke="none"/><path d="M44 1.5c2 3.5 6 3.5 8 0M1.5 44c3.5 2 3.5 6 0 8" stroke-width="1.1"/>`;

/** @param {number} x @param {number} y @param {number} s */
const STAR = (x, y, s) => `<path transform="translate(${x} ${y}) scale(${s})" d="M0-6 1.3-1.3 6 0 1.3 1.3 0 6-1.3 1.3-6 0-1.3-1.3Z" fill="#000" stroke="none"/>`;
/** Spiegel: concave corner with star (60 x 60, card corner at 16 16) */
const MIRROR = `<g transform="translate(16 16)"><path d="M0.8 20A19.2 19.2 0 0 0 20 0.8" stroke-width="1.4"/><path d="M6.8 26.4A26 26 0 0 0 26.4 6.8" stroke-width=".7" stroke="rgba(0,0,0,.55)"/><path d="M13.6 13.6 4 4" stroke-width=".9" stroke="rgba(0,0,0,.7)"/>${STAR(-1, -1, 0.9)}<circle cx="-9" cy="6" r=".9" fill="#000" stroke="none"/><circle cx="6" cy="-9" r=".9" fill="#000" stroke="none"/></g>`;
/** Spiegel hero crest: moon with stars (140 x 30) */
const MOON = `<path d="M4 15H50M90 15H136" stroke-width=".8" stroke="rgba(0,0,0,.7)"/><circle cx="50" cy="15" r="1.2" fill="#000" stroke="none"/><circle cx="90" cy="15" r="1.2" fill="#000" stroke="none"/><path d="M70 3A12 12 0 1 0 82 21 9.5 9.5 0 1 1 70 3Z" fill="#000" stroke="none"/>${STAR(80, 11, 0.55)}${STAR(62, 7, 0.35)}`;

/** Kristall: chamfered corner with amethyst crystals (70 x 70, card corner at 24 24) */
const CRYSTAL = `<g transform="translate(24 24)"><path d="M0 46V8L8 0H46" stroke-width="1.5"/><g fill="rgba(0,0,0,.18)" stroke-width="1"><path d="M4 4-16-16-19-9-6 7Z"/><path d="M4 4-16-16-9-19 7-6Z"/><path d="M2 12-14 2-17 7-2 16Z"/><path d="M12 2 2-14 7-17 16-2Z"/><path d="M-3 22-14 16-14 21-4 26Z"/></g><path d="M4 4-16-16M2 12-14 2M12 2 2-14" stroke-width=".6" stroke="rgba(0,0,0,.6)"/></g>`;
/** Kristall hero crest (80 x 34) */
const CRYSTAL_TOP = `<g fill="rgba(0,0,0,.2)" stroke-width="1"><path d="M40 0 47 12 40 30 33 12Z"/><path d="M28 10 32 18 28 30 24 18Z"/><path d="M52 10 56 18 52 30 48 18Z"/></g><path d="M40 0V30M33 12H47" stroke-width=".6" stroke="rgba(0,0,0,.6)"/>`;

/** Zirkel: runic circle (52 x 52, centre on the card corner) and its disc */
const SIGIL = `<g transform="translate(26 26)"><circle r="15" stroke-width="1.3"/><circle r="11" stroke-width=".7" stroke="rgba(0,0,0,.6)"/>${Array.from({ length: 12 }, (_, i) => `<path transform="rotate(${i * 30})" d="M0-15V-${i % 3 ? 17.5 : 21}" stroke-width="${i % 3 ? 0.8 : 1.2}"/>`).join('')}<path d="M0-7 6 4H-6Z" stroke-width=".9"/><circle r="1.6" fill="#000" stroke="none"/></g>`;
const SIGIL_DISC = `<circle cx="26" cy="26" r="15.5" fill="#000" stroke="none"/>`;
/** Zirkel hero crest: seal with an eye (80 x 80) */
const SIGIL_TOP = `<g transform="translate(40 40)"><circle r="26" stroke-width="1.4"/><circle r="20" stroke-width=".7" stroke="rgba(0,0,0,.6)"/>${Array.from({ length: 24 }, (_, i) => `<path transform="rotate(${i * 15})" d="M0-26V-${i % 2 ? 29 : 33}" stroke-width="${i % 2 ? 0.7 : 1.1}"/>`).join('')}<path d="M-12 0C-6-8 6-8 12 0-6 8 6 8-12 0Z" stroke-width="1"/><circle r="3.2" fill="#000" stroke="none"/><path d="M0-14V-18M0 14V18M-14 0H-18M14 0H18" stroke-width=".8" stroke="rgba(0,0,0,.7)"/></g>`;
const SIGIL_TOP_DISC = `<circle cx="40" cy="40" r="26.5" fill="#000" stroke="none"/>`;

/**
 * The same drawing in several corners.
 * @param {string} body @param {number} size @param {Array<'tl'|'tr'|'bl'|'br'>} corners
 * @param {number} [inset] Distance of the drawing from the layer's edges (px)
 */
const corners = (body, size, corners, inset = 0) =>
  corners.map((c) => layer(url(doc(size, size, mirror(c, size, size, body))), inset ? POSITION[c].replace(/(left|right)/, `$1 ${inset}px`).replace(/(top|bottom)/, `$1 ${inset}px`) : POSITION[c], `${size}px ${size}px`));

// -----------------------------------------------------------------------------
// Frame sets of large areas: the ornament layers and the shape of the surface,
// on phones a smaller one
// -----------------------------------------------------------------------------

const SURFACE = 'var(--color-surface)';
const GOLD = 'var(--color-gold)';

/**
 * @typedef {object} Level
 * @property {number} out How far the ornaments reach past the surface (px)
 * @property {string[]} gold Mask layers of the gold layer
 * @property {string[]} second Mask layers of the second layer
 * @property {string} secondColor Color of the second layer
 * @property {string} border Border of the surface
 * @property {string} radius Corner radius of the surface
 * @property {string} background Background of the surface
 * @property {string} [shadow] Box shadow of the surface
 * @property {string} [foot] Extra room below the content, clear of ornaments that grow inwards
 * @property {number} [media] Inset of a picture at the top of the surface (`realm-frame__media`), clear of shaped corners
 */

/* Large surfaces stay plain (F2 feedback): the theme texture sits only on small elements, see global.css */
const TEXTURED = SURFACE;
const VIGNETTE = 'inset 0 0 40px var(--realm-surface-vignette)';

/** Concave corners of radius r, drawn as the surface background @param {number} r */
const concave = (r) =>
  ['0 0', '100% 0', '0 100%', '100% 100%']
    .map((at, i) => `radial-gradient(circle ${r}px at ${at}, transparent ${r - 0.5}px, ${SURFACE} ${r}px) ${['left top', 'right top', 'left bottom', 'right bottom'][i]} / 51% 51% no-repeat`)
    .join(', ');

/** Concave frame lines: outer line, and an inner one for the hero @param {number} r @param {boolean} inner */
function concaveLines(r, inner) {
  const o = f(r * 0.8);
  const layers = [
    line(`left ${f(o + r)}px top ${o}px`, `calc(100% - ${f(2 * (o + r))}px) 1.4px`),
    line(`left ${f(o + r)}px bottom ${o}px`, `calc(100% - ${f(2 * (o + r))}px) 1.4px`),
    line(`left ${o}px top ${f(o + r)}px`, `1.4px calc(100% - ${f(2 * (o + r))}px)`),
    line(`right ${o}px top ${f(o + r)}px`, `1.4px calc(100% - ${f(2 * (o + r))}px)`),
  ];
  if (inner) {
    const i = f(o + r * 0.3), along = f(o + r * 1.32);
    layers.push(
      line(`left ${along}px top ${i}px`, `calc(100% - ${f(2 * along)}px) .7px`, 0.45),
      line(`left ${along}px bottom ${i}px`, `calc(100% - ${f(2 * along)}px) .7px`, 0.45),
      line(`left ${i}px top ${along}px`, `.7px calc(100% - ${f(2 * along)}px)`, 0.45),
      line(`right ${i}px top ${along}px`, `.7px calc(100% - ${f(2 * along)}px)`, 0.45),
    );
  }
  return layers;
}

/**
 * Chamfered top-left and bottom-right corners: the gold outline, then the
 * surface 1.5px inside it (in the padding box of a 1.5px transparent border).
 * @param {number} cut
 */
function chamfer(cut) {
  const outline = 'color-mix(in srgb, var(--color-gold) 60%, transparent)';
  // One layer per fill: on a 135deg line the stops cut both corners at 45deg
  // whatever the box's aspect, and nothing overlaps, so translucent surfaces
  // show no seams (overlapping quadrants doubled the alpha in bands)
  const cut2 = (/** @type {string} */ fill, /** @type {string | number} */ d) =>
    `linear-gradient(135deg, transparent ${d}px, ${fill} ${d}px calc(100% - ${d}px), transparent calc(100% - ${d}px)) no-repeat`;
  const surface = [cut2(SURFACE, f(cut / Math.SQRT2 - 0.62)) + ' padding-box'];
  const gold = [cut2(outline, f(cut / Math.SQRT2)) + ' border-box'];
  return [...surface, ...gold].join(', ');
}

const ranken = (() => {
  const hero = vines({
    tl: { a: 320, b: 170, seed: 7, leaves: 14, curls: 4, out: 12 },
    tr: { a: 70, b: 110, seed: 21, leaves: 5, curls: 1 },
    br: { a: 220, b: 200, seed: 42, leaves: 12, curls: 3, out: 12 },
    bl: { a: 110, b: 50, seed: 3, leaves: 4, curls: 1 },
  });
  const phone = vines({
    tl: { a: 150, b: 70, seed: 11, leaves: 7, curls: 2, out: 6, scale: 0.8 },
    br: { a: 90, b: 100, seed: 5, leaves: 6, curls: 1, out: 6, scale: 0.8 },
    tr: { a: 40, b: 36, seed: 8, leaves: 2, curls: 1, scale: 0.7 },
  });
  /** @type {(v: { gold: string[]; accent: string[] }, border: string) => Level} */
  const level = (v, border) => ({ out: VINE_PAD, gold: v.gold, second: v.accent, secondColor: 'var(--color-accent)', border, radius: '0.9rem', background: TEXTURED, shadow: VIGNETTE });
  return {
    hero: level(hero, '1px solid color-mix(in srgb, var(--color-gold) 30%, transparent)'),
    phone: level(phone, '1px solid var(--color-line)'),
  };
})();

const gold = {
  hero: { out: 25, gold: corners(OUTWARD, 96, ['tl', 'tr', 'bl', 'br']), second: [], secondColor: SURFACE, border: '1px solid color-mix(in srgb, var(--color-gold) 35%, transparent)', radius: '0.5rem', background: TEXTURED, shadow: VIGNETTE },
  // Filigree inside the corners: the layer starts 4px inside the surface
  phone: { out: -4, gold: corners(FILIGREE, 30, ['tl', 'tr', 'bl', 'br']), second: [], secondColor: SURFACE, border: '1px solid var(--realm-border-gold)', radius: '0.75rem', background: TEXTURED, shadow: VIGNETTE },
};

const spiegel = (() => {
  /** @param {number} r @param {boolean} hero */
  const level = (r, hero) => {
    const size = r * 3, o = f(r * 0.8);
    return {
      out: o,
      gold: [...corners(MIRROR, size, ['tl', 'tr', 'bl', 'br']), ...concaveLines(r, hero), ...(hero ? [layer(url(doc(140, 30, MOON)), `50% ${f(o - 15)}px`, '140px 30px')] : [])],
      second: [],
      secondColor: SURFACE,
      border: '0 solid transparent',
      radius: '0',
      media: r >= 20 ? 13 : 9,
      background: concave(r),
    };
  };
  return {
    hero: level(22, true),
    phone: level(12, false),
  };
})();

const kristall = (() => {
  const crystalColor = 'color-mix(in srgb, var(--color-accent) 85%, white)';
  /** @param {number} cut @param {number} size @param {boolean} hero */
  const level = (cut, size, hero) => {
    const out = f((size * 24) / 70);
    return {
      out,
      gold: [],
      second: [...corners(CRYSTAL, size, ['tl', 'br']), ...(hero ? [layer(url(doc(80, 34, CRYSTAL_TOP)), `50% ${f(out - 22)}px`, '80px 34px')] : [])],
      secondColor: crystalColor,
      border: '1.5px solid transparent',
      radius: '0',
      background: chamfer(cut),
    };
  };
  return {
    hero: level(16, 90, true),
    phone: level(10, 44, false),
  };
})();

const zirkel = (() => {
  const border = '1px solid color-mix(in srgb, var(--color-gold) 50%, transparent)';
  /** @param {number} size @param {Array<'tl'|'tr'|'bl'|'br'>} at @param {boolean} hero */
  const level = (size, at, hero) => {
    // The crest of the hero reaches further out than the corners: the layer grows to hold it
    const top = hero ? Math.round(size * 1.3) : 0;
    const out = Math.max(size / 2, top / 2);
    const inset = out - size / 2;
    return {
      out,
      gold: [...corners(SIGIL, size, at, inset), ...(hero ? [layer(url(doc(80, 80, SIGIL_TOP)), '50% 0', `${top}px ${top}px`)] : [])],
      second: [...corners(SIGIL_DISC, size, at, inset), ...(hero ? [layer(url(doc(80, 80, SIGIL_TOP_DISC)), '50% 0', `${top}px ${top}px`)] : [])],
      secondColor: SURFACE,
      border,
      radius: '0.3rem',
      background: TEXTURED,
      shadow: VIGNETTE,
    };
  };
  return {
    hero: level(52, ['tl', 'tr', 'bl', 'br'], true),
    phone: level(32, ['tl', 'br'], false),
  };
})();

/** @type {Record<string, Record<'hero'|'phone', Level>>} */
const SETS = { ranken, gold, spiegel, kristall, zirkel };

// -----------------------------------------------------------------------------
// Initial: a frame corner around the letter, lines fading into the text
// -----------------------------------------------------------------------------

const IW = 560, IH = 190;
/** @param {number} len @param {number} amp @param {number} step @param {boolean} horiz */
const wave = (len, amp, step, horiz) => {
  let d = horiz ? 'M14 8' : 'M8 14';
  for (let t = 14; t < len; t += step) {
    const m = t + step / 2, e = t + step, s = ((t / step) % 2 ? 1 : -1) * amp;
    d += horiz ? ` Q${m} ${8 + s} ${e} 8` : ` Q${8 + s} ${m} 8 ${e}`;
  }
  return d;
};
/** @param {number} x @param {number} y @param {number} r @param {number} [s] */
const smallLeaf = (x, y, r, s = 1) => `<path d="M0 0c3-5 9-6 12-3-3 4-8 6-12 3Z" transform="translate(${x} ${y}) rotate(${r}) scale(${s})" fill="rgba(0,0,0,.8)" stroke-width=".5"/>`;
/** @param {number} x @param {number} y @param {number} [r] */
const smallStar = (x, y, r = 4) => `<path d="M${x} ${y - r}L${x + r * 0.3} ${y - r * 0.3}L${x + r} ${y}L${x + r * 0.3} ${y + r * 0.3}L${x} ${y + r}L${x - r * 0.3} ${y + r * 0.3}L${x - r} ${y}L${x - r * 0.3} ${y - r * 0.3}Z" fill="#000" stroke="none"/>`;

/** Fades the arms towards the text @param {string} arms @param {string} armsV */
const fade = (arms, armsV) => `<defs><linearGradient id="h" x1="0" x2="1"><stop offset="0" stop-color="#fff"/><stop offset=".25" stop-color="#fff" stop-opacity=".8"/><stop offset=".75" stop-color="#fff" stop-opacity="0"/></linearGradient><linearGradient id="v" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".3" stop-color="#fff" stop-opacity=".7"/><stop offset=".85" stop-color="#fff" stop-opacity="0"/></linearGradient><mask id="mh"><rect x="0" y="-20" width="${IW}" height="40" fill="url(#h)"/></mask><mask id="mv"><rect x="-20" y="0" width="40" height="${IH}" fill="url(#v)"/></mask></defs><g mask="url(#mh)">${arms}</g><g mask="url(#mv)">${armsV}</g>`;

/** @type {Record<string, { gold: string; accent: string }>} */
const INITIALS = {
  ranken: {
    gold: fade(`<path d="${wave(IW, 3, 46, true)}" stroke-width="1.3"/>`, `<path d="${wave(IH, 3, 40, false)}" stroke-width="1.3"/>`) + `<path d="M8 30C4 18 8 6 22 6" stroke-width="1.5"/><path d="M22 6c6 0 8 6 4 8s-6-2-3-4" stroke-width="1.2"/><circle cx="8" cy="8" r="2.2" fill="#000" stroke="none"/>`,
    accent: fade([40, 96, 150, 215, 290, 370].map((x, i) => smallLeaf(x, 8 + (i % 2 ? 2 : -2), i % 2 ? 25 : -35, 1 - i * 0.06)).join(''), [44, 92, 140].map((y, i) => smallLeaf(8 + (i % 2 ? -2 : 2), y, i % 2 ? 200 : 60, 0.9 - i * 0.08)).join('')) + smallLeaf(4, 16, -80, 1.2) + smallLeaf(12, 4, -20, 1.2) + smallLeaf(16, 14, 30, 0.9),
  },
  gold: {
    gold: fade(`<path d="M16 6H${IW}" stroke-width="1.4"/><path d="M20 11H${IW}" stroke="rgba(0,0,0,.5)" stroke-width=".8"/><path d="M120 3 123 6 120 9 117 6Z" fill="#000" stroke="none"/>`, `<path d="M6 16V${IH}" stroke-width="1.4"/><path d="M11 20V${IH}" stroke="rgba(0,0,0,.5)" stroke-width=".8"/><path d="M3 100 6 103 9 100 6 97Z" fill="#000" stroke="none"/>`) + `<path d="M6 16C1 11 2 3 8 2s8 5 4 8-7 1-5-3" stroke-width="1.3"/><path d="M16 6C11 1 3 2 2 8" stroke-width="1.3"/><path d="M16 6C22 6 24 12 20 14s-6-3-2-5" stroke-width="1.1"/><path d="M6 16C6 22 12 24 14 20s-3-6-5-2" stroke-width="1.1"/>`,
    accent: '',
  },
  spiegel: {
    gold: fade(`<path d="M22 6H${IW}" stroke-width="1.2"/><path d="M26 11H${IW}" stroke="rgba(0,0,0,.45)" stroke-width=".8" stroke-dasharray="1 5"/><circle cx="90" cy="6" r="1.4" fill="#000" stroke="none"/><circle cx="160" cy="6" r="1" fill="#000" stroke="none"/>`, `<path d="M6 22V${IH}" stroke-width="1.2"/><path d="M11 26V${IH}" stroke="rgba(0,0,0,.45)" stroke-width=".8" stroke-dasharray="1 5"/><circle cx="6" cy="80" r="1.4" fill="#000" stroke="none"/>`) + `<path d="M6 22A16 16 0 0 0 22 6" stroke-width="1.2"/><path d="M11 26A15 15 0 0 0 26 11" stroke="rgba(0,0,0,.45)" stroke-width=".8"/>${smallStar(6, 6, 6)}<circle cx="16" cy="16" r="1.2" fill="#000" stroke="none"/>`,
    accent: '',
  },
  kristall: {
    gold: fade(`<path d="M20 6H${IW}" stroke-width="1.3"/><path d="M24 11H${IW}" stroke="rgba(0,0,0,.45)" stroke-width=".8"/>`, `<path d="M6 20V${IH}" stroke-width="1.3"/><path d="M11 24V${IH}" stroke="rgba(0,0,0,.45)" stroke-width=".8"/>`) + `<path d="M6 20 20 6M11 24 24 11" stroke-width="1"/>`,
    accent: fade('<path d="M110 2 113 6 110 10 107 6Z" fill="rgba(0,0,0,.7)" stroke="none"/>', '') + `<g fill="rgba(0,0,0,.45)" stroke-width=".9"><path d="M10 -6 15 1 12 15 7 15 5 1Z" transform="rotate(-45 10 6)"/><path d="M3 0 8 3 8 11 4 11 1 4Z" transform="rotate(-80 5 6)"/><path d="M14 -2 19 -5 21 1 16 6Z"/></g>`,
  },
  zirkel: {
    gold: fade(`<path d="M24 6H${IW}" stroke-width="1.2"/><path d="M24 11H${IW}" stroke="rgba(0,0,0,.45)" stroke-width=".7"/><path d="M130 6m-2.5 0a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0" stroke-width=".9"/>`, `<path d="M6 24V${IH}" stroke-width="1.2"/><path d="M11 24V${IH}" stroke="rgba(0,0,0,.45)" stroke-width=".7"/>`) + `<g transform="translate(8 8)"><circle r="9" stroke-width="1.2"/><circle r="6" stroke-width=".6" stroke="rgba(0,0,0,.6)"/>${Array.from({ length: 8 }, (_, i) => `<path transform="rotate(${i * 45})" d="M0-9V-${i % 2 ? 11 : 13}" stroke-width=".9"/>`).join('')}<path d="M-4.5 0C-2.5-3 2.5-3 4.5 0 2.5 3-2.5 3-4.5 0Z" stroke-width=".8"/><circle r="1.2" fill="#000" stroke="none"/></g>`,
    accent: '',
  },
};

// -----------------------------------------------------------------------------
// CSS
// -----------------------------------------------------------------------------

/** @param {string[]} layers */
const mask = (layers) => (layers.length ? layers.join(',\n    ') : NONE);

/** @param {string[]} selectors @param {Level} l */
function levelCss(selectors, l) {
  const selector = selectors.join(',\n');
  const pseudo = (/** @type {string} */ name) => selectors.map((s) => `${s}${name}`).join(',\n');
  return `${selector} {
  --realm-frame-inset: ${l.media ?? 8}px;
  --realm-frame-foot: ${l.foot ?? '0px'};
  border: ${l.border};
  border-radius: ${l.radius};
  background: ${l.background};
  box-shadow: ${l.shadow ?? 'none'};
}
${pseudo('::before')},
${pseudo('::after')} {
  inset: ${-l.out}px;
}
${pseudo('::before')} {
  mask: ${mask(l.gold)};
}
${pseudo('::after')} {
  background-color: ${l.secondColor};
  mask: ${mask(l.second)};
}
`;
}

/**
 * Large areas with the frame of the active set, and with a drawing or none.
 * Previews inside the page (`data-large-preview`, appearance settings) show
 * the smaller ornaments and are stronger than the page's own choice.
 */
const HERO = '.realm-frame--hero';
/** @param {string} set */
const CLASSIC = (set) => `:root[data-large-frame="classic"][data-frame="${set}"] ${HERO}`;
/** @param {string} set */
const CLASSIC_PREVIEW = (set) => `:root:root:root[data-frame="${set}"] [data-large-preview="classic"] ${HERO}`;
/** @param {string} id */
const LARGE = (id) => `:root[data-large-frame="${id}"] ${HERO}`;
/** @param {string} id */
const LARGE_PREVIEW = (id) => `:root:root:root [data-large-preview="${id}"] ${HERO}`;
const PLAIN = [LARGE('plain'), LARGE_PREVIEW('plain'), CLASSIC('schlicht'), CLASSIC_PREVIEW('schlicht')];

const LIST_RULES = {
  ranken: 'linear-gradient(90deg, transparent, color-mix(in srgb, var(--color-gold) 35%, transparent), transparent) top / 100% 1px no-repeat',
  gold: 'linear-gradient(90deg, color-mix(in srgb, var(--color-gold) 45%, transparent), transparent 85%) top / 100% 1px no-repeat',
  spiegel: 'radial-gradient(circle, color-mix(in srgb, var(--color-gold) 55%, transparent) 0.8px, transparent 1.2px) top left / 6px 2px repeat-x',
  kristall: 'linear-gradient(color-mix(in srgb, var(--color-gold) 18%, transparent) 0 0) top / 100% 1px no-repeat',
  zirkel: 'linear-gradient(90deg, transparent, color-mix(in srgb, var(--color-gold) 35%, transparent), transparent) top / 100% 1px no-repeat',
};

// -----------------------------------------------------------------------------
// Small frames: one picture per ornament and layer, loaded only when it shows
// -----------------------------------------------------------------------------

const PICTURES = resolve(root, 'src/styles/frames');
/** Writes one drawing's own stylesheet @param {string} name @param {string} content */
const writeDrawing = (name, content) => writeFileSync(resolve(PICTURES, `${name}.css`), `/* AUTO-GENERATED by scripts/generate-frames.mjs. Do not edit by hand; run "pnpm frames". */\n${content}`);
/** Cards and lists (`:root` outweighs the scoped styles of Card.astro) */
const SMALL = ':root .realm-frame:is(.realm-frame--standard, .realm-frame--list)';

/**
 * The drawings as custom properties, so a preview inside the page
 * (`data-small-preview`, appearance settings) sets them for itself.
 */
function writeSmall() {
  for (const { id, versions } of smallFrames()) {
    let out = `:root[data-small-frame="${id}"],\n[data-small-preview="${id}"] {\n`;
    versions.forEach((layers, index) => {
      for (const name of /** @type {const} */ (['gold', 'accent'])) {
        const parts = layers[name].map(({ corner, w, h, svg }) => {
          const file = `${id}-${index + 1}-${name}-${corner}.svg`;
          writeFileSync(resolve(PICTURES, file), svg);
          return layer(`url("./${file}")`, POSITION[/** @type {keyof typeof POSITION} */ (corner)], `${w}px ${h}px`);
        });
        out += `  --realm-small-${name}-${index + 1}: ${parts.length ? parts.join(', ') : 'var(--realm-small-none)'};\n`;
      }
    });
    writeDrawing(`small-${id}`, `${out}}\n`);
  }
}

/** The large drawings: smaller ones on phones and in previews */
function writeLarge() {
  for (const { id, wide, phone } of largeFrames()) {
    const level = (/** @type {typeof wide} */ layers, /** @type {string} */ size) => {
      const masks = (/** @type {'gold' | 'accent'} */ name) =>
        layers[name].map(({ corner, w, h, offset, svg }) => {
          const file = `large-${id}-${size}-${name}-${corner}.svg`;
          writeFileSync(resolve(PICTURES, file), svg);
          const position = POSITION[/** @type {keyof typeof POSITION} */ (corner)].replace(/(\w+) (\w+)/, `$1 ${offset}px $2 ${offset}px`);
          return layer(`url("./${file}")`, position, `${w}px ${h}px`);
        });
      return {
        out: LARGE_PAD,
        gold: masks('gold'),
        second: masks('accent'),
        secondColor: 'var(--color-accent)',
        border: '1px solid color-mix(in srgb, var(--color-gold) 34%, var(--color-line))',
        radius: '0.75rem',
        background: SURFACE,
        shadow: VIGNETTE,
        foot: '0.6rem',
      };
    };
    writeDrawing(`large-${id}`, `${levelCss([LARGE(id), LARGE_PREVIEW(id)], level(phone, 'phone'))}@media (min-width: 640px) {\n${levelCss([LARGE(id)], level(wide, 'wide')).replace(/^/gm, '  ').replace(/^ +$/gm, '')}}\n`);
  }
}

rmSync(PICTURES, { recursive: true, force: true });
mkdirSync(PICTURES, { recursive: true });

let css = `/* AUTO-GENERATED by scripts/generate-frames.mjs. Do not edit by hand; run "pnpm frames". */
/* The initial (realm-initial) and list rules per frame set (data-frame on
   <html>). Large areas (realm-frame--hero) carry a drawing (data-large-frame),
   "classic" the frame of the set, "plain" none; small screens use smaller
   ornaments. Cards and lists (realm-frame--standard/list) carry a drawing of
   their own (data-small-frame), "plain" none. */

.realm-frame {
  position: relative;
  isolation: isolate;
}

${HERO}::before,
${HERO}::after,
${SMALL}::before,
${SMALL}::after {
  content: "";
  position: absolute;
  pointer-events: none;
}

.realm-frame::before {
  z-index: 2;
  background-color: ${GOLD};
}

.realm-frame::after {
  z-index: 1;
}

/* A picture at the top of a framed surface (banner): inset like a painting,
   clear of shaped corners; flush in the plain set */
.realm-frame__media {
  margin: var(--realm-frame-inset, 0) var(--realm-frame-inset, 0) 0;
  border-radius: 0.6rem;
  overflow: hidden;
}

/* Plain: an opaque island with a quiet border */
${PLAIN.join(',\n')} {
  --realm-frame-inset: 0px;
  --realm-frame-foot: 0px;
  border: 1px solid var(--color-line);
  border-radius: 0.75rem;
  background: ${SURFACE};
  box-shadow: none;
}

${PLAIN.map((selector) => `${selector} .realm-frame__media`).join(',\n')} {
  border-radius: 0.75rem 0.75rem 0 0;
}

${PLAIN.flatMap((selector) => [`${selector}::before`, `${selector}::after`]).join(',\n')} {
  content: none;
}

`;

for (const [set, levels] of Object.entries(SETS)) {
  writeDrawing(`large-classic-${set}`, `${levelCss([CLASSIC(set), CLASSIC_PREVIEW(set)], levels.phone)}@media (min-width: 640px) {\n${levelCss([CLASSIC(set)], levels.hero).replace(/^/gm, '  ').replace(/^ +$/gm, '')}}\n`);
  css += `:root[data-frame="${set}"] .realm-list-rule > * + * {\n  background: ${LIST_RULES[/** @type {keyof typeof LIST_RULES} */ (set)]};\n}\n\n`;
}

writeLarge();
writeSmall();

css += `/* ---- Small frames: a quiet line, the drawing on one large and one small corner ---- */
:root,
[data-small-preview] {
  --realm-small-none: ${NONE};
  --realm-small-line: color-mix(in srgb, var(--color-gold) 30%, var(--color-line));
  --realm-small-shadow: ${VIGNETTE};
  --realm-small-inset: 8px;
}

:root[data-small-frame="plain"],
[data-small-preview="plain"] {
  --realm-small-line: var(--color-line);
  --realm-small-shadow: none;
  --realm-small-inset: 0px;
${[1, 2, 3].map((version) => `  --realm-small-gold-${version}: var(--realm-small-none);\n  --realm-small-accent-${version}: var(--realm-small-none);`).join('\n')}
}

${SMALL} {
  --realm-frame-inset: var(--realm-small-inset);
  border: 1px solid var(--realm-small-line);
  border-radius: 0.75rem;
  background: ${SURFACE};
  box-shadow: var(--realm-small-shadow);
}

${SMALL}::before,
${SMALL}::after {
  inset: ${-PAD - 1}px;
}

${SMALL}::after {
  background-color: var(--color-accent);
}

${[1, 2, 3].map((version) => `${SMALL}${version > 1 ? `[data-drawing="${version}"]` : ''}::before {\n  mask: var(--realm-small-gold-${version}, var(--realm-small-none));\n}\n${SMALL}${version > 1 ? `[data-drawing="${version}"]` : ''}::after {\n  mask: var(--realm-small-accent-${version}, var(--realm-small-none));\n}`).join('\n')}

`;

css += `/* ---- Initial: first letter in the title face, in a frame corner ---- */
.realm-initial {
  position: relative;
}

.realm-initial::first-letter {
  float: left;
  margin: 0.12em 0.22em 0 0;
  font-family: var(--realm-font-family-alegreya);
  font-weight: 700;
  font-size: 4.3em;
  line-height: 0.8;
  color: var(--color-gold);
}

:root:not([data-frame="schlicht"]) .realm-initial {
  padding: 1.05rem 0 0 1.1rem;
}

:root:not([data-frame="schlicht"]) .realm-initial::before,
:root:not([data-frame="schlicht"]) .realm-initial::after {
  content: "";
  position: absolute;
  left: -0.25rem;
  top: -0.25rem;
  width: calc(100% + 0.25rem);
  height: min(${IH}px, calc(100% + 0.25rem));
  pointer-events: none;
}

/* Until the set's own file (set-<set>) brings the corner, nothing shows */
.realm-initial::before,
.realm-initial::after {
  mask: ${NONE};
}

:root:not([data-frame="schlicht"]) .realm-initial::before {
  background-color: ${GOLD};
}

:root:not([data-frame="schlicht"]) .realm-initial::after {
  background-color: var(--color-accent);
}

`;
/** Story text (wiki pages) gets the initial on its first paragraph without a class of its own @param {string} text */
const withStory = (text) =>
  text.replace(/^([^{}@/*\s][^{}]*)\{/gm, (block, selectors) =>
    selectors.includes('.realm-initial') && !selectors.includes('*/')
      ? `${selectors
          .split(',')
          .map((/** @type {string} */ s) => s.trim())
          .flatMap((/** @type {string} */ s) => (s.includes('.realm-initial') ? [s, s.replace('.realm-initial', '.realm-wiki-text--story > p:first-child')] : [s]))
          .join(',\n')} {`
      : block,
  );

for (const [set, art] of Object.entries(INITIALS)) {
  let out = `:root[data-frame="${set}"] .realm-initial::before {\n  mask: ${layer(url(doc(IW, IH, art.gold)), 'left top', `${IW}px ${IH}px`)};\n}\n`;
  out += `:root[data-frame="${set}"] .realm-initial::after {\n  mask: ${art.accent ? layer(url(doc(IW, IH, art.accent)), 'left top', `${IW}px ${IH}px`) : NONE};\n}\n`;
  writeDrawing(`set-${set}`, withStory(out));
}

css = withStory(css);

writeFileSync(resolve(root, 'src/styles/frames.generated.css'), css);
console.log(`Generated src/styles/frames.generated.css (${Math.round(css.length / 1024)} KiB)`);
