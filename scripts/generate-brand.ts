/**
 * Writes the files of the logo that no page style reaches, from the drawing
 * in src/lib/brand/seal.ts and the theme colors in src/styles/global.css:
 *
 *   public/tab-icon-<theme>.svg   symbol in the browser's tab, one per theme
 *   public/favicon.ico            the same for browsers that take no SVG
 *   public/apple-touch-icon.png   home screen of iPhones and iPads
 *   public/app-icon-<edge>.png    home screen of other devices (app.webmanifest)
 *
 * What has no theme shows the default one, Deep Forest.
 *
 * Usage: pnpm brand
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { DEFAULT_THEME, themeSeal, themesOf } from '../src/lib/brand/colors.ts';
import { SEAL, SEAL_VIEW_BOX, sealBody, SMALL_SEAL, tabIconPath, type SealPart } from '../src/lib/brand/seal.ts';

const root = join(import.meta.dirname, '..');
const css = readFileSync(join(root, 'src/styles/global.css'), 'utf8');
const write = (path: string, data: string | Uint8Array) => writeFileSync(join(root, 'public', path), data);

const small = (theme: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${SEAL_VIEW_BOX}">${sealBody(SMALL_SEAL, themeSeal(css, theme))}</svg>\n`;
for (const theme of themesOf(css)) write(tabIconPath(theme), small(theme));

const png = (svg: string, edge: number) => sharp(Buffer.from(svg), { density: (72 * edge) / 100 }).resize(edge, edge).png({ compressionLevel: 9 }).toBuffer();

/** An icon file of PNG pictures: header, one entry of 16 bytes each, then the pictures */
async function ico(edges: readonly number[]): Promise<Buffer> {
  const pictures = await Promise.all(edges.map((edge) => png(small(DEFAULT_THEME), edge)));
  const head = Buffer.alloc(6 + 16 * edges.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(edges.length, 4);
  let offset = head.length;
  pictures.forEach((picture, index) => {
    const at = 6 + 16 * index;
    head.writeUInt8(edges[index], at);
    head.writeUInt8(edges[index], at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(picture.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += picture.length;
  });
  return Buffer.concat([head, ...pictures]);
}
write('favicon.ico', await ico([16, 32, 48]));

/** On a full field, as devices cut the corners themselves; the seal keeps clear of the widest cut (80 % in the middle) */
const colors = themeSeal(css, DEFAULT_THEME);
const app = (parts: readonly SealPart[]) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${SEAL_VIEW_BOX}"><rect width="100" height="100" fill="${colors.mark}"/><g transform="translate(10 10) scale(.8)">${sealBody(parts, colors)}</g></svg>`;
write('apple-touch-icon.png', await png(app(SEAL), 180));
for (const edge of [192, 512]) write(`app-icon-${edge}.png`, await png(app(SEAL), edge));
