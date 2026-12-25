/**
 * Pictures of the materials drawn maps are made of (plan
 * documentation/20261224_plan_map_drawing.md, section 7; rules: section 6 of
 * documentation/20261224_audit_map_material_licences.md).
 *
 *   node scripts/maps/materials.mjs <folder with the downloads>
 *
 * `materials.json` lists every material with page, author, licence and the
 * checksum of its download (`<source>.jpg`, 1k, from its page); a file with
 * another checksum is refused. Brightness, saturation and hue are part of the
 * picture, because not every browser can change them while drawing. The files
 * are kept for good by browsers and drawings: a changed picture gets a new
 * version (`meadow@2`) and the old one stays. Entries with `drawn` have no
 * download, this script draws them.
 *
 * public/maps/materials/<id>-<version>-<edge>.webp  seamless tiles
 * public/maps/materials/swatches.webp              all in one column, in the order of the list
 * public/maps/materials/clouds.webp                shade over ground and floors, drawn by this script
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { clamp, layers, step } from './noise.mjs';

const EDGES = [256, 512, 1024];
const SWATCH = 96;
/** Of the texture a swatch shows, so that stones and planks can be told apart */
const SWATCH_PART = 0.5;
/** Most a texture may weigh with an edge of 512 (plan, section 7) */
const MAX_512 = 110_000;
const OUT = fileURLToPath(new URL('../../public/maps/materials/', import.meta.url));
const list = JSON.parse(readFileSync(new URL('materials.json', import.meta.url), 'utf8'));

const folder = process.argv[2];
if (!folder) throw new Error('Usage: node scripts/maps/materials.mjs <folder with the downloads>');
mkdirSync(OUT, { recursive: true });

/** Rippled water in one color; its depth comes from the painter (paint.ts) */
function drawnWater(color) {
  const edge = 1024;
  const [wide, fine] = [layers(31, 5, 12, 5), layers(47, 20, 36, 3)];
  const pixels = Buffer.alloc(edge * edge * 3);
  for (let y = 0; y < edge; y += 1) {
    for (let x = 0; x < edge; x += 1) {
      const light = (wide(x / edge, y / edge) - 0.5) * 52 + (fine(x / edge, y / edge) - 0.5) * 22;
      pixels.set(color.map((value) => Math.round(clamp(value + light, 0, 255))), (y * edge + x) * 3);
    }
  }
  return sharp(pixels, { raw: { width: edge, height: edge, channels: 3 } }).png().toBuffer();
}

const downloaded = ({ source, sha256, brightness, saturation, hue = 0 }) => {
  const file = readFileSync(join(folder, `${source}.jpg`));
  if (createHash('sha256').update(file).digest('hex') !== sha256) throw new Error(`${source}.jpg is not the checked file`);
  return sharp(file).modulate({ brightness, saturation, hue }).png().toBuffer();
};

const swatches = [];
for (const entry of list) {
  const { id } = entry;
  const toned = await (entry.drawn ? drawnWater(entry.color) : downloaded(entry));
  for (const edge of EDGES) {
    const target = join(OUT, `${id.replace('@', '-')}-${edge}.webp`);
    await sharp(toned).resize(edge, edge, { kernel: 'lanczos3' }).webp({ quality: 80, effort: 6 }).toFile(target);
    if (edge === 512 && statSync(target).size > MAX_512) throw new Error(`${target} is too large`);
  }
  const part = Math.round(1024 * SWATCH_PART);
  swatches.push(await sharp(entry.drawn ? await drawnWater(entry.swatch) : toned).extract({ left: 0, top: 0, width: part, height: part }).resize(SWATCH, SWATCH).png().toBuffer());
}
await sharp({ create: { width: SWATCH, height: SWATCH * list.length, channels: 3, background: 'black' } })
  .composite(swatches.map((input, index) => ({ input, left: 0, top: index * SWATCH })))
  .webp({ quality: 80, effort: 6 })
  .toFile(join(OUT, 'swatches.webp'));

const size = 512;
const cloud = layers(11, 7, 7, 5);
const pixels = Buffer.alloc(size * size * 4);
for (let y = 0; y < size; y += 1) {
  for (let x = 0; x < size; x += 1) {
    const at = (y * size + x) * 4;
    pixels.set([14, 13, 9, Math.round(step(0.42, 0.75, cloud(x / size, y / size)) * 110)], at);
  }
}
await sharp(pixels, { raw: { width: size, height: size, channels: 4 } }).webp({ quality: 60, alphaQuality: 80 }).toFile(join(OUT, 'clouds.webp'));
