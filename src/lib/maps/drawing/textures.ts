/**
 * Loads the pictures of materials and objects while a drawing is open (plan
 * 20261224_plan_map_drawing.md, section 7): the size the screen needs, and
 * until it is there the best one that is.
 */
import { LETTERS, loadLetters } from './letters';
import { edgeFor, picturesOf } from './objects';
import type { Texture, TextureOf } from './paint';

export function openTextures(onArrived: () => void, onProblem: () => void): { get: TextureOf; close: () => void } {
  /** Null while it is on its way or when it could not be loaded */
  const pictures = new Map<string, Texture | null>();
  let open = true;
  const load = (address: string, edge: number) => {
    if (pictures.has(address)) return;
    pictures.set(address, null);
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
        onArrived();
      },
      () => {
        if (!open) return;
        console.error('[maps] Loading a material failed');
        onProblem();
      },
    );
  };
  return {
    get: (name, pixels) => {
      const source = picturesOf(name);
      if (!source) return null;
      const wanted = edgeFor(source.edges, pixels);
      load(source.address(wanted), wanted);
      const all = source.edges.map((edge) => pictures.get(source.address(edge)) ?? null);
      const from = source.edges.indexOf(wanted);
      return all.slice(from).find((picture) => picture !== null) ?? all.slice(0, from).reverse().find((picture) => picture !== null) ?? null;
    },
    close: () => {
      open = false;
      pictures.clear();
    },
  };
}
