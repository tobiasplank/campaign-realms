/**
 * Storing the files of a scene's picture (plan 07b, section 4): scaled in the
 * browser, a small one beside it for lists, each locked with a key of its own.
 * They count into the campaign's pictures like those of the codex.
 */
import { deleteWikiImage } from '../wiki/images';
import { toWebp, uploadScaledImage, type ScaledImage } from '../wiki/imageUpload';
import { PICTURE_LIMITS, type SceneSight } from './piece';

/** Tried in this order until the file is small enough; the last ones are for drawings full of detail */
const STEPS = [
  { edge: PICTURE_LIMITS.edge, quality: 0.82 },
  { edge: PICTURE_LIMITS.edge, quality: 0.72 },
  { edge: 1600, quality: 0.75 },
  { edge: 1600, quality: 0.6 },
] as const;

/** The picture at the best quality that stays small, or the smallest there is */
export async function scaledPicture(file: Blob, scale: (file: Blob, edge: number, quality: number) => Promise<ScaledImage> = toWebp): Promise<ScaledImage> {
  let best: ScaledImage | null = null;
  for (const { edge, quality } of STEPS) {
    const next = await scale(file, edge, quality);
    if (!best || next.blob.size < best.blob.size) best = next;
    if (best.blob.size <= PICTURE_LIMITS.goodBytes) break;
  }
  if (!best) throw new Error('nothing scaled');
  return best;
}

export async function uploadPicture(campaignId: string, file: Blob): Promise<Pick<SceneSight, 'image' | 'preview'>> {
  const [large, small] = [await scaledPicture(file), await toWebp(file, PICTURE_LIMITS.previewEdge)];
  const image = await uploadScaledImage(campaignId, large);
  try {
    return { image, preview: await uploadScaledImage(campaignId, small) };
  } catch (err) {
    await deleteWikiImage(image.path);
    throw err;
  }
}

export async function deletePictureFiles({ image, preview }: Pick<SceneSight, 'image' | 'preview'>): Promise<void> {
  await Promise.all([deleteWikiImage(image.path), deleteWikiImage(preview.path)]);
}
