/**
 * Our painted portraits of species, classes and creature types (src/lib/art)
 * for the picture packs. Server only: a file asked for by itself would tell
 * which species a character has or what someone fights ([SEC-1]). The files
 * are the ones built for the public folder.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ART_CATALOG, artFor, isArtId, type ArtId } from '../art';

/** Paintings whose choice depends on encrypted content */
const TELLING = /^(species|class|monster)-/;

export const artPictures = (): { id: ArtId; version: string }[] =>
  Object.keys(ART_CATALOG).flatMap((id) => {
    const image = isArtId(id) && TELLING.test(id) ? artFor(id) : null;
    return image && isArtId(id) ? [{ id, version: image.v }] : [];
  });

/** `public/art` in development and tests, its copy among the built files otherwise */
let folder: string | null = null;
function artFolder(): string {
  if (folder) return folder;
  for (let at = dirname(fileURLToPath(import.meta.url)); at !== dirname(at); at = dirname(at)) {
    const found = [join(at, 'client/art'), join(at, 'public/art')].find((path) => existsSync(path));
    if (found) return (folder = found);
  }
  throw new Error('the painted pictures are missing');
}

/** The largest file of a painting (AVIF): the paper doll and the cards of fights show it whole */
export async function readArtPicture(id: ArtId): Promise<Uint8Array<ArrayBuffer>> {
  const widths = artFor(id)?.widths ?? [];
  return new Uint8Array(await readFile(join(artFolder(), `${id}-${widths[widths.length - 1]}.avif`)));
}
