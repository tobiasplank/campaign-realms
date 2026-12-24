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
import { allPages } from '../api/paging';
import { SRD_IMAGE_BUCKET } from '../assets';
import { SRD_RULESET } from './content';
import { parseSrdImage, type SrdImage } from './overrides';
import { isPictureKind, PICTURE_KINDS, type PictureKind } from './pictureKinds';
import { PACK_COUNT, packAddress, parsePack, writePack, type PackedPicture } from './picturePacks';

type ServerClient = ReturnType<typeof createSupabaseServerClient>;
type ServiceClient = NonNullable<ReturnType<typeof createSupabaseServiceClient>>;

/** Edge of the part a view shows, in pixels; monsters also fill the cards of fights */
const EDGE: Record<PictureKind, number> = { item: 256, spell: 256, monster: 384 };
/** Largest shorter edge of a picture of which views show only a part */
const EDGE_MAX = 640;
const QUALITY = 75;
/** Part of every version: a change of the values above renews the packs */
const FORMAT = JSON.stringify([1, EDGE, EDGE_MAX, QUALITY]);
/** Files read from the bucket at a time */
const READS = 6;
/** Longest wait for a file: packs are made one after another, so one that hangs would hold up all of them */
const READ_WITHIN_MS = 15_000;
/** A pack with a file that couldn't be read is tried again after this time, then after twice as long each time, up to the longest */
const RETRY_MS = 60_000;
const RETRY_MAX_MS = 3_600_000;

export const packOf = (slug: string): number => createHash('sha256').update(slug).digest()[0] % PACK_COUNT;

type PackImages = ReadonlyMap<string, readonly SrdImage[]>;
const packKey = (kind: PictureKind, pack: number) => `${kind}/${pack}`;

/** The pictures of every pack as they are now; throws when they can't be read */
async function packImages(supabase: ServerClient): Promise<PackImages> {
  const rows = await allPages('srd', (from, to) =>
    supabase.from('srd_overrides').select('kind, slug, image').eq('ruleset', SRD_RULESET).in('kind', [...PICTURE_KINDS]).not('image', 'is', null).order('kind').order('slug').range(from, to),
  );
  if (!rows) throw new Error('the pictures could not be read');
  const packs = new Map<string, SrdImage[]>();
  for (const { kind, slug, image } of rows) {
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

/** The picture small enough for a pack: the part shown as avatar (the crop, else the middle square) still has the edge `EDGE` */
export function smallPicture(bytes: Uint8Array, kind: PictureKind, { width, height, crops }: SrdImage): Promise<Buffer> {
  const { avatar } = crops ?? {};
  const shown = Math.min(width * (avatar?.width ?? 1), height * (avatar?.height ?? 1));
  const scale = Math.min(1, EDGE[kind] / shown, EDGE_MAX / Math.min(width, height));
  return sharp(bytes).rotate().resize({ width: Math.round(width * scale) }).webp({ quality: QUALITY }).toBuffer();
}

interface PackFile {
  body: Uint8Array<ArrayBuffer>;
  complete: boolean;
}

interface Built {
  version: string;
  file: Promise<PackFile>;
  /** An incomplete pack is made again after this time */
  retryAt: number;
  wait: number;
}
const built = new Map<string, Built>();

/** Packs are made one after another, whoever asks: making pictures smaller keeps the processor busy */
let line: Promise<unknown> = Promise.resolve();
function inLine<T>(work: () => Promise<T>): Promise<T> {
  const result = line.then(work);
  line = result.catch(() => undefined);
  return result;
}

/** `before`: the same pack without the pictures that couldn't be read then; only those are read again */
async function build(service: ServiceClient, kind: PictureKind, images: readonly SrdImage[], before?: PackFile): Promise<PackFile> {
  const known = new Map((before && parsePack(before.body))?.map((picture) => [picture.path, picture]));
  const pictures: (PackedPicture | null)[] = [];
  for (let at = 0; at < images.length; at += READS) {
    pictures.push(
      ...(await Promise.all(
        images.slice(at, at + READS).map(async (image) => {
          const kept = known.get(image.path);
          if (kept) return kept;
          try {
            const { data, error } = await service.storage.from(SRD_IMAGE_BUCKET).download(image.path, undefined, { signal: AbortSignal.timeout(READ_WITHIN_MS) });
            if (error || !data) {
              logApiError('srd', 'Reading a picture failed', error);
              return null;
            }
            return { path: image.path, bytes: new Uint8Array(await smallPicture(new Uint8Array(await data.arrayBuffer()), kind, image)) };
          } catch (err) {
            console.error('[srd] Reading a picture or making it smaller failed:', errorCode(err));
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
export async function picturePack(supabase: ServerClient, service: ServiceClient, kind: PictureKind, pack: number): Promise<(PackFile & { version: string }) | null> {
  const key = packKey(kind, pack);
  const images = (await packImages(supabase)).get(key);
  if (!images) return null;
  const version = versionOf(images);
  let entry = built.get(key);
  if (entry?.version !== version) {
    const started: Built = { version, retryAt: 0, wait: RETRY_MS, file: inLine(() => build(service, kind, images)) };
    started.file.then(
      () => (started.retryAt = Date.now() + started.wait),
      () => built.get(key) === started && built.delete(key),
    );
    built.set(key, started);
    entry = started;
  }
  const current = entry;
  const file = await current.file;
  if (!file.complete && Date.now() >= current.retryAt) {
    // Nobody waits for the second try: this answer and those until it ends are the pack as it is
    current.retryAt = Infinity;
    current.wait = Math.min(RETRY_MAX_MS, current.wait * 2);
    void inLine(() => build(service, kind, images, file))
      .then((again) => (current.file = Promise.resolve(again)))
      .catch((err: unknown) => console.error('[srd] Making a picture pack again failed:', errorCode(err)))
      .finally(() => (current.retryAt = Date.now() + current.wait));
  }
  return { ...file, version };
}
