/**
 * What customers read of a paper without a seal before they buy it (plan
 * 20261221_plan_next_stage/07): a copy of its writing for exactly those who
 * see the shop, content of kind 'shop_paper' under the paper's id on the
 * shelf. Hidden passages, DM notes and the document's own id and picture file
 * stay out, also that a passage without a veil is missing; its picture stands
 * in a second row. Pure: storing and loading is
 * in shelfCopies.ts.
 */
import { parseDocument, parseDocumentText, type DocumentPayload, type DocumentTextPayload } from '../documents/document';
import { keptHints, withoutHiddenPlaces } from '../textFragments/fragment';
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

/** A picture fits a row of 64 KiB (the next size is 256): writing on it stays readable, and 20 papers take little of the campaign's storage */
export const PICTURE_BYTES_MAX = 48_000;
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

/** The row with the picture of a paper: the next id, so a page knows which rows belong together without opening them */
export const pictureIdOf = (paperId: string): string => paperId.slice(0, -1) + ((parseInt(paperId.slice(-1), 16) + 1) % 16).toString(16);

/** The pages without the places of hidden passages; a page that held nothing else goes too */
function openPages({ pages, veils }: DocumentTextPayload): string[] {
  const open = pages.map((page) => ({ page: withoutHiddenPlaces(page, veils), was: page }));
  const kept = open.filter(({ page, was }) => page || !was).map(({ page }) => page);
  return kept.length > 0 ? kept : [''];
}

/** The writing as customers get it: under the id of the paper on the shelf, so it names no document */
export function shelfCopyOf(paperId: string, outside: DocumentPayload, inside: DocumentTextPayload): ShelfCopyText {
  const { ai: _mark, ...cover } = outside;
  const { ai: _written, image, veils: _hints, ...text } = inside;
  const pages = openPages(inside);
  const veils = keptHints(pages.join('\n'), inside.veils);
  return {
    v: 1,
    outside: { ...cover, textId: paperId },
    inside: { ...text, documentId: paperId, pages, ...(veils ? { veils } : {}) },
    ...(image ? { picture: { id: pictureIdOf(paperId), ink: image.ink } } : {}),
  };
}
