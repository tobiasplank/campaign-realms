/**
 * Creating, deleting and tidying up whole maps (plan 09, phase 2): the picture's files
 * and the encrypted payload that names them. A new map is seen by DM roles
 * only until one of them shows it.
 */
import type { CampaignKeys } from '../campaign/keys';
import {
  ContentRequestError,
  ContentSaveError,
  deleteCampaignContent,
  fetchCampaignContent,
  openCampaignContent,
  requestContentOutline,
  saveCampaignContent,
  type ContentHandle,
} from '../campaignContent/client';
import type { Identity } from '../crypto/identity';
import { deleteMapFiles, fetchMapStorage } from './client';
import { LEFTOVER_AFTER_MS, leftoverFiles } from './files';
import { MAP_CONTENT } from './kinds';
import type { MapPayload } from './map';
import { MapUploadError, uploadMapPicture, type MapUploadOptions } from './upload';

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
  const stored = await uploadMapPicture(campaignId, picture, options);
  // A device that slept for a day: its first files may count as left over by now
  if (Date.now() - started > LEFTOVER_AFTER_MS / 2) {
    await deleteMapFiles(campaignId, stored.files.map((file) => file.path)).catch(() => undefined);
    throw new MapUploadError('failed');
  }
  const map: MapPayload = { v: 1, title, folder, placeId: null, picture: stored, grid: null, cell: null, north: 0, links: [] };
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

/**
 * Deletes what broken off uploads left behind and answers how many files that
 * were. The files are listed before the maps, so a map saved meanwhile is seen,
 * and nothing is deleted while one map of the campaign can't be read.
 */
export async function tidyMapFiles(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<number> {
  const { files, now } = await fetchMapStorage(campaignId);
  const time = Date.parse(now);
  // Most campaigns end here, without loading a map
  if (leftoverFiles(files, [], time).length === 0) return 0;
  const records = await fetchCampaignContent(campaignId, ['map']);
  const loaded = new Set(records.map((record) => record.id));
  const outline = await requestContentOutline(campaignId);
  if (outline.some((row) => row.kind === 'map' && !loaded.has(row.id))) return 0;
  const maps = await Promise.all(
    records.map(async (record) => {
      const opened = await openCampaignContent(MAP_CONTENT, record, keys, identity);
      return opened.ok ? opened.value.payload : null;
    }),
  );
  const left = leftoverFiles(files, maps, time);
  await deleteMapFiles(campaignId, left);
  return left.length;
}
