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
import type { PackKind } from './pictureKinds';

/** Parts of the loaded packs by kind and path; only shown ones become images */
const pictures = new Map<string, Uint8Array<ArrayBuffer>>();
/** Object URLs of pictures shown on this page; they live as long as the page */
const urls = new Map<string, string>();
const asked = new Set<PackKind>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const keyOf = (kind: PackKind, path: string) => `${kind}:${path}`;
/** Kinds whose load has ended, with all packs or without some */
const ended = new Set<PackKind>();
/** Kinds asked for so far, from the moment a view asks until all their packs are there */
const loading = new Map<PackKind, Promise<void>>();

async function load(kind: PackKind, others: readonly Promise<void>[]): Promise<void> {
  try {
    const { loadPacks } = await import('./picturePacks');
    await Promise.all(others);
    if (!picturesWanted()) return void asked.delete(kind);
    await loadPacks(kind, (pack) => {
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
export function askForPictures(kind: PackKind): void {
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
export function useSrdPictures(kind: PackKind | null): boolean {
  const wanted = useSyncExternalStore(onPicturesChange, picturesWanted, () => false);
  useEffect(() => {
    if (kind && wanted) askForPictures(kind);
  }, [kind, wanted]);
  return wanted;
}

/** Whether the pictures of a kind have loaded or failed: one that isn't there then won't come, and its place shows something else */
export const usePicturesEnded = (kind: PackKind): boolean => useSyncExternalStore(subscribe, () => ended.has(kind), () => false);

/** AVIF files (default pictures) name their type from the fifth byte on; admins' pictures are WebP */
const typeOf = (bytes: Uint8Array): string => (String.fromCharCode(...bytes.subarray(4, 8)) === 'ftyp' ? 'image/avif' : 'image/webp');

function urlOf(kind: PackKind | null, path: string | null | undefined): string | null {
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
export function useSrdPicture(kind: PackKind | null, path: string | null | undefined): string | null {
  const wanted = useSrdPictures(kind);
  const url = useSyncExternalStore(subscribe, () => urlOf(kind, path), () => null);
  return wanted ? url : null;
}
