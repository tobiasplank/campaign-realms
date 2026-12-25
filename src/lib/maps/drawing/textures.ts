/**
 * Loads the pictures of the materials while a drawing is open (plan
 * 20261224_plan_map_drawing.md, section 7): the size the screen needs, and
 * until it is there the best one that is.
 */
import { edgeFor, MATERIAL_EDGES, materialPicture } from './materials';
import type { Texture, TextureOf } from './paint';

const CLOUDS = { name: 'clouds', edge: 512, address: '/maps/materials/clouds.webp' } as const;

export function openTextures(onArrived: () => void, onProblem: () => void): { get: TextureOf; close: () => void } {
  /** Null while it is on its way or when it could not be loaded */
  const pictures = new Map<string, Texture | null>();
  let open = true;
  const load = (address: string, edge: number) => {
    if (pictures.has(address)) return;
    pictures.set(address, null);
    const image = Object.assign(new Image(), { src: address });
    image.decode().then(
      () => {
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
      if (name === CLOUDS.name) {
        load(CLOUDS.address, CLOUDS.edge);
        return pictures.get(CLOUDS.address) ?? null;
      }
      const wanted = edgeFor(pixels);
      load(materialPicture(name, wanted), wanted);
      const all = MATERIAL_EDGES.map((edge) => pictures.get(materialPicture(name, edge)) ?? null);
      const from = MATERIAL_EDGES.indexOf(wanted);
      return all.slice(from).find((picture) => picture !== null) ?? all.slice(0, from).reverse().find((picture) => picture !== null) ?? null;
    },
    close: () => {
      open = false;
      pictures.clear();
    },
  };
}
