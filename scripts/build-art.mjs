/**
 * Builds the default artwork (phase 6, painted pictures only since plan
 * 20261220 phase 8; sizes for every screen since plan
 * 20261230_plan_redesign_foundation.md) into public/art/ and writes
 * src/lib/art/manifest.generated.ts. Run with "pnpm art".
 *
 * The slots come from src/lib/art/catalog.mjs. Painted originals lie in
 * art-source/<id>.(png|jpg|jpeg|webp), or in the folder ART_SOURCE names; a slot
 * that never had one has no picture and the views show none. Output per id:
 * - <id>-<width>.avif for each width up to the original's (never enlarged), and
 *   .webp up to WEBP_MAX, for the few browsers without AVIF,
 * - <id>-phone-<width>.avif, a square around the main motif, where ART_FRAMING
 *   names it: a phone shows a header picture high and narrow, and would
 *   otherwise load the whole width for the third it shows,
 * - <id>.webp at the default width as the stable URL that is stored (campaign banners).
 * What is already built from the same original stays as it is, and a picture
 * whose original is missing on this device is kept, never deleted.
 * Originals stay out of git (art-source/ is ignored).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { ART_CATALOG, ART_FRAMING } from '../src/lib/art/catalog.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = process.env.ART_SOURCE ? resolve(process.env.ART_SOURCE) : join(root, 'art-source');
const OUT = join(root, 'public/art');
const MANIFEST = join(root, 'src/lib/art/manifest.generated.ts');

/** Aspect, widths and default width per kind (the brief in documentation/20261220_bildbriefing_phase6.md) */
const KINDS = {
  scene: { w: 3, h: 2, widths: [800, 1400, 2000, 2800, 3840], main: 1400 },
  banner: { w: 12, h: 5, widths: [640, 1200, 2000, 3840], main: 1200 },
  place: { w: 21, h: 9, widths: [640, 1200, 2000, 2880, 3840], main: 1200 },
  stage: { w: 16, h: 9, widths: [640, 1200, 2000, 2880, 3840], main: 1200 },
  empty: { w: 4, h: 3, widths: [320, 640, 1280], main: 640 },
  square: { w: 1, h: 1, widths: [256, 512], main: 512 },
  event: { w: 16, h: 9, widths: [960, 1600, 2720], main: 1600 },
};
const PHONE_WIDTHS = [640, 880, 1280];
const WEBP_MAX = 2000;

const CATALOG = new Map(ART_CATALOG);

const originals = new Map();
if (existsSync(SOURCE)) {
  for (const file of readdirSync(SOURCE)) {
    const m = file.match(/^(.+)\.(png|jpe?g|webp)$/i);
    if (!m) continue;
    if (!CATALOG.has(m[1])) console.warn(`art-source/${file}: unknown id, skipped`);
    else originals.set(m[1], join(SOURCE, file));
  }
}

/** The pictures built before, one line each in the manifest */
const built = {};
if (existsSync(MANIFEST)) {
  for (const [, id, json] of readFileSync(MANIFEST, 'utf8').matchAll(/^ {2}"([a-z0-9-]+)": (\{.*\}),$/gm)) built[id] = JSON.parse(json);
}

mkdirSync(OUT, { recursive: true });
const keep = new Set();
const manifest = {};

const filesOf = (id, { widths, phone }) => [
  `${id}.webp`,
  ...widths.map((width) => `${id}-${width}.avif`),
  ...widths.filter((width, at) => width <= WEBP_MAX || at === 0).map((width) => `${id}-${width}.webp`),
  ...(phone?.widths ?? []).map((width) => `${id}-phone-${width}.avif`),
];

for (const [id, kindName] of CATALOG) {
  if (!originals.has(id)) {
    if (!built[id]) continue;
    manifest[id] = built[id];
    for (const file of filesOf(id, built[id])) keep.add(file);
    console.warn(`kept ${id}: its original is not in ${SOURCE}`);
    continue;
  }
  const kind = KINDS[kindName];
  const framing = ART_FRAMING[id];
  const original = readFileSync(originals.get(id));
  const size = await sharp(original).metadata();
  // A painted paper edge is cut off: the picture then fills its whole area
  const cut = framing?.trim ?? 0;
  const area = { left: Math.round(size.width * cut), top: Math.round(size.height * cut), width: Math.round(size.width * (1 - 2 * cut)), height: Math.round(size.height * (1 - 2 * cut)) };
  const input = cut > 0 ? await sharp(original).extract(area).png().toBuffer() : original;
  // The widest crop of the kind's aspect the original holds; never enlarged
  const fit = Math.min(area.width, Math.floor((area.height * kind.w) / kind.h));
  const largest = Math.min(fit, kind.widths[kind.widths.length - 1]);
  const widths = [...kind.widths.filter((width) => width < largest), largest];
  const main = widths.filter((width) => width <= kind.main).pop() ?? widths[0];
  const v = createHash('sha256').update(original).update(cut > 0 ? String(cut) : '').digest('hex').slice(0, 8);
  const entry = { kind: kindName, widths, ratio: `${kind.w} / ${kind.h}`, v };
  const same = built[id]?.v === v && built[id].kind === kindName;
  let written = 0;
  /** Writes one file unless it stands there from the same original already */
  const put = async (file, picture, unchanged = same) => {
    keep.add(file);
    if (unchanged && existsSync(join(OUT, file))) return;
    writeFileSync(join(OUT, file), await picture().toBuffer());
    written += 1;
  };
  const at = (width) => sharp(input).resize(width, Math.round((width * kind.h) / kind.w), { fit: 'cover', position: 'attention' });
  for (const width of widths) {
    await put(`${id}-${width}.avif`, () => at(width).avif({ quality: width > WEBP_MAX ? 50 : 55, effort: 4 }));
    if (width <= WEBP_MAX || width === widths[0]) await put(`${id}-${width}.webp`, () => at(width).webp({ quality: 80 }));
    if (width === main) await put(`${id}.webp`, () => at(width).webp({ quality: 80 }));
  }
  if (framing?.phone) {
    const { x, top = 0 } = framing.phone;
    const side = Math.round(area.height * (1 - top));
    const square = { left: Math.round((area.width - side) * x), top: area.height - side, width: side, height: side };
    entry.phone = { widths: PHONE_WIDTHS.map((width) => Math.min(width, side)), cut: `${x}-${top}` };
    const unchanged = same && built[id].phone?.cut === entry.phone.cut;
    for (const width of entry.phone.widths) await put(`${id}-phone-${width}.avif`, () => sharp(input).extract(square).resize(width, width).avif({ quality: 52, effort: 4 }), unchanged);
  }
  manifest[id] = entry;
  if (written > 0) console.log(`painted ${id}: ${written} files (${widths.join(', ')})`);
}

// Only what no picture needs any more goes; the folder stays, so a running dev server keeps serving it
for (const file of readdirSync(OUT)) if (!keep.has(file)) rmSync(join(OUT, file), { recursive: true, force: true });

const body = `/* AUTO-GENERATED by scripts/build-art.mjs. Do not edit by hand; run "pnpm art". */
/** Every artwork slot of the catalog (src/lib/art/catalog.mjs) and its kind */
export const ART_CATALOG = {
${[...CATALOG].map(([id, kind]) => `  ${JSON.stringify(id)}: ${JSON.stringify(kind)},`).join('\n')}
} as const;

export type ArtId = keyof typeof ART_CATALOG;
export type ArtKind = (typeof ART_CATALOG)[ArtId];

export interface ArtImage {
  kind: ArtKind;
  widths: readonly number[];
  ratio: string;
  /** Version for cache busting */
  v: string;
  /** The square cut for phones, where there is one, and how it was cut */
  phone?: { widths: readonly number[]; cut: string };
}

/** The widest WebP of a picture; larger ones come as AVIF only */
export const WEBP_MAX = ${WEBP_MAX};

/** The slots with a painted picture in public/art/ */
export const ART: Partial<Record<ArtId, ArtImage>> = {
${Object.entries(manifest).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n')}
};
`;
writeFileSync(MANIFEST, body);
console.log(`${Object.keys(manifest).length} painted of ${CATALOG.size} slots`);
