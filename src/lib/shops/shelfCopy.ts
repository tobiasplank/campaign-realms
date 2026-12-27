/**
 * What customers read of a paper without a seal before they buy it (plan
 * 20261221_plan_next_stage/07): a copy of its writing for exactly those who
 * see the shop, content of kind 'shop_paper' under the paper's id on the
 * shelf. Hidden passages, DM notes and the document's own id and picture file
 * stay out; its picture stands in a second row. Pure: storing and loading is
 * in shelfCopies.ts.
 */
import { parseDocument, parseDocumentText, type DocumentPayload, type DocumentTextPayload } from '../documents/document';
import { hasOnly, isObject, isUuid } from '../validate';

export interface ShelfCopyText {
  v: 1;
  outside: DocumentPayload;
  /** Never with an image: that would name the document's file and its key */
  inside: DocumentTextPayload;
  /** The row with its picture */
  picture?: { id: string; ink: boolean };
}

export interface ShelfCopyPicture {
  v: 1;
  /** WebP in base64 */
  data: string;
}

/** With text around it, a picture still fits the largest size of a row */
export const PICTURE_BYTES_MAX = 180_000;
const DATA_MAX = Math.ceil(PICTURE_BYTES_MAX / 3) * 4;

export function parseShelfCopy(value: unknown): ShelfCopyText | ShelfCopyPicture | null {
  if (!isObject(value) || value.v !== 1) return null;
  if (hasOnly(value, ['v', 'data'])) return typeof value.data === 'string' && value.data.length > 0 && value.data.length <= DATA_MAX && /^[A-Za-z0-9+/]+={0,2}$/.test(value.data) ? { v: 1, data: value.data } : null;
  if (!hasOnly(value, ['v', 'outside', 'inside', 'picture'])) return null;
  const outside = parseDocument(value.outside);
  const inside = parseDocumentText(value.inside);
  if (!outside || !inside || inside.image) return null;
  const { picture } = value;
  if (picture === undefined) return { v: 1, outside, inside };
  if (!isObject(picture) || !hasOnly(picture, ['id', 'ink']) || !isUuid(picture.id) || typeof picture.ink !== 'boolean') return null;
  return { v: 1, outside, inside, picture: { id: picture.id, ink: picture.ink } };
}

/** The writing as customers get it: under the id of the paper on the shelf, so it names no document */
export function shelfCopyOf(paperId: string, outside: DocumentPayload, inside: DocumentTextPayload, pictureId: string | null): ShelfCopyText {
  const { ai: _mark, ...cover } = outside;
  const { ai: _written, image, ...text } = inside;
  return { v: 1, outside: { ...cover, textId: paperId }, inside: { ...text, documentId: paperId }, ...(image && pictureId ? { picture: { id: pictureId, ink: image.ink } } : {}) };
}
