/**
 * Creating and deleting whole maps (plan 09, phase 2): the picture's files and
 * the encrypted payload that names them. Every file carries the id of its map
 * from the upload on, so the database deletes files with their map and finds
 * those whose map was never saved. A new map is seen by DM roles only until
 * one of them shows it.
 */
import type { CampaignKeys } from '../campaign/keys';
import { ContentRequestError, ContentSaveError, deleteCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { uuidV7 } from '../crypto/campaignContent';
import type { Identity } from '../crypto/identity';
import { deleteMapFiles } from './client';
import { MAP_CONTENT } from './kinds';
import type { MapPayload } from './map';
import { deleteSecretOf } from './marksStore';
import { MapUploadError, uploadMapPicture, type MapUploadOptions } from './upload';

/** The nightly check deletes files without a map after a day (private.reconcile_media); half of it is left for saving */
const UPLOAD_ENDS_AFTER_MS = 12 * 60 * 60 * 1000;

export interface NewMap {
  campaignId: string;
  title: string;
  folder: string;
  picture: Blob;
}

/** True when nothing was stored for certain; without an answer the map may exist and needs its files */
const surelyNotStored = (err: unknown): boolean => err instanceof ContentSaveError || (err instanceof ContentRequestError && err.status >= 400 && err.status < 500);

export async function createMap({ campaignId, title, folder, picture }: NewMap, keys: CampaignKeys, identity: Identity, options?: MapUploadOptions): Promise<{ map: MapPayload; handle: ContentHandle }> {
  const started = Date.now();
  const id = uuidV7();
  const stored = await uploadMapPicture({ campaignId, mapId: id }, picture, options);
  const takeBack = () => deleteMapFiles(campaignId, stored.files.map((file) => file.path)).catch(() => undefined);
  // A device that slept for a day: its first files may be gone by now
  if (Date.now() - started > UPLOAD_ENDS_AFTER_MS) {
    await takeBack();
    throw new MapUploadError('failed');
  }
  const map: MapPayload = { v: 1, title, folder, placeId: null, picture: stored, grid: null, cell: null, north: 0, links: [] };
  try {
    return { map, handle: await saveCampaignContent(MAP_CONTENT, { campaignId, kind: 'map', visibility: 'gm', payload: map, id }, keys, identity) };
  } catch (err) {
    if (surelyNotStored(err)) await takeBack();
    throw err;
  }
}

/** The database takes the files along; the DM part goes last, so a map never loses its marks */
export async function deleteMap(campaignId: string, mapId: string): Promise<void> {
  await deleteCampaignContent(campaignId, mapId);
  await deleteSecretOf(campaignId, mapId);
}
