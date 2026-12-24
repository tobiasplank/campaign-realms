/**
 * Brings cut pictures (split.ts) into the repository as the default pictures
 * of SRD entries (plan documentation/20261221_plan_next_stage/08_pictures.md,
 * phase 4):
 *
 *   node scripts/art/deliver.ts <cut dir> [--leave item/emblem,item/...]
 *
 * Writes `src/data/srd-pictures/<kind>/<slug>.avif`, a square, for monsters
 * the part chosen as profile picture, and beside it `<slug>.wide.avif`, the
 * whole picture for the cards of fights. `pictures.json` there names them all
 * with their version, sheet, model and day ([ASSET-3]); the server reads it
 * (src/lib/srd/defaultPictures.ts), `pnpm icons` writes the origins into
 * THIRD_PARTY_LICENSES.md. Entries already there keep their picture unless the
 * cut dir has a new one. Only pictures the user approved are delivered;
 * `--leave` names those that are not.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { isObject } from '../../src/lib/validate.ts';
import { PICTURE_KINDS } from '../../src/lib/srd/pictureKinds.ts';

const TARGET = join(import.meta.dirname, '../../src/data/srd-pictures');
const LIST = join(TARGET, 'pictures.json');
/** Lists and details show at most 96 px, 288 px stay sharp on every screen */
const SQUARE = 288;
/** A fight card is at most 384 px high */
const WIDE = { width: 683, height: 384 };
const AVIF = { quality: 55, effort: 6 };

const { values, positionals } = parseArgs({ allowPositionals: true, options: { leave: { type: 'string' } } });
if (positionals.length !== 1) throw new Error('Usage: node scripts/art/deliver.ts <cut dir> [--leave <kind>/<slug>,...]');
const from = resolve(positionals[0]);
const leave = new Set(values.leave?.split(',') ?? []);

const cut: unknown = JSON.parse(readFileSync(join(from, 'pictures.json'), 'utf8'));
const before: unknown = existsSync(LIST) ? JSON.parse(readFileSync(LIST, 'utf8')) : {};
if (!isObject(cut) || !isObject(before)) throw new Error('pictures.json is no object');
for (const name of leave) if (!Object.hasOwn(cut, name)) throw new Error(`--leave: there is no picture ${name}`);

const list: Record<string, unknown> = { ...before };
for (const [name, picture] of Object.entries(cut)) {
  // Other kinds have no view that loads packs yet
  if (leave.has(name) || !PICTURE_KINDS.some((kind) => name.startsWith(`${kind}/`))) continue;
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
    const wide = await sharp(source).resize(WIDE).avif(AVIF).toBuffer();
    writeFileSync(join(TARGET, `${name}.wide.avif`), wide);
    files.push(wide);
  }
  const small = await square.resize(SQUARE, SQUARE).avif(AVIF).toBuffer();
  writeFileSync(join(TARGET, `${name}.avif`), small);
  const version = [small, ...files].reduce((hash, file) => hash.update(file), createHash('sha256')).digest('hex').slice(0, 12);
  list[name] = { version, ...(files.length > 0 && { wide: true }), sheet: `${String(sheet)}:${String(tile)}`, model, painted };
}
const names = Object.keys(list).sort();
writeFileSync(LIST, `{\n${names.map((name) => `  ${JSON.stringify(name)}: ${JSON.stringify(list[name])}`).join(',\n')}\n}\n`);
console.log(`${names.length} default pictures in src/data/srd-pictures`);
