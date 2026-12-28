/**
 * Our painted portraits of species, classes and creature types (src/lib/art)
 * and the paintings of endings, of a death and of the surroundings of pursuits
 * for the picture packs. Server
 * only: a file asked for by itself would tell which species a character has,
 * what someone fights and where, how it ended or who died ([SEC-1]). The files are the
 * ones built for the public folder.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PackKind } from './pictureKinds';
import { ART_CATALOG, artFor, isArtId, type ArtId } from '../art';

export const ART_PACKS = ['art', 'end', 'death', 'place', 'end-large'] as const satisfies readonly PackKind[];
type ArtPack = (typeof ART_PACKS)[number];

const ENDINGS = /^event-(victory|defeat|escape|caught|ended)$/;
/** Paintings whose choice depends on encrypted content */
const TELLING: Record<ArtPack, RegExp> = {
  art: /^(species|class|monster)-/,
  end: ENDINGS,
  'end-large': ENDINGS,
  death: /^event-death$/,
  place: /^banner-/,
};
/** Widest file used: all of them load, though a fight shows one ending and most sheets no death; surroundings fill the width of the track */
const WIDTH_MAX: Record<ArtPack, number> = { art: Infinity, end: 960, death: 960, place: 1200, 'end-large': 1600 };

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
