/**
 * What a chosen picture is, read from its first bytes (plan 09, phase 2):
 * type and size are known before the browser unpacks it, so a picture that
 * would fill the device's memory is refused instead of closing the page.
 */
import type { MapSize } from './tiles';

export const MAP_PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type MapPictureType = (typeof MAP_PICTURE_TYPES)[number];

export interface PictureHead extends MapSize {
  type: MapPictureType;
}

/** Enough for the long profiles and previews some cameras and programs put first */
export const HEAD_BYTES = 4 * 1024 * 1024;

const word = (bytes: Uint8Array, at: number, text: string): boolean => [...text].every((char, index) => bytes[at + index] === char.charCodeAt(0));
const headOf = (type: MapPictureType, width: number, height: number): PictureHead | null => (width > 0 && height > 0 ? { type, width, height } : null);

function jpegHead(view: DataView): PictureHead | null {
  let at = 2;
  while (at + 9 <= view.byteLength) {
    if (view.getUint8(at) !== 0xff) return null;
    const marker = view.getUint8(at + 1);
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    // Start of frame, all variants; C4, C8 and CC are tables
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return headOf('image/jpeg', view.getUint16(at + 7), view.getUint16(at + 5));
    // The picture's data begins without a frame before it
    if (marker === 0xda || marker === 0xd9) return null;
    const length = view.getUint16(at + 2);
    if (length < 2) return null;
    at += 2 + length;
  }
  return null;
}

function webpHead(bytes: Uint8Array, view: DataView): PictureHead | null {
  if (bytes.length < 30) return null;
  if (word(bytes, 12, 'VP8X')) return headOf('image/webp', (view.getUint32(24, true) & 0xffffff) + 1, (view.getUint32(26, true) >>> 8) + 1);
  if (word(bytes, 12, 'VP8L') && bytes[20] === 0x2f) {
    const bits = view.getUint32(21, true);
    return headOf('image/webp', (bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  if (word(bytes, 12, 'VP8 ') && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
    return headOf('image/webp', view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff);
  }
  return null;
}

/** Type and size, or null when it is none of the three types or damaged */
export function readPictureHead(bytes: Uint8Array): PictureHead | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length >= 24 && bytes[0] === 0x89 && word(bytes, 1, 'PNG\r\n\x1a\n') && word(bytes, 12, 'IHDR')) return headOf('image/png', view.getUint32(16), view.getUint32(20));
  if (bytes.length >= 12 && word(bytes, 0, 'RIFF') && word(bytes, 8, 'WEBP')) return webpHead(bytes, view);
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) return jpegHead(view);
  return null;
}
