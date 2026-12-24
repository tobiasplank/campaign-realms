/**
 * The picture of an SRD entry for a view (picturePacks.ts): null until its
 * pack is there, the view shows its symbol meanwhile. Views call this also
 * for entries without a picture: whether packs are asked for must not depend
 * on what someone owns ([SEC-1]).
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { PictureKind } from './pictureKinds';

/** Longest wait for a quiet moment, so the page's own work goes first */
const IDLE_WITHIN_MS = 8000;
/** Where the browser can't say when it is quiet (Safari) */
const START_AFTER_MS = 1500;

function whenQuiet(start: () => void): void {
  if ('requestIdleCallback' in window) window.requestIdleCallback(start, { timeout: IDLE_WITHIN_MS });
  else setTimeout(start, START_AFTER_MS);
}

/** Parts of the loaded packs; only shown ones become images */
const pictures = new Map<string, Uint8Array<ArrayBuffer>>();
/** Object URLs of pictures shown on this page; they live as long as the page */
const urls = new Map<string, string>();
const asked = new Set<PictureKind>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

async function load(kind: PictureKind): Promise<void> {
  try {
    const { loadPacks } = await import('./picturePacks');
    await loadPacks(kind, (pack) => {
      for (const { path, bytes } of pack) pictures.set(path, bytes);
      for (const listener of listeners) listener();
    });
  } catch (err) {
    // The symbols stay; the next view that opens asks again
    asked.delete(kind);
    console.error('[srd] Loading pictures failed:', err);
  }
}

/** Starts loading the pictures of a kind, once per page; null for what never shows one (player characters) */
export function useSrdPictures(kind: PictureKind | null): void {
  useEffect(() => {
    if (!kind || asked.has(kind)) return;
    asked.add(kind);
    whenQuiet(() => void load(kind));
  }, [kind]);
}

function urlOf(path: string | null | undefined): string | null {
  if (!path) return null;
  const known = urls.get(path);
  if (known) return known;
  const picture = pictures.get(path);
  if (!picture) return null;
  const url = URL.createObjectURL(new Blob([picture], { type: 'image/webp' }));
  urls.set(path, url);
  return url;
}

/** Address of the picture at `path` (`SrdImage.path`) */
export function useSrdPicture(kind: PictureKind | null, path: string | null | undefined): string | null {
  useSrdPictures(kind);
  return useSyncExternalStore(subscribe, () => urlOf(path), () => null);
}
