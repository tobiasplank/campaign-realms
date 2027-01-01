/**
 * Loads the pictures of materials and objects while a drawing is open (plan
 * 20261224_plan_map_drawing.md, section 7): the size the screen needs, and
 * until it is there the best one that is. What could not be loaded is tried
 * again when the line is back, and now and then in case the browser never
 * noticed that it was gone.
 */
import { LETTERS, loadLetters } from './letters';
import { edgeFor, picturesOf } from './objects';
import type { Texture, TextureOf } from './paint';

const RETRY_WAITS_MS = [5000, 15_000, 60_000] as const;

/** `onProblem`: whether something that was asked for could not be loaded; false once all of it is there */
export function openTextures(onArrived: () => void, onProblem: (missing: boolean) => void): { get: TextureOf; close: () => void } {
  /** Null while it is on its way or when it could not be loaded */
  const pictures = new Map<string, Texture | null>();
  /** Could not be loaded, with their size; true while one is tried again */
  const missing = new Map<string, { edge: number; trying: boolean }>();
  let open = true;
  let tries = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const load = (address: string, edge: number) => {
    const picture = async () => {
      if (address === LETTERS.address) {
        await loadLetters();
        return new OffscreenCanvas(1, 1);
      }
      const image = Object.assign(new Image(), { src: address });
      await image.decode();
      return image;
    };
    picture().then(
      (image) => {
        if (!open) return;
        pictures.set(address, { image, edge });
        if (missing.delete(address) && missing.size === 0) {
          tries = 0;
          clearTimeout(retry);
          retry = undefined;
          onProblem(false);
        }
        onArrived();
      },
      () => {
        if (!open) return;
        console.error('[maps] Loading a material failed');
        missing.set(address, { edge, trying: false });
        onProblem(true);
        retry ??= setTimeout(again, RETRY_WAITS_MS[Math.min(tries++, RETRY_WAITS_MS.length - 1)]);
      },
    );
  };
  function again(): void {
    clearTimeout(retry);
    retry = undefined;
    for (const [address, one] of missing) {
      if (one.trying) continue;
      one.trying = true;
      load(address, one.edge);
    }
  }
  window.addEventListener('online', again);
  return {
    get: (name, pixels) => {
      const source = picturesOf(name);
      if (!source) return null;
      const wanted = edgeFor(source.edges, pixels);
      const address = source.address(wanted);
      if (!pictures.has(address)) {
        pictures.set(address, null);
        load(address, wanted);
      }
      const all = source.edges.map((edge) => pictures.get(source.address(edge)) ?? null);
      const from = source.edges.indexOf(wanted);
      return all.slice(from).find((picture) => picture !== null) ?? all.slice(0, from).reverse().find((picture) => picture !== null) ?? null;
    },
    close: () => {
      open = false;
      window.removeEventListener('online', again);
      clearTimeout(retry);
      pictures.clear();
      missing.clear();
    },
  };
}
