/**
 * The finished picture of a drawing (plan 20261224_plan_map_drawing.md,
 * section 4): painted straight into locked map tiles, so no canvas is larger
 * than one tile with its rim. Runs in the worker (`picture.worker.ts`) and,
 * where none starts, on the page. What players must not see is left out
 * before the parts come here (`pictureParts`).
 */
import { cutterOf, type Cutter } from '../cut';
import { tileArea } from '../tiles';
import { LETTERS, loadLetters } from './letters';
import { edgeFor, picturesOf } from './objects';
import { paintDrawing, REACH, type DrawnScene, type Texture } from './paint';

async function loadTexture(address: string, edge: number): Promise<Texture> {
  if (address === LETTERS.address) {
    await loadLetters();
    return { image: new OffscreenCanvas(1, 1), edge };
  }
  // eslint-disable-next-line no-restricted-syntax -- a picture of our own files, not the API; a worker has no Image
  const answer = await fetch(address);
  if (!answer.ok) throw new Error('material missing');
  return { image: await createImageBitmap(await answer.blob()), edge };
}

/** `pixels`: of one cell in the full size. A material that can't be loaded ends it: players never get half a picture. */
export function openPictureCutter(scene: DrawnScene, pixels: number, mapKey: Uint8Array, load = loadTexture): Cutter {
  const size = { width: scene.width * pixels, height: scene.height * pixels };
  const textures = new Map<string, Texture>();
  const work = new OffscreenCanvas(1, 1);
  return cutterOf(
    size,
    mapKey,
    async (sheet, tile) => {
      const area = tileArea(size, tile);
      const scale = pixels / 2 ** tile.level;
      const rim = Math.ceil(REACH * scale);
      Object.assign(work, { width: sheet.canvas.width + 2 * rim, height: sheet.canvas.height + 2 * rim });
      const context = work.getContext('2d');
      if (!context) throw new Error('canvas unavailable');
      for (;;) {
        const missing = new Map<string, number>();
        context.reset();
        paintDrawing(context, scene, { x: area.x / pixels - rim / scale, y: area.y / pixels - rim / scale, scale }, (name, width) => {
          const source = picturesOf(name);
          if (!source) return null;
          const edge = edgeFor(source.edges, width);
          const address = source.address(edge);
          const texture = textures.get(address);
          if (!texture) missing.set(address, edge);
          return texture ?? null;
        });
        if (missing.size === 0) break;
        for (const [address, texture] of await Promise.all([...missing].map(async ([address, edge]) => [address, await load(address, edge)] as const))) textures.set(address, texture);
      }
      sheet.drawImage(work, -rim, -rim);
    },
    () => {
      for (const { image } of textures.values()) if ('close' in image) image.close();
      textures.clear();
    },
  );
}
