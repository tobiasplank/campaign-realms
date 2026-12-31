/**
 * The seal our own mails bring along, in the wax of the reader's theme
 * (colors.ts). Server only. A mail never waits for its picture in vain: where
 * drawing fails, it carries the default theme's (seal.generated.ts).
 */
import sharp from 'sharp';
import { logApiError } from '../api/errors';
import { sealTones } from '../brand/colors';
import { SEAL, SEAL_VIEW_BOX, sealBody } from '../brand/seal';
import { MAIL_SEAL_EDGE } from './seal';
import { MAIL_SEAL } from './seal.generated';

/** Three times the size it shows at, for sharp screens */
const EDGE = 3 * MAIL_SEAL_EDGE;
/** Own colors make any number of seals; a few are kept */
const KEPT_MAX = 32;
const kept = new Map<string, string>();

/** The picture as base64 */
export async function sealPicture(wax: string): Promise<string> {
  const known = kept.get(wax);
  if (known) return known;
  try {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${SEAL_VIEW_BOX}">${sealBody(SEAL, sealTones(wax))}</svg>`;
    const picture = (await sharp(Buffer.from(svg), { density: (72 * EDGE) / 100 }).resize(EDGE, EDGE).png({ compressionLevel: 9 }).toBuffer()).toString('base64');
    if (kept.size >= KEPT_MAX) kept.clear();
    kept.set(wax, picture);
    return picture;
  } catch (err) {
    logApiError('mail', 'Drawing the seal failed', err);
    return MAIL_SEAL;
  }
}
