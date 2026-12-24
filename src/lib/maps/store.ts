/**
 * Creating and deleting whole maps (plan 09, phase 2): the picture's files
 * and the encrypted payload that names them. A new map is seen by DM roles
 * only until one of them shows it.
 */
import type { CampaignKeys } from '../campaign/keys';
import { ContentRequestError, ContentSaveError, deleteCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import type { Identity } from '../crypto/identity';
import { deleteMapFiles } from './client';
import { MAP_CONTENT } from './kinds';
import type { MapPayload } from './map';
import { uploadMapPicture, type MapUploadOptions } from './upload';

export interface NewMap {
  campaignId: string;
  title: string;
  folder: string;
  picture: Blob;
}

/** True when nothing was stored for certain; without an answer the map may exist and needs its files */
const surelyNotStored = (err: unknown): boolean => err instanceof ContentSaveError || (err instanceof ContentRequestError && err.status >= 400 && err.status < 500);

export async function createMap({ campaignId, title, folder, picture }: NewMap, keys: CampaignKeys, identity: Identity, options?: MapUploadOptions): Promise<{ map: MapPayload; handle: ContentHandle }> {
  const map: MapPayload = { v: 1, title, folder, placeId: null, picture: await uploadMapPicture(campaignId, picture, options), grid: null, cell: null, north: 0, links: [] };
  try {
    return { map, handle: await saveCampaignContent(MAP_CONTENT, { campaignId, kind: 'map', visibility: 'gm', payload: map }, keys, identity) };
  } catch (err) {
    if (surelyNotStored(err)) await deleteMapFiles(campaignId, map.picture.files.map((file) => file.path)).catch(() => undefined);
    throw err;
  }
}

/** The map first: files without a map only take room, a map without files would be broken */
export async function deleteMap(campaignId: string, mapId: string, map: MapPayload): Promise<void> {
  await deleteCampaignContent(campaignId, mapId);
  await deleteMapFiles(campaignId, map.picture.files.map((file) => file.path));
}
