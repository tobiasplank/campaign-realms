/**
 * Server side of the picture packs (picturePacks.ts): makes small WebP
 * versions of the pictures in `srd-images` and keeps finished packs in
 * memory. Which pack holds a picture depends only on the entry's slug, the
 * version only on the paths in it (a new picture has a new path), so naming
 * the addresses reads no file.
 */
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import type { createSupabaseServerClient, createSupabaseServiceClient } from '../supabase';
import { errorCode, logApiError } from '../api/errors';
import { SRD_IMAGE_BUCKET } from '../assets';
import { SRD_RULESET } from './content';
import { parseSrdImage, type SrdImage } from './overrides';
import { isPictureKind, PICTURE_KINDS, type PictureKind } from './pictureKinds';
import { PACK_COUNT, packAddress, writePack, type PackedPicture } from './picturePacks';

type ServerClient = ReturnType<typeof createSupabaseServerClient>;
type ServiceClient = NonNullable<ReturnType<typeof createSupabaseServiceClient>>;

/** Edge of the part a view shows, in pixels; monsters also fill the cards of fights */
const EDGE: Record<PictureKind, number> = { item: 256, spell: 256, monster: 384 };
/** Longest edge of a picture of which views show only a part */
const EDGE_MAX = 640;
const QUALITY = 75;
/** Part of every version: a change of the values above renews the packs */
const FORMAT = JSON.stringify([1, EDGE, EDGE_MAX, QUALITY]);
/** Files read from the bucket at a time */
const READS = 6;
/** A pack with a file that couldn't be read is tried again after this time */
const RETRY_MS = 60_000;

export const packOf = (slug: string): number => createHash('sha256').update(slug).digest()[0] % PACK_COUNT;

type PackImages = ReadonlyMap<string, readonly SrdImage[]>;
const packKey = (kind: PictureKind, pack: number) => `${kind}/${pack}`;

/** The pictures of every pack as they are now; throws when they can't be read */
async function packImages(supabase: ServerClient): Promise<PackImages> {
  const { data, error } = await supabase.from('srd_overrides').select('kind, slug, image').eq('ruleset', SRD_RULESET).in('kind', [...PICTURE_KINDS]).not('image', 'is', null).order('kind').order('slug');
  if (error) throw error;
  const packs = new Map<string, SrdImage[]>();
  for (const { kind, slug, image } of data ?? []) {
    const parsed = parseSrdImage(image);
    if (!parsed || !isPictureKind(kind)) continue;
    const key = packKey(kind, packOf(slug));
    packs.set(key, [...(packs.get(key) ?? []), parsed]);
  }
  return packs;
}

const versionOf = (images: readonly SrdImage[]): string =>
  createHash('sha256')
    .update(JSON.stringify([FORMAT, images.map(({ path, crops }) => [path, crops?.avatar ?? null])]))
    .digest('base64url')
    .slice(0, 16);

/** Addresses of all packs with pictures, of every kind */
export async function picturePackAddresses(supabase: ServerClient): Promise<string[]> {
  const packs = await packImages(supabase);
  return PICTURE_KINDS.flatMap((kind) =>
    Array.from({ length: PACK_COUNT }, (_, pack) => pack).flatMap((pack) => {
      const images = packs.get(packKey(kind, pack));
      return images ? [packAddress(kind, pack, versionOf(images))] : [];
    }),
  );
}

/** The picture small enough for a pack, its avatar crop still `EDGE` wide */
export function smallPicture(bytes: Uint8Array, kind: PictureKind, image: SrdImage): Promise<Buffer> {
  const edge = Math.min(EDGE_MAX, Math.round(EDGE[kind] / Math.max(0.1, image.crops?.avatar?.width ?? 1)));
  return sharp(bytes).rotate().resize(edge, edge, { fit: 'outside', withoutEnlargement: true }).webp({ quality: QUALITY }).toBuffer();
}

interface Built {
  version: string;
  builtAt: number;
  file: Promise<{ body: Uint8Array<ArrayBuffer>; complete: boolean }>;
}
const built = new Map<string, Built>();

async function build(service: ServiceClient, kind: PictureKind, images: readonly SrdImage[]) {
  const pictures: (PackedPicture | null)[] = [];
  for (let at = 0; at < images.length; at += READS) {
    pictures.push(
      ...(await Promise.all(
        images.slice(at, at + READS).map(async (image) => {
          const { data, error } = await service.storage.from(SRD_IMAGE_BUCKET).download(image.path);
          if (error || !data) {
            logApiError('srd', 'Reading a picture failed', error);
            return null;
          }
          try {
            return { path: image.path, bytes: new Uint8Array(await smallPicture(new Uint8Array(await data.arrayBuffer()), kind, image)) };
          } catch (err) {
            console.error('[srd] Making a picture smaller failed:', errorCode(err));
            return null;
          }
        }),
      )),
    );
  }
  const made = pictures.filter((picture) => picture !== null);
  return { body: writePack(made), complete: made.length === images.length };
}

/** A pack as it is now; browsers may keep it for good when it is `complete` and has the version they asked for */
export async function picturePack(supabase: ServerClient, service: ServiceClient, kind: PictureKind, pack: number): Promise<{ body: Uint8Array<ArrayBuffer>; version: string; complete: boolean } | null> {
  const key = packKey(kind, pack);
  const images = (await packImages(supabase)).get(key);
  if (!images) return null;
  const version = versionOf(images);
  let entry = built.get(key);
  if (entry?.version !== version || (Date.now() - entry.builtAt > RETRY_MS && !(await entry.file).complete)) {
    const started: Built = { version, builtAt: Date.now(), file: build(service, kind, images) };
    started.file.catch(() => built.get(key) === started && built.delete(key));
    built.set(key, started);
    entry = started;
  }
  return { ...(await entry.file), version };
}
