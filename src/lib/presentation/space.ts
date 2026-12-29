/** What pictures take of the campaign's room, and which part of it lies among "Pictures" (plan 20261229_plan_picture_albums.md) */
import { fetchWire } from '../api/client';
import { int, looseObject, record } from '../api/wire';
import type { ScenePicturePayload } from './piece';

export interface PictureFiles {
  used: number;
  limit: number;
  /** Bytes of every stored file by its path */
  files: Record<string, number>;
}

const parseFiles = looseObject({ used: int, limit: int, files: record(int) });

export const fetchPictureFiles = (campaignId: string): Promise<PictureFiles> =>
  fetchWire(`/api/campaigns/${campaignId}/picture-files`, undefined, parseFiles, (status) => new Error(`picture files ${status}`), { requireSuccess: true });

/** Room the opened pictures take; everything else counts as other parts of the campaign */
export function shares({ used, files }: PictureFiles, pictures: readonly { payload: Pick<ScenePicturePayload, 'image' | 'preview'> }[]): { here: number; other: number } {
  const here = Math.min(
    used,
    pictures.reduce((sum, { payload }) => sum + (files[payload.image.path] ?? 0) + (files[payload.preview.path] ?? 0), 0),
  );
  return { here, other: used - here };
}
