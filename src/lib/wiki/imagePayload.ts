/**
 * What is stored of an encrypted picture (phase P4): its path, its key and
 * its size. Pure, so parsers that run in workers and on the server take it
 * without the upload code (images.ts).
 */
import { isObject } from '../validate';

export interface WikiImage {
  /** Object path in the secure bucket: `<uploader id>/<uuid>.bin` */
  path: string;
  /** Base64 AES key of the encrypted file */
  key: string;
  alt?: string;
  width: number;
  height: number;
}

export const WIKI_IMAGE_LIMITS = { alt: 200, edge: 1600, gallery: 48, bytes: 4 * 1024 * 1024 } as const;

const PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.bin$/;
const KEY = /^[A-Za-z0-9+/]{43}=$/;
const isSide = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0 && (value as number) <= 10_000;

export function parseWikiImage(value: unknown): WikiImage | null {
  if (!isObject(value) || !Object.keys(value).every((key) => ['path', 'key', 'alt', 'width', 'height'].includes(key))) return null;
  if (typeof value.path !== 'string' || !PATH.test(value.path) || typeof value.key !== 'string' || !KEY.test(value.key)) return null;
  if (!isSide(value.width) || !isSide(value.height)) return null;
  const image: WikiImage = { path: value.path, key: value.key, width: value.width, height: value.height };
  if (value.alt !== undefined) {
    if (typeof value.alt !== 'string' || value.alt.length > WIKI_IMAGE_LIMITS.alt) return null;
    if (value.alt.trim()) image.alt = value.alt;
  }
  return image;
}
