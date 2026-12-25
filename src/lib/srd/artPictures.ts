/**
 * Our painted portraits of species, classes and creature types (src/lib/art)
 * and of how a fight ended for the picture packs. Server only: a file asked for by itself would tell
 * which species a character has, what someone fights or how it ended ([SEC-1]). The files
 * are the ones built for the public folder.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ART_CATALOG, artFor, isArtId, type ArtId } from '../art';

type ArtPack = 'art' | 'end';

/** Paintings whose choice depends on encrypted content */
const TELLING: Record<ArtPack, RegExp> = {
  art: /^(species|class|monster)-/,
  end: /^event-(victory|defeat|escape|caught|ended)$/,
};
/** Widest file used: all five endings load, though a fight shows one */
const WIDTH_MAX: Record<ArtPack, number> = { art: Infinity, end: 960 };

const widthOf = (kind: ArtPack, id: ArtId): number | undefined => artFor(id)?.widths.filter((width) => width <= WIDTH_MAX[kind]).at(-1);

export const artPictures = (kind: ArtPack): { id: ArtId; version: string }[] =>
  Object.keys(ART_CATALOG).flatMap((id) => {
    const image = isArtId(id) && TELLING[kind].test(id) ? artFor(id) : null;
    return image && isArtId(id) ? [{ id, version: `${image.v}-${widthOf(kind, id) ?? ''}` }] : [];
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

/** The largest file of a painting its pack takes (AVIF): the paper doll and the cards of fights show it whole */
export async function readArtPicture(kind: ArtPack, id: ArtId): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await readFile(join(artFolder(), `${id}-${widthOf(kind, id)}.avif`)));
}
