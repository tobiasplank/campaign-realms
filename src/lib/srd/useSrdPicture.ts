/**
 * The picture of an SRD entry for a view (picturePacks.ts): null until its
 * pack is there, the view shows its symbol meanwhile. Views call this also
 * for entries without a picture: whether packs are asked for must not depend
 * on what someone owns ([SEC-1]). Only the member's setting and the device's
 * data saver turn pictures off (src/lib/ui/pictures.ts); then nothing is asked
 * for and the symbols stay.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { onPicturesChange, picturesWanted } from '../ui/pictures';
import { whenIdle } from '../ui/whenIdle';
import { sizedKind, type ViewPackKind } from './pictureKinds';

/** Parts of the loaded packs by kind and path; only shown ones become images */
const pictures = new Map<string, Uint8Array<ArrayBuffer>>();
/** Path of the picture each entry has now, by kind and entry (`monster/goblin`) */
const current = new Map<string, string>();
/** Object URLs of pictures shown on this page; they live as long as the page */
const urls = new Map<string, string>();
const asked = new Set<ViewPackKind>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const keyOf = (kind: ViewPackKind, path: string) => `${kind}:${path}`;
const entryOf = (path: string) => path.slice(0, path.lastIndexOf('/'));
/** Kinds whose load has ended, with all packs or without some */
const ended = new Set<ViewPackKind>();
/** Kinds asked for so far, from the moment a view asks until all their packs are there */
const loading = new Map<ViewPackKind, Promise<void>>();

/** As from `64rem` on in the styles; asked when the load starts, a page keeps its size */
const isDesktop = () => window.matchMedia('(min-width: 64rem)').matches;

async function load(kind: ViewPackKind, others: readonly Promise<void>[]): Promise<void> {
  try {
    const { loadPacks } = await import('./picturePacks');
    await Promise.all(others);
    if (!picturesWanted()) return void asked.delete(kind);
    await loadPacks(sizedKind(kind, isDesktop()), (pack) => {
      // A pack names the picture in force first, for some entries also the default one
      const entries = new Map([...pack].reverse().map(({ path }) => [keyOf(kind, entryOf(path)), path]));
      for (const [entry, path] of entries) current.set(entry, path);
      for (const { path, bytes } of pack) pictures.set(keyOf(kind, path), bytes);
      for (const listener of listeners) listener();
    });
  } catch (err) {
    // The symbols stay; the next view that opens asks again
    asked.delete(kind);
    console.error('[srd] Loading pictures failed:', err);
  }
  ended.add(kind);
  for (const listener of listeners) listener();
}

/**
 * Starts loading a kind, once per page. Wide pictures come after all others
 * and always ask for the squares first themselves; the paintings of endings, of
 * a death and of surroundings wait for every kind asked for before them: the order of the
 * requests must not tell which entry asked ([SEC-1])
 */
export function askForPictures(kind: ViewPackKind): void {
  const last = kind === 'end' || kind === 'death' || kind === 'place';
  if (kind === 'wide') askForPictures('monster');
  if (asked.has(kind)) return;
  asked.add(kind);
  const others = last || kind === 'wide' ? [...loading.values()] : [];
  // Not cancelled when the view goes: other views of the page wait for the same packs
  const work = new Promise<void>((resolve) => whenIdle(() => resolve(load(kind, others))));
  // Nothing waits for those
  if (!last) loading.set(kind, work);
}

/** Asks for the pictures of a kind; null for what never shows one (player characters). Returns whether pictures are on */
export function useSrdPictures(kind: ViewPackKind | null): boolean {
  const wanted = useSyncExternalStore(onPicturesChange, picturesWanted, () => false);
  useEffect(() => {
    if (kind && wanted) askForPictures(kind);
  }, [kind, wanted]);
  return wanted;
}

/** Whether the pictures of a kind have loaded or failed: one that isn't there then won't come, and its place shows something else */
export const usePicturesEnded = (kind: ViewPackKind): boolean => useSyncExternalStore(subscribe, () => ended.has(kind), () => false);

/** AVIF files (default pictures) name their type from the fifth byte on; admins' pictures are WebP */
const typeOf = (bytes: Uint8Array): string => (String.fromCharCode(...bytes.subarray(4, 8)) === 'ftyp' ? 'image/avif' : 'image/webp');

function urlOf(kind: ViewPackKind | null, path: string | null | undefined): string | null {
  if (!kind || !path) return null;
  const key = keyOf(kind, path);
  const known = urls.get(key);
  if (known) return known;
  const picture = pictures.get(key);
  if (!picture) return null;
  const url = URL.createObjectURL(new Blob([picture], { type: typeOf(picture) }));
  urls.set(key, url);
  return url;
}

/** Address of the picture at `path` (`SrdImage.path`) */
export function useSrdPicture(kind: ViewPackKind | null, path: string | null | undefined): string | null {
  const wanted = useSrdPictures(kind);
  const url = useSyncExternalStore(subscribe, () => urlOf(kind, path), () => null);
  return wanted ? url : null;
}

/**
 * The picture a stored fight names. An admin may have replaced it since and its
 * file is gone; the entry's picture of today shows instead, without the crop,
 * which belongs to the old one.
 */
export function useStoredPicture<Crop>(kind: ViewPackKind | null, stored: { srd: string; crop?: Crop } | null): { path: string | null; src: string | null; crop: Crop | undefined } {
  const named = stored?.srd ?? null;
  const path = useSyncExternalStore(subscribe, () => (kind && named && !pictures.has(keyOf(kind, named)) ? (current.get(keyOf(kind, entryOf(named))) ?? named) : named), () => named);
  return { path, src: useSrdPicture(kind, path), crop: path === named ? stored?.crop : undefined };
}
