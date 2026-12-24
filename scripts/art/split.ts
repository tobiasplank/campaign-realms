/**
 * Cuts painted picture sheets into one picture per SRD entry (plan
 * documentation/20261221_plan_next_stage/08_pictures.md, phase 1):
 *
 *   node scripts/art/split.ts <folder> [<folder> ...] --out <dir>
 *
 * A folder holds `<sheet>.txt`, the text a sheet was painted from, and the
 * painted sheet in `original/<sheet>.jpg` (or beside the text). The names in
 * the text say which entry a tile shows. When an entry was painted again, the
 * later sheet counts. `choice.json` in the folder corrects single tiles:
 * `{ "leave": ["P1-5:1"], "avatar": { "P2-01:3": { "x": 0.4, "y": 0, "width": 0.5, "height": 0.9 } } }`.
 *
 * Writes `<out>/<kind>/<slug>.webp`, `<out>/pictures.json` (sheet, tile,
 * model and day of every picture, for the origins [ASSET-3], and the square
 * of wide pictures as a crop) and `<out>/overview-<kind>.jpg` for the eye. A
 * sheet that can't be cut cleanly is named and left out, and the run fails.
 * Nothing leaves the device.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { isObject } from '../../src/lib/validate.ts';
import { findTiles, rightSquare, SheetError, type Box } from './sheet.ts';
import { entryNamed, parseSheetText, type Entry, type PictureKind } from './sheetText.ts';

const root = join(import.meta.dirname, '../..');
const MODEL = 'google/gemini-nano-banana-3';
const QUALITY = 92;
const FILES: readonly (readonly [PictureKind, string])[] = [
  ['monster', 'monsters'],
  ['item', 'items'],
  ['spell', 'spells'],
  ['feat', 'feats'],
  ['subclass', 'subclasses'],
  ['background', 'backgrounds'],
  ['language', 'languages'],
];
const CREATURE_TYPES = ['Aberration', 'Beast', 'Celestial', 'Construct', 'Dragon', 'Elemental', 'Fey', 'Fiend', 'Giant', 'Humanoid', 'Monstrosity', 'Ooze', 'Plant', 'Undead'];

interface Crop {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Picture {
  sheet: string;
  tile: number;
  width: number;
  height: number;
  avatar?: Crop;
  model: string;
  /** Day the sheet was written */
  painted: string;
}

function readEntries(): Entry[] {
  const entries: Entry[] = FILES.flatMap(([kind, file]) => {
    const rows: unknown = JSON.parse(readFileSync(join(root, `src/data/srd/5.2.1/${file}.json`), 'utf8'));
    if (!Array.isArray(rows)) throw new Error(`${file}.json is no list`);
    return rows.flatMap((row: unknown) => (isObject(row) && typeof row.slug === 'string' && isObject(row.name) && typeof row.name.en === 'string' ? [{ kind, slug: row.slug, name: row.name.en }] : []));
  });
  const fog = CREATURE_TYPES.map((name): Entry => ({ kind: 'fog', slug: name.toLowerCase(), name }));
  // The sheets call the shape that gives nothing away by two names
  return [...entries, ...fog, { kind: 'fog', slug: 'unknown', name: 'Unknown figure' }, { kind: 'fog', slug: 'unknown', name: 'Unknown shape' }];
}

const share = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1;
function readChoice(folder: string): { leave: Set<string>; avatar: Map<string, Crop> } {
  const file = join(folder, 'choice.json');
  const choice: unknown = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  if (!isObject(choice)) throw new Error(`${file} is no object`);
  const leave = Array.isArray(choice.leave) ? choice.leave.filter((tile: unknown) => typeof tile === 'string') : [];
  const avatar = Object.entries(isObject(choice.avatar) ? choice.avatar : {}).map(([tile, crop]): [string, Crop] => {
    if (!isObject(crop) || !share(crop.x) || !share(crop.y) || !share(crop.width) || !share(crop.height) || crop.x + crop.width > 1.001 || crop.y + crop.height > 1.001) throw new Error(`${file}: the crop of ${tile} is no part of the picture`);
    return [tile, { x: crop.x, y: crop.y, width: crop.width, height: crop.height }];
  });
  return { leave: new Set(leave), avatar: new Map(avatar) };
}

const paintedFile = (folder: string, sheet: string): string | undefined =>
  ['original', '.'].flatMap((place) => ['png', 'jpg', 'jpeg', 'webp'].map((type) => join(folder, place, `${sheet}.${type}`))).find((file) => existsSync(file));

const escaped = (text: string): string => text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);

/** All pictures of a kind with their names; the square of wide ones is outlined */
async function writeOverview(out: string, kind: PictureKind, slugs: readonly string[], pictures: Record<string, Picture>): Promise<void> {
  const wide = slugs.some((slug) => pictures[`${kind}/${slug}`].avatar);
  const [width, height, columns] = wide ? [480, 270, 4] : [270, 270, 7];
  const cells = await Promise.all(
    slugs.map(async (slug, at) => {
      const { avatar } = pictures[`${kind}/${slug}`];
      const square = avatar ? `<rect x="${avatar.x * width}" y="${avatar.y * height}" width="${avatar.width * width - 1}" height="${avatar.height * height - 1}" fill="none" stroke="white" stroke-dasharray="6 5"/>` : '';
      const label = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height + 34}">${square}<text x="${width / 2}" y="${height + 23}" font-family="sans-serif" font-size="17" text-anchor="middle" fill="#dddddd">${escaped(slug)}</text></svg>`;
      const [left, top] = [12 + (at % columns) * (width + 12), 12 + Math.floor(at / columns) * (height + 46)];
      return [
        { input: await sharp(join(out, kind, `${slug}.webp`)).resize(width, height).toBuffer(), left, top },
        { input: Buffer.from(label), left, top },
      ];
    }),
  );
  await sharp({ create: { width: 12 + columns * (width + 12), height: 12 + Math.ceil(slugs.length / columns) * (height + 46), channels: 3, background: '#1f2328' } })
    .composite(cells.flat())
    .jpeg({ quality: 88 })
    .toFile(join(out, `overview-${kind}.jpg`));
}

const { values, positionals: folders } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' } } });
if (folders.length === 0 || !values.out) throw new Error('Usage: node scripts/art/split.ts <folder> [<folder> ...] --out <dir>');
const out = resolve(values.out);
const entries = readEntries();
const listFile = join(out, 'pictures.json');
/** Pictures of earlier runs stay, so one package can be added at a time */
const pictures: Record<string, Picture> = existsSync(listFile) ? (JSON.parse(readFileSync(listFile, 'utf8')) as Record<string, Picture>) : {};
const problems: string[] = [];
let cut = 0;

for (const folder of folders.map((path) => resolve(path))) {
  const choice = readChoice(folder);
  const sheets = readdirSync(folder)
    .filter((file) => file.endsWith('.txt'))
    .map((file) => basename(file, '.txt'))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  for (const sheet of sheets) {
    const file = paintedFile(folder, sheet);
    // Texts are written before their sheets are painted
    if (!file) continue;
    const text = parseSheetText(readFileSync(join(folder, `${sheet}.txt`), 'utf8'));
    if (!text) {
      problems.push(`${sheet}: the text describes no sheet of tiles`);
      continue;
    }
    const { data, info } = await sharp(file).rotate().removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
    let tiles: Box[];
    try {
      ({ tiles } = findTiles({ data, width: info.width, height: info.height }, text.layout));
    } catch (err) {
      if (!(err instanceof SheetError)) throw err;
      problems.push(`${sheet}: ${err.message}`);
      continue;
    }
    for (const [at, box] of tiles.entries()) {
      const place = `${sheet}:${at + 1}`;
      if (choice.leave.has(place)) continue;
      const entry = entryNamed(text.names[at], text.kinds, entries);
      if (!entry) {
        problems.push(`${place}: "${text.names[at]}" names no single entry (${text.kinds.join(', ')})`);
        continue;
      }
      const target = join(out, entry.kind, `${entry.slug}.webp`);
      mkdirSync(dirname(target), { recursive: true });
      await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).extract(box).webp({ quality: QUALITY }).toFile(target);
      const avatar = choice.avatar.get(place) ?? (text.layout.aspect > 1 ? rightSquare(box) : undefined);
      pictures[`${entry.kind}/${entry.slug}`] = { sheet: `${basename(folder)}/${sheet}`, tile: at + 1, width: box.width, height: box.height, ...(avatar && { avatar }), model: MODEL, painted: statSync(file).mtime.toISOString().slice(0, 10) };
      cut++;
    }
  }
}

mkdirSync(out, { recursive: true });
const names = Object.keys(pictures).sort();
writeFileSync(listFile, `${JSON.stringify(Object.fromEntries(names.map((name) => [name, pictures[name]])), null, 2)}\n`);
for (const kind of new Set(entries.map((entry) => entry.kind))) {
  const slugs = names.filter((name) => name.startsWith(`${kind}/`)).map((name) => name.slice(kind.length + 1));
  const all = new Set(entries.filter((entry) => entry.kind === kind).map((entry) => entry.slug));
  if (slugs.length > 0) await writeOverview(out, kind, slugs, pictures);
  console.log(`${kind}: ${slugs.length} of ${all.size}`);
}
console.log(`${cut} tiles cut, ${names.length} pictures in ${out}`);
for (const problem of problems) console.error(`! ${problem}`);
if (problems.length > 0) process.exitCode = 1;
