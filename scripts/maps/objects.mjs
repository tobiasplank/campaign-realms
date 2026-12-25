/**
 * Pictures of the objects of drawn maps, from straight above (plan
 * documentation/20261224_plan_map_drawing.md, section 7; rules: section 6 of
 * documentation/20261224_audit_map_material_licences.md).
 *
 *   node scripts/maps/objects.mjs <folder with the renderings> <folder with the downloads of materials.mjs>
 *
 * `objects.json` lists every object. Those with `picture` are our own
 * renderings (`<picture>.png`) of CC0 models from Poly Haven, named with page
 * and authors; `metres` is the longer side of the rendering, `high` the height
 * of the thing, `tint` tones it down. A rendering with another checksum is
 * refused. Those with `drawn` are made by this script. As with the materials
 * a changed picture gets a new version and the old one stays.
 *
 * public/maps/objects/<id>-<version>-<edge>.webp  cut to the thing, <edge> is its longer side
 * public/maps/objects/list.webp                   all in one column, in the order of the list
 *
 * At the end it prints the sizes in metres for src/lib/maps/drawing/objects.ts.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const EDGES = [128, 512, 1024];
const SMALL = 96;
/** Most the small pictures may weigh together (plan, section 7) */
const MAX_LIST = 130_000;
const OUT = fileURLToPath(new URL('../../public/maps/objects/', import.meta.url));
const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const [renderings, downloads] = process.argv.slice(2);
if (!renderings || !downloads) throw new Error('Usage: node scripts/maps/objects.mjs <renderings> <downloads>');
mkdirSync(OUT, { recursive: true });

function checked(path, sha256) {
  const file = readFileSync(path);
  if (createHash('sha256').update(file).digest('hex') !== sha256) throw new Error(`${path} is not the checked file`);
  return file;
}

/** A material as a data address for an SVG */
const textures = new Map();
async function texture(id) {
  const { source, sha256, brightness, saturation, hue = 0 } = read('materials.json').find((entry) => entry.id === id);
  const made = await sharp(checked(join(downloads, `${source}.jpg`), sha256)).modulate({ brightness, saturation, hue }).resize(512).jpeg({ quality: 90 }).toBuffer();
  textures.set(id, `data:image/jpeg;base64,${made.toString('base64')}`);
}
for (const id of ['planks@1', 'stone@1']) await texture(id);

const fill = (name, id, size, turn = 0) => `<pattern id="${name}" patternUnits="userSpaceOnUse" width="${size}" height="${size}" patternTransform="rotate(${turn})"><image href="${textures.get(id)}" width="${size}" height="${size}"/></pattern>`;
const repeated = (count, draw) => Array.from({ length: count }, (_, index) => draw(index)).join('');

/** SVGs in centimetres */
const DRAWN = {
  rug: (width, height, id) => {
    const [ground, line] = id.startsWith('red') ? ['#5d2320', '#b08a45'] : ['#2f4a3a', '#a98c4c'];
    const [across, down] = [Math.floor((width - 90) / 60), Math.floor((height - 90) / 55)];
    const diamonds = repeated(across * down, (index) => {
      const [x, y] = [45 + ((width - 90) * ((index % across) + 0.5)) / across, 45 + ((height - 90) * (Math.floor(index / across) + 0.5)) / down];
      return `<path d="M${x} ${y - 11}L${x + 11} ${y}L${x} ${y + 11}L${x - 11} ${y}Z" fill="none" stroke="${line}" stroke-width="2.6"/>`;
    });
    const threads = repeated(Math.floor(height / 3), (index) => `<path d="M0 ${index * 3}H${width}" stroke="#000" stroke-opacity="${index % 2 ? 0.16 : 0.07}" stroke-width="1.3"/>`);
    return `<rect width="${width}" height="${height}" fill="${ground}"/><rect x="13" y="13" width="${width - 26}" height="${height - 26}" fill="none" stroke="${line}" stroke-width="6"/><rect x="26" y="26" width="${width - 52}" height="${height - 52}" fill="none" stroke="${line}" stroke-width="2.4"/>${diamonds}${threads}`;
  },
  stairs: (width, height) => {
    const [count, step] = [10, height / 10];
    return `<defs>${fill('wood', 'planks@1', 190)}</defs><rect width="${width}" height="${height}" fill="url(#wood)"/>${repeated(count, (index) => `<rect y="${index * step}" width="${width}" height="${step}" fill="#000" fill-opacity="${(index / count) * 0.72}"/><rect y="${index * step}" width="${width}" height="2.5" fill="#fff3d8" fill-opacity="0.28"/><rect y="${(index + 1) * step - 5}" width="${width}" height="5" fill="#000" fill-opacity="0.5"/>`)}`;
  },
  hearth: (width, height) => {
    const flame = (x, y, size, color) => `<ellipse cx="${x}" cy="${y}" rx="${size * 0.55}" ry="${size}" fill="${color}" filter="url(#soft)"/>`;
    return `<defs>${fill('stone', 'stone@1', 120)}<filter id="soft" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="3.2"/></filter></defs>
      <rect width="${width}" height="${height}" rx="4" fill="url(#stone)"/><rect x="1.5" y="1.5" width="${width - 3}" height="${height - 3}" rx="4" fill="none" stroke="#000" stroke-opacity="0.45" stroke-width="3"/>
      <rect x="14" y="26" width="${width - 26}" height="${height - 52}" rx="7" fill="#17100c"/>
      ${[70, 100, 128].map((y, index) => `<rect x="24" y="${y - 6}" width="${width - 48}" height="12" rx="5" fill="#3b281b" transform="rotate(${[9, -11, 6][index]} ${width / 2} ${y})"/>`).join('')}
      ${[[44, 84, 26], [56, 108, 30], [42, 124, 20]].map(([x, y, size]) => flame(x, y, size, '#c8480f')).join('')}${[[46, 88, 17], [55, 108, 19]].map(([x, y, size]) => flame(x, y, size, '#f29a26')).join('')}${[[48, 92, 8], [54, 109, 9]].map(([x, y, size]) => flame(x, y, size, '#ffe9a3')).join('')}`;
  },
  jetty: (width, height) => {
    const board = 25;
    const posts = [40, height / 2, height - 40].flatMap((y) => [10, width - 10].map((x) => `<circle cx="${x}" cy="${y}" r="10" fill="#34261a"/><circle cx="${x}" cy="${y}" r="6.5" fill="#5a4430"/>`)).join('');
    return `<defs>${fill('wood', 'planks@1', 230)}</defs>${repeated(height / board, (index) => `<rect x="${10 + ((index * 37) % 5)}" y="${index * board + 1}" width="${width - 20 - ((index * 53) % 6)}" height="${board - 2.4}" fill="url(#wood)"/><rect x="10" y="${index * board + 1}" width="${width - 20}" height="${board - 2.4}" fill="${index % 3 ? '#000' : '#cfc3ae'}" fill-opacity="${0.06 + ((index * 29) % 11) / 90}"/>`)}${posts}`;
  },
};

const sizes = [];
const small = [];
const list = read('objects.json');
for (const entry of list) {
  const { id } = entry;
  let picture;
  let metres;
  if (entry.drawn) {
    const [width, height] = [entry.width * 100, entry.height * 100];
    const scale = 1024 / Math.max(width, height);
    picture = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${height * scale}" viewBox="0 0 ${width} ${height}">${DRAWN[entry.drawn](width, height, id)}</svg>`))
      .png()
      .toBuffer();
    metres = [entry.width, entry.height];
  } else {
    const file = checked(join(renderings, `${entry.picture}.png`), entry.sha256);
    const { width } = await sharp(file).metadata();
    const toned = await sharp(file)
      .ensureAlpha()
      .linear([...(entry.tint ?? [1, 1, 1]), 1], [0, 0, 0, 0])
      .png()
      .toBuffer();
    const cut = await sharp(toned).trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 12 }).png().toBuffer({ resolveWithObject: true });
    picture = cut.data;
    metres = [cut.info.width, cut.info.height].map((pixels) => (pixels / width) * entry.metres);
  }
  const { width, height } = await sharp(picture).metadata();
  const longest = Math.max(width, height);
  const edges = EDGES.filter((edge) => edge <= 512 || longest > 640);
  for (const edge of edges) {
    await sharp(picture)
      .resize(width >= height ? { width: Math.min(edge, longest) } : { height: Math.min(edge, longest) })
      .webp({ quality: 82, alphaQuality: 85, effort: 6 })
      .toFile(join(OUT, `${id.replace('@', '-')}-${edge}.webp`));
  }
  small.push(await sharp(picture).resize(SMALL, SMALL, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer());
  sizes.push(`  { id: '${id}', use: '', width: ${metres[0].toFixed(2)}, height: ${metres[1].toFixed(2)}, high: ${entry.high}${edges.includes(1024) ? ', fine: true' : ''} },`);
}
await sharp({ create: { width: SMALL, height: SMALL * list.length, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite(small.map((input, index) => ({ input, left: 0, top: index * SMALL })))
  .webp({ quality: 80, alphaQuality: 85, effort: 6 })
  .toFile(join(OUT, 'list.webp'));
if (statSync(join(OUT, 'list.webp')).size > MAX_LIST) throw new Error('list.webp is too large');
console.log(sizes.join('\n'));
