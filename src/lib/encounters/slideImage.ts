/**
 * An encrypted picture of an encounter: slides of the presentation (phase E3)
 * and factions (plan 20261221_plan_next_stage/05_pursuits_and_factions.md,
 * phase 1). Stored like wiki images; the key travels with the reference.
 */
import { isObject } from '../validate';

/** An encrypted image in the secure bucket, as wiki images store it */
export interface SlideImage {
  path: string;
  /** Base64 AES key of the file */
  key: string;
  width: number;
  height: number;
}

const IMAGE_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.bin$/;
const IMAGE_KEY = /^[A-Za-z0-9+/]{43}=$/;
const isEdge = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0 && (value as number) <= 10_000;

export function parseSlideImage(value: unknown): SlideImage | null {
  if (!isObject(value)) return null;
  const { path, key, width, height, ...rest } = value;
  if (Object.keys(rest).length > 0 || typeof path !== 'string' || !IMAGE_PATH.test(path) || typeof key !== 'string' || !IMAGE_KEY.test(key)) return null;
  return isEdge(width) && isEdge(height) ? { path, key, width, height } : null;
}
