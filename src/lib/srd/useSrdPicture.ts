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
/** Kinds under way */
const loading = new Map<PackKind, Promise<void>>();

async function load(kind: PackKind): Promise<void> {
  try {
    const { loadPacks } = await import('./picturePacks');
    // The wide pictures are by far the largest, so they come after all others
    if (kind === 'wide') await Promise.all(loading.values());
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
}

/** Starts loading the pictures of a kind, once per page; null for what never shows one (player characters). Returns whether pictures are on */
export function useSrdPictures(kind: PackKind | null): boolean {
  const wanted = useSyncExternalStore(onPicturesChange, picturesWanted, () => false);
  useEffect(() => {
    if (!kind || !wanted || asked.has(kind)) return;
    asked.add(kind);
    // Not cancelled when the view goes: other views of the page wait for the same packs
    whenIdle(() => {
      const work = load(kind);
      if (kind !== 'wide') loading.set(kind, work);
    });
  }, [kind, wanted]);
  return wanted;
}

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
