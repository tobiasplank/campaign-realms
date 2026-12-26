/**
 * Paints and locks the finished picture of a drawing beside the page (plan
 * 20261224_plan_map_drawing.md, section 4, [ARCH-8]). One worker holds one
 * picture, as cut.worker.ts does for uploaded ones.
 */
import { answerCalls } from '../../crypto/workerCalls';
import { isInt, objectWith } from '../../validate';
import type { Cutter } from '../cut';
import { CELLS_MAX, isAsset, parsePart, type DrawingPart } from './parts';
import type { DrawnScene } from './paint';
import { openPictureCutter } from './picture';

let cutter: Cutter | null = null;

function sceneOf(value: unknown): DrawnScene | null {
  const raw = objectWith(value, ['width', 'height', 'base', 'parts']);
  if (!raw || !isInt(raw.width, 1, CELLS_MAX) || !isInt(raw.height, 1, CELLS_MAX) || !isAsset(raw.base) || !Array.isArray(raw.parts)) return null;
  const parts = raw.parts.map(parsePart).filter((part): part is DrawingPart => part !== null);
  return parts.length === raw.parts.length ? { width: raw.width, height: raw.height, base: raw.base, parts } : null;
}

answerCalls(async (body) => {
  const input = objectWith(body, ['scene', 'pixels', 'key', 'file']);
  const scene = input && sceneOf(input.scene);
  if (scene && isInt(input.pixels, 1, 1024) && input.key instanceof Uint8Array) {
    cutter?.close();
    cutter = openPictureCutter(scene, input.pixels, input.key);
    return cutter.size;
  }
  if (cutter && isInt(input?.file, 0, 10_000)) return cutter.file(input.file);
  throw new Error('unknown picture call');
});
