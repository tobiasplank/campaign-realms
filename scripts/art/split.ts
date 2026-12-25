/**
 * Cuts painted picture sheets into one picture per SRD entry (plan
 * documentation/20261221_plan_next_stage/08_pictures.md, phase 1):
 *
 *   node scripts/art/split.ts <folder> [<folder> ...] --out <dir>
 *
 * A folder holds `<sheet>.txt`, the text a sheet was painted from, and the
 * painted sheet in `original/<sheet>.jpg` (or beside the text). The names in
 * the text say which entry a tile shows. `choice.json` in the folder names the
 * tiles that are not used, own crops for profile pictures (shares of the
 * picture, square in pixels; without one it is the right square of a wide
 * picture) and the day the sheets were painted:
 * `{ "leave": ["P1-5:1"], "avatar": { "P2-01:3": { "x": 0.5, "y": 0, "width": 0.3, "height": 0.533 } }, "painted": "2026-12-24" }`.
 *
 * Writes `<out>/<kind>/<slug>.webp`, `<out>/pictures.json` (sheet, tile,
 * model and day of every picture, for the origins [ASSET-3], and the square
 * of wide pictures as a crop) and for the eye `<out>/overview-<kind>.jpg` and
 * `<out>/avatars-<kind>.jpg`. `<out>` must be empty, so no picture of an earlier
 * choice stays behind. A sheet that can't be cut cleanly, a choice for a tile
 * that does not exist and two tiles in use for one entry are named, and the
 * run fails. Nothing leaves the device.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { isObject } from '../../src/lib/validate.ts';
import { isSquare, parseChoice, unknownTiles, type Choice, type Crop } from './choice.ts';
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

function readChoice(folder: string): Choice {
  const file = join(folder, 'choice.json');
  try {
    return parseChoice(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {});
  } catch (err) {
    throw new Error(`${file}: ${err instanceof Error ? err.message : 'unreadable'}`, { cause: err });
  }
}

const TYPES = ['png', 'jpg', 'jpeg', 'webp'];
const sheetsIn = (folder: string): string[] => (existsSync(join(folder, 'original')) ? readdirSync(join(folder, 'original')).filter((file) => TYPES.some((type) => file.endsWith(`.${type}`))) : []).map((file) => file.replace(/\.[^.]+$/, ''));
const paintedFile = (folder: string, sheet: string): string | undefined =>
  ['original', '.'].flatMap((place) => TYPES.map((type) => join(folder, place, `${sheet}.${type}`))).find((file) => existsSync(file));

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

/** The profile pictures of a kind, as large as lists show them and larger */
async function writeAvatars(out: string, kind: PictureKind, slugs: readonly string[], pictures: Record<string, Picture>): Promise<void> {
  const [edge, small, columns] = [200, 48, 8];
  const cells = await Promise.all(
    slugs.map(async (slug, at) => {
      const { avatar, width, height } = pictures[`${kind}/${slug}`];
      if (!avatar) return [];
      const box = { left: Math.round(avatar.x * width), top: Math.round(avatar.y * height), width: Math.floor(avatar.width * width), height: Math.floor(avatar.height * height) };
      const cutOut = await sharp(join(out, kind, `${slug}.webp`)).extract(box).toBuffer();
      const [left, top] = [12 + (at % columns) * (edge + small + 24), 12 + Math.floor(at / columns) * (edge + 46)];
      const label = `<svg xmlns="http://www.w3.org/2000/svg" width="${edge}" height="34"><text x="${edge / 2}" y="23" font-family="sans-serif" font-size="16" text-anchor="middle" fill="#dddddd">${escaped(slug)}</text></svg>`;
      return [
        { input: await sharp(cutOut).resize(edge, edge).toBuffer(), left, top },
        { input: await sharp(cutOut).resize(small, small).toBuffer(), left: left + edge + 6, top },
        { input: Buffer.from(label), left, top: top + edge },
      ];
    }),
  );
  await sharp({ create: { width: 12 + columns * (edge + small + 24), height: 12 + Math.ceil(slugs.length / columns) * (edge + 46), channels: 3, background: '#1f2328' } })
    .composite(cells.flat())
    .jpeg({ quality: 88 })
    .toFile(join(out, `avatars-${kind}.jpg`));
}

const { values, positionals: folders } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' } } });
if (folders.length === 0 || !values.out) throw new Error('Usage: node scripts/art/split.ts <folder> [<folder> ...] --out <dir>');
const out = resolve(values.out);
const entries = readEntries();
if (existsSync(out) && readdirSync(out).length > 0) throw new Error(`${out} is not empty: pictures of an earlier run would stay behind`);
const pictures: Record<string, Picture> = {};
const problems: string[] = [];
const notes: string[] = [];

for (const folder of folders.map((path) => resolve(path))) {
  const choice = readChoice(folder);
  const sheets = readdirSync(folder)
    .filter((file) => file.endsWith('.txt'))
    .map((file) => basename(file, '.txt'))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const known = new Set<string>();
  const withoutText = sheetsIn(folder).filter((sheet) => !sheets.includes(sheet));
  if (withoutText.length > 0) notes.push(`${basename(folder)}: painted sheets without a text: ${withoutText.join(', ')}`);
  if (!choice.painted) notes.push(`${basename(folder)}: "painted" is missing in choice.json, the day comes from the files`);
  for (const sheet of sheets) {
    const file = paintedFile(folder, sheet);
    if (!file) {
      // Texts are written before their sheets are painted
      notes.push(`${basename(folder)}: no painted sheet for ${sheet}.txt`);
      continue;
    }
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
      known.add(place);
      if (choice.leave.has(place)) continue;
      const entry = entryNamed(text.names[at], text.kinds, entries);
      if (!entry) {
        problems.push(`${place}: "${text.names[at]}" names no single entry (${text.kinds.join(', ')})`);
        continue;
      }
      const name = `${entry.kind}/${entry.slug}`;
      const source = `${basename(folder)}/${sheet}`;
      const avatar = choice.avatar.get(place) ?? (text.layout.aspect > 1 ? rightSquare(box) : undefined);
      if (avatar && !isSquare(avatar, box)) {
        problems.push(`${place}: the crop for the profile picture is no square`);
        continue;
      }
      const earlier = pictures[name];
      if (earlier) {
        problems.push(`${name} is shown twice: ${earlier.sheet}:${earlier.tile} and ${source}:${at + 1}, leave one out in choice.json`);
        continue;
      }
      const target = join(out, entry.kind, `${entry.slug}.webp`);
      mkdirSync(dirname(target), { recursive: true });
      await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).extract(box).webp({ quality: QUALITY }).toFile(target);
      pictures[name] = { sheet: source, tile: at + 1, width: box.width, height: box.height, ...(avatar && { avatar }), model: MODEL, painted: choice.painted ?? statSync(file).mtime.toISOString().slice(0, 10) };
    }
  }
  for (const tile of unknownTiles(choice, known)) problems.push(`${basename(folder)}/choice.json: there is no tile ${tile}`);
}

mkdirSync(out, { recursive: true });
const names = Object.keys(pictures).sort();
writeFileSync(join(out, 'pictures.json'), `${JSON.stringify(Object.fromEntries(names.map((name) => [name, pictures[name]])), null, 2)}\n`);
for (const kind of new Set(entries.map((entry) => entry.kind))) {
  const slugs = names.filter((name) => name.startsWith(`${kind}/`)).map((name) => name.slice(kind.length + 1));
  const all = new Set(entries.filter((entry) => entry.kind === kind).map((entry) => entry.slug));
  if (slugs.length > 0) await writeOverview(out, kind, slugs, pictures);
  if (slugs.some((slug) => pictures[`${kind}/${slug}`].avatar)) await writeAvatars(out, kind, slugs, pictures);
  console.log(`${kind}: ${slugs.length} of ${all.size}`);
}
console.log(`${names.length} pictures in ${out}`);
for (const note of notes) console.log(`- ${note}`);
for (const problem of problems) console.error(`! ${problem}`);
if (problems.length > 0) process.exitCode = 1;
