/**
 * Server side of the picture packs (picturePacks.ts): makes small WebP
 * versions of the pictures in `srd-images`, takes the default pictures
 * (defaultPictures.ts) and paintings (artPictures.ts) as they are, and keeps finished packs in memory. Which pack holds a picture depends only on the entry's slug, the
 * version only on the paths in it (a new picture has a new path) and those of the default
 * pictures, so naming
 * the addresses reads no file.
 */
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import type { createSupabaseServerClient, createSupabaseServiceClient } from '../supabase';
import { errorCode, logApiError } from '../api/errors';
import { allPages } from '../api/paging';
import { SRD_IMAGE_BUCKET } from '../assets';
import { ART_PACKS, artPictures, readArtPicture } from './artPictures';
import { SRD_RULESET } from './content';
import { defaultPicturesOf, readDefaultPicture } from './defaultPictures';
import { parseSrdImage, type SrdImage } from './overrides';
import { artPicturePath, defaultPicturePath, isPictureKind, packKindOf, PACK_KINDS, PICTURE_KINDS, type EntryPackKind, type PackKind } from './pictureKinds';
import { PACK_COUNT, packAddress, parsePack, writePack, type PackedPicture } from './picturePacks';

type ServerClient = ReturnType<typeof createSupabaseServerClient>;
type ServiceClient = NonNullable<ReturnType<typeof createSupabaseServiceClient>>;

/** Edge of the part a view shows, in pixels, as the default pictures have it */
const EDGE: Record<Exclude<EntryPackKind, 'wide-large'>, number> = { item: 160, spell: 192, monster: 192, option: 160, wide: 320 };
/** The same for `wide-large`; apart, because every version holds the edges above, and in the version of these pictures alone */
const EDGE_LARGE = 540;
/** Monsters as landscapes, for phones and for desktops */
const WIDE_PACKS = ['wide', 'wide-large'] as const;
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

/** One picture of a pack: where its bytes come from and what its version depends on */
interface Source {
  path: string;
  version: unknown;
  read: (service: ServiceClient) => Promise<Uint8Array<ArrayBuffer> | null>;
}

type PackSources = ReadonlyMap<string, readonly Source[]>;
const packKey = (kind: PackKind, pack: number) => `${kind}/${pack}`;

/** A picture an admin gave an entry */
const adminSource = (kind: EntryPackKind, image: SrdImage): Source => ({
  path: image.path,
  version: [image.path, image.crops?.avatar ?? null, ...(kind === 'wide-large' ? [EDGE_LARGE] : [])],
  read: async (service) => {
    const { data, error } = await service.storage.from(SRD_IMAGE_BUCKET).download(image.path, undefined, { signal: AbortSignal.timeout(READ_WITHIN_MS) });
    if (error || !data) {
      logApiError('srd', 'Reading a picture failed', error);
      return null;
    }
    return new Uint8Array(await smallPicture(new Uint8Array(await data.arrayBuffer()), kind, image));
  },
});

/** The pictures of every pack as they are now; throws when they can't be read */
async function packSources(supabase: ServerClient): Promise<PackSources> {
  const rows = await allPages('srd', (from, to) =>
    supabase.from('srd_overrides').select('kind, slug, image').eq('ruleset', SRD_RULESET).in('kind', [...PICTURE_KINDS]).not('image', 'is', null).order('kind').order('slug').range(from, to),
  );
  if (!rows) throw new Error('the pictures could not be read');
  const packs = new Map<string, Source[]>();
  const add = (kind: PackKind, slug: string, source: Source) => {
    const key = packKey(kind, packOf(slug));
    packs.set(key, [...(packs.get(key) ?? []), source]);
  };
  const given = new Set<string>();
  for (const { kind, slug, image } of rows) {
    const parsed = parseSrdImage(image);
    if (!parsed || !isPictureKind(kind)) continue;
    given.add(`${kind}/${slug}`);
    for (const pack of [packKindOf(kind), ...(kind === 'monster' ? WIDE_PACKS : [])]) add(pack, slug, adminSource(pack, parsed));
  }
  for (const kind of PICTURE_KINDS) {
    for (const { slug, version, wide } of defaultPicturesOf(kind)) {
      const path = defaultPicturePath(kind, slug);
      if (!given.has(`${kind}/${slug}`)) add(packKindOf(kind), slug, { path, version: [path, version], read: () => readDefaultPicture(kind, slug, 'square') });
      // Also beside an admin's picture: stored fights may still name the default one
      if (wide) for (const pack of WIDE_PACKS) add(pack, slug, { path, version: pack === 'wide' ? [path, version] : [path, version, EDGE_LARGE], read: () => readDefaultPicture(kind, slug, pack) });
    }
  }
  for (const kind of ART_PACKS) {
    for (const { id, version } of artPictures(kind)) {
      const path = artPicturePath(id);
      add(kind, id, { path, version: [path, version], read: () => readArtPicture(kind, id) });
    }
  }
  return packs;
}

const versionOf = (sources: readonly Source[]): string =>
  createHash('sha256')
    .update(JSON.stringify([FORMAT, sources.map(({ version }) => version)]))
    .digest('base64url')
    .slice(0, 16);

/** Addresses of all packs with pictures, of every kind */
export async function picturePackAddresses(supabase: ServerClient): Promise<string[]> {
  const packs = await packSources(supabase);
  return PACK_KINDS.flatMap((kind) =>
    Array.from({ length: PACK_COUNT }, (_, pack) => pack).flatMap((pack) => {
      const sources = packs.get(packKey(kind, pack));
      return sources ? [packAddress(kind, pack, versionOf(sources))] : [];
    }),
  );
}

/** The picture small enough for a pack: the part shown as avatar (the crop, else the middle square) still has the edge `EDGE` */
export function smallPicture(bytes: Uint8Array, kind: EntryPackKind, { width, height, crops }: SrdImage): Promise<Buffer> {
  const { avatar } = crops ?? {};
  const shown = Math.min(width * (avatar?.width ?? 1), height * (avatar?.height ?? 1));
  const scale = Math.min(1, (kind === 'wide-large' ? EDGE_LARGE : EDGE[kind]) / shown, EDGE_MAX / Math.min(width, height));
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
async function build(service: ServiceClient, sources: readonly Source[], before?: PackFile): Promise<PackFile> {
  const known = new Map((before && parsePack(before.body))?.map((picture) => [picture.path, picture]));
  const pictures: (PackedPicture | null)[] = [];
  for (let at = 0; at < sources.length; at += READS) {
    pictures.push(
      ...(await Promise.all(
        sources.slice(at, at + READS).map(async ({ path, read }) => {
          const kept = known.get(path);
          if (kept) return kept;
          try {
            const bytes = await read(service);
            return bytes && { path, bytes };
          } catch (err) {
            console.error('[srd] Reading a picture or making it smaller failed:', errorCode(err));
            return null;
          }
        }),
      )),
    );
  }
  const made = pictures.filter((picture) => picture !== null);
  return { body: writePack(made), complete: made.length === sources.length };
}

/** A pack as it is now; browsers may keep it for good when it is `complete` and has the version they asked for */
export async function picturePack(supabase: ServerClient, service: ServiceClient, kind: PackKind, pack: number): Promise<(PackFile & { version: string }) | null> {
  const key = packKey(kind, pack);
  const sources = (await packSources(supabase)).get(key);
  if (!sources) return null;
  const version = versionOf(sources);
  let entry = built.get(key);
  if (entry?.version !== version) {
    const started: Built = { version, retryAt: 0, wait: RETRY_MS, file: inLine(() => build(service, sources)) };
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
    void inLine(() => build(service, sources, file))
      .then((again) => (current.file = Promise.resolve(again)))
      .catch((err: unknown) => console.error('[srd] Making a picture pack again failed:', errorCode(err)))
      .finally(() => (current.retryAt = Date.now() + current.wait));
  }
  return { ...file, version };
}
