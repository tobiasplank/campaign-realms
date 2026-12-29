/**
 * The reference to an encrypted portrait (phase F8). A file of its own, so
 * fights and pictures read it without the parser of whole characters.
 */
import { parseImageCrop, type ImageCrop } from '../../images/crop.ts';
import { hasOnly, isObject } from '../../validate.ts';

/**
 * An encrypted portrait in the `character-portraits` bucket, its AES-256 key
 * (base64), the visible square (phase F8, fractions of the image) and the
 * visible upright part for the paper doll (3:4)
 */
export interface PortraitRef {
  path: string;
  key: string;
  crop?: ImageCrop;
  cropTall?: ImageCrop;
  /**
   * The file is a picture of the campaign (`campaign-assets-secure`, as in
   * articles and world entries), which several places show (plan
   * 20261229_plan_npc_like_characters.md, section 5); absent for a file of its own
   */
  shared?: true;
}

const PATH_MAX = 200;
const PORTRAIT_PATH = /^[a-z0-9-]+(\/[a-z0-9-]+)*\.bin$/;
/** 32 bytes in base64 */
const AES_KEY = /^[A-Za-z0-9+/]{43}=$/;

/** An encrypted portrait reference (card sections, encounter pictures); null when malformed */
export function parsePortraitRef(p: unknown): PortraitRef | null {
  if (!isObject(p) || !hasOnly(p, ['path', 'key', 'crop', 'cropTall', 'shared'])) return null;
  if (p.shared !== undefined && p.shared !== true) return null;
  const validPath = typeof p.path === 'string' && p.path.length <= PATH_MAX && PORTRAIT_PATH.test(p.path);
  if (!validPath || typeof p.key !== 'string' || !AES_KEY.test(p.key)) return null;
  const crop = p.crop === undefined ? null : parseImageCrop(p.crop);
  if (p.crop !== undefined && !crop) return null;
  const cropTall = p.cropTall === undefined ? null : parseImageCrop(p.cropTall);
  if (p.cropTall !== undefined && !cropTall) return null;
  return { path: p.path as string, key: p.key, ...(crop ? { crop } : {}), ...(cropTall ? { cropTall } : {}), ...(p.shared ? { shared: true } : {}) };
}
