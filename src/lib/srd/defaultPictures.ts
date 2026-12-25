/**
 * The default pictures of SRD entries (plan
 * documentation/20261221_plan_next_stage/08_pictures.md, phase 4), painted for
 * us and delivered by scripts/art/deliver.ts. Server only: the files are never
 * served one by one, because the address would tell what a member owns or
 * fights ([SEC-1]); they reach the browser in packs (picturePacksServer.ts).
 * A picture a platform admin gave an entry wins.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import list from '../../data/srd-pictures/pictures.json';
import type { ContentKind } from './content';
import type { SrdImage } from './overrides';
import { defaultPicturePath, isPictureKind, type PictureKind } from './pictureKinds';

/** Edge of the square files for lists; the larger ones only say more of the same picture */
const EDGE = 160;
/** `small` for lists, `large` for spells and monsters, `wide` for monsters on the cards of fights */
export type PictureFile = 'small' | 'large' | 'wide';

export interface DefaultPicture {
  slug: string;
  /** Changes with the files */
  version: string;
  /** There is also a larger square */
  large?: boolean;
  /** There is also the whole picture, for the cards of fights */
  wide?: boolean;
}

const pictures = new Map<string, DefaultPicture>(Object.entries<Omit<DefaultPicture, 'slug'>>(list).map(([name, { version, large, wide }]) => [name, { slug: name.slice(name.indexOf('/') + 1), version, large, wide }]));

/** Every default picture of a kind, by slug in a fixed order */
export const defaultPicturesOf = (kind: PictureKind): DefaultPicture[] => [...pictures].flatMap(([name, picture]) => (name.startsWith(`${kind}/`) ? [picture] : []));

/** Whether an entry has a default picture, and which one: null, or its version */
export const defaultPictureVersion = (kind: ContentKind, slug: string): string | null => pictures.get(`${kind}/${slug}`)?.version ?? null;

/** The picture of an entry nobody gave another one, as `srd_overrides.image` would hold it */
export function defaultImage(kind: ContentKind, slug: string): SrdImage | null {
  return isPictureKind(kind) && pictures.has(`${kind}/${slug}`) ? { path: defaultPicturePath(kind, slug), width: EDGE, height: EDGE } : null;
}

/** `src/data/srd-pictures` in development and tests, its copy beside the built server otherwise (astro.config.mjs) */
let folder: string | null = null;
function pictureFolder(): string {
  if (folder) return folder;
  for (let at = dirname(fileURLToPath(import.meta.url)); at !== dirname(at); at = dirname(at)) {
    const found = join(at, 'data/srd-pictures');
    if (existsSync(found)) return (folder = found);
  }
  throw new Error('the default pictures are missing');
}

/** A file of a default picture (AVIF) */
export const readDefaultPicture = async (kind: PictureKind, slug: string, file: PictureFile): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await readFile(join(pictureFolder(), kind, `${slug}${file === 'small' ? '' : `.${file}`}.avif`)));
