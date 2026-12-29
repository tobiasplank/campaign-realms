/**
 * Brings cut pictures (split.ts) into the repository as the default pictures
 * of SRD entries (plan documentation/20261221_plan_next_stage/08_pictures.md,
 * phase 4):
 *
 *   node scripts/art/deliver.ts <cut dir> [--leave item/emblem,item/...]
 *   node scripts/art/deliver.ts --remove monster/wolf,item/...
 *
 * Writes `src/data/srd-pictures/<kind>/<slug>.avif`, a square, for monsters
 * the part chosen as profile picture, for them also
 * as `<slug>.wide.avif` and `<slug>.wide-large.avif`, the whole picture for the
 * cards of fights on phones and on desktops. `pictures.json` there names them all
 * with their version, sheet, model and day ([ASSET-3]); the server reads it
 * (src/lib/srd/defaultPictures.ts), `pnpm icons` writes the origins into
 * THIRD_PARTY_LICENSES.md. Entries already there keep their picture unless the
 * cut dir has a new one. Only pictures the user approved are delivered;
 * `--leave` names those that are not. `--remove` takes delivered ones out
 * again: the entry then shows its symbol. Run `pnpm icons` after both.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { isObject } from '../../src/lib/validate.ts';
import { PICTURE_KINDS } from '../../src/lib/srd/pictureKinds.ts';

const TARGET = join(import.meta.dirname, '../../src/data/srd-pictures');
const LIST = join(TARGET, 'pictures.json');
/** Lists show at most 48 px, slots of worn items 76 px, option cards 72 px */
const SQUARE = 160;
/** Open spells and fighting monsters show their picture at 96 px: a little larger with less quality is smaller and sharper than a second file */
const LARGER_SQUARE = 192;
/** Fight cards are 200 to 384 px high. All of them load at once, so size counts more than the last detail under the text */
const WIDE = { width: 569, height: 320 };
const AVIF = { quality: 55, effort: 6 };
const LARGER_AVIF = { quality: 45, effort: 6 };
/** Wide pictures fade out under text; this size with less quality looks better than a smaller one with more */
const WIDE_AVIF = { quality: 38, effort: 6 };
/** The cards on desktops: up to 753 px wide, sharp also on screens scaled to 125 % */
const WIDE_LARGE = { width: 960, height: 540 };

const { values, positionals } = parseArgs({ allowPositionals: true, options: { leave: { type: 'string' }, remove: { type: 'string' } } });
if (positionals.length !== (values.remove ? 0 : 1)) throw new Error('Usage: node scripts/art/deliver.ts <cut dir> [--leave <kind>/<slug>,...] or --remove <kind>/<slug>,...');
const from = positionals.map((folder) => resolve(folder)).at(0);
const leave = new Set(values.leave?.split(',') ?? []);

const cut: unknown = from ? JSON.parse(readFileSync(join(from, 'pictures.json'), 'utf8')) : {};
const before: unknown = existsSync(LIST) ? JSON.parse(readFileSync(LIST, 'utf8')) : {};
if (!isObject(cut) || !isObject(before)) throw new Error('pictures.json is no object');
for (const name of leave) if (!Object.hasOwn(cut, name)) throw new Error(`--leave: there is no picture ${name}`);

const list: Record<string, unknown> = { ...before };
for (const name of values.remove?.split(',') ?? []) {
  if (!Object.hasOwn(list, name)) throw new Error(`--remove: there is no picture ${name}`);
  delete list[name];
  for (const end of ['avif', 'wide.avif', 'wide-large.avif']) rmSync(join(TARGET, `${name}.${end}`), { force: true });
}
for (const [name, picture] of Object.entries(cut)) {
  // Other kinds have no view that loads packs yet
  const kind = PICTURE_KINDS.find((known) => name.startsWith(`${known}/`));
  if (!from || leave.has(name) || !kind) continue;
  if (!isObject(picture)) throw new Error(`${name} is no picture`);
  const { sheet, tile, model, painted, width, height, avatar } = picture;
  if (typeof width !== 'number' || typeof height !== 'number') throw new Error(`${name} has no size`);
  const source = await sharp(join(from, `${name}.webp`)).toBuffer();
  mkdirSync(dirname(join(TARGET, name)), { recursive: true });
  let square = sharp(source);
  const files: Buffer[] = [];
  if (isObject(avatar)) {
    const { x, y, width: shareX, height: shareY } = avatar;
    if (typeof x !== 'number' || typeof y !== 'number' || typeof shareX !== 'number' || typeof shareY !== 'number') throw new Error(`the crop of ${name} is no part of the picture`);
    const [left, top] = [Math.round(x * width), Math.round(y * height)];
    square = sharp(source).extract({ left, top, width: Math.min(Math.floor(shareX * width), width - left), height: Math.min(Math.floor(shareY * height), height - top) });
    const wide = await sharp(source).resize(WIDE).avif(WIDE_AVIF).toBuffer();
    writeFileSync(join(TARGET, `${name}.wide.avif`), wide);
    files.push(wide);
    // Not part of the version, so another size of it doesn't renew the packs of lists
    writeFileSync(join(TARGET, `${name}.wide-large.avif`), await sharp(source).resize(WIDE_LARGE).avif(WIDE_AVIF).toBuffer());
  }
  const larger = kind === 'spell' || kind === 'monster';
  const edge = larger ? LARGER_SQUARE : SQUARE;
  const small = await square.resize(edge, edge).avif(larger ? LARGER_AVIF : AVIF).toBuffer();
  writeFileSync(join(TARGET, `${name}.avif`), small);
  const version = [small, ...files].reduce((hash, file) => hash.update(file), createHash('sha256')).digest('hex').slice(0, 12);
  list[name] = { version, ...(isObject(avatar) && { wide: true }), sheet: `${String(sheet)}:${String(tile)}`, model, painted };
}
const names = Object.keys(list).sort();
writeFileSync(LIST, `{\n${names.map((name) => `  ${JSON.stringify(name)}: ${JSON.stringify(list[name])}`).join(',\n')}\n}\n`);
console.log(`${names.length} default pictures in src/data/srd-pictures`);
