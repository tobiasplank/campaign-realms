/**
 * Creating and deleting whole maps (plan 09, phase 2): the picture's files and
 * the encrypted payload that names them. Every file carries the id of its map
 * from the upload on, so the database deletes files with their map and finds
 * those whose map was never saved. A new map is seen by DM roles only until
 * one of them shows it.
 */
import type { CampaignKeys } from '../campaign/keys';
import { deleteCampaignContent, requestContentOutline, saveCampaignContent, surelyNotStored, type ContentHandle } from '../campaignContent/client';
import { uuidV7 } from '../crypto/campaignContent';
import type { Identity } from '../crypto/identity';
import { deleteMapFiles } from './client';
import { MAP_CONTENT } from './kinds';
import type { MapPayload } from './map';
import { deleteSecrets, knownFrom, saveMarks, type OpenMap } from './marksStore';
import { NO_ROADS, roadsField, splitRoads, type MapRoads } from './network/roads';
import { MapUploadError, uploadMapPicture, type MapSource, type MapUploadOptions } from './upload';

/** After a day files no map names are deleted: by the nightly check (private.reconcile_media) and by other browsers (drawing/leftovers.ts). Half of it is left for saving. */
const UPLOAD_ENDS_AFTER_MS = 12 * 60 * 60 * 1000;

/** Asked right before a map that names uploaded files is stored: on a device that slept in between, the first files may be gone by now */
export const uploadTooOld = (started: number): boolean => Date.now() - started > UPLOAD_ENDS_AFTER_MS;

export interface NewMap {
  campaignId: string;
  /** Chosen by the caller when it has to find the map without an answer; otherwise a new one */
  id?: string;
  title: string;
  folder: string;
  /** Place of the world register the map shows */
  placeId: string | null;
  picture: MapSource;
  /** A drawing knows them */
  grid?: MapPayload['grid'];
  cell?: MapPayload['cell'];
  /** Nobody plans journeys on it, as its drawing says */
  noTravel?: boolean;
}

/** `placed` is false when the map was stored without its place, which can be chosen again */
export async function createMap({ campaignId, id = uuidV7(), title, folder, placeId, picture, grid = null, cell = null, noTravel = false }: NewMap, keys: CampaignKeys, identity: Identity, options?: MapUploadOptions): Promise<{ map: MapPayload; handle: ContentHandle; placed: boolean }> {
  const started = Date.now();
  const stored = await uploadMapPicture({ campaignId, mapId: id }, picture, options);
  const takeBack = () => deleteMapFiles(campaignId, stored.files.map((file) => file.path)).catch(() => undefined);
  if (uploadTooOld(started)) {
    await takeBack();
    throw new MapUploadError('failed');
  }
  const roads: MapRoads = { ...NO_ROADS, ...(noTravel ? { off: true as const } : {}) };
  const map: MapPayload = { v: 1, title, folder, placeId: null, picture: stored, grid, cell, north: 0, links: [], ...roadsField(splitRoads(roads).open) };
  let handle: ContentHandle;
  try {
    handle = await saveCampaignContent(MAP_CONTENT, { campaignId, kind: 'map', visibility: 'gm', payload: map, id }, keys, identity);
  } catch (err) {
    if (surelyNotStored(err)) await takeBack();
    throw err;
  }
  if (placeId === null) return { map, handle, placed: true };
  // Apart from the map, because a place players must not know goes into the DM part
  try {
    const known = knownFrom(await requestContentOutline(campaignId));
    const open = { id, map: { payload: map, handle, rekeyRequired: false, savedAt: new Date().toISOString() }, secret: null, secretIds: [] };
    await saveMarks(campaignId, open, { placeId, places: [], links: [], roads }, known, keys, identity);
    return { map, handle, placed: true };
  } catch (err) {
    console.error('[maps] Storing the place of a new map failed:', err instanceof Error ? err.name : 'unknown');
    return { map, handle, placed: false };
  }
}

/** The database takes the files along; the DM part goes last, so a map never loses its marks */
export async function deleteMap(campaignId: string, { id, secretIds }: Pick<OpenMap, 'id' | 'secretIds'>): Promise<void> {
  await deleteCampaignContent(campaignId, id);
  await deleteSecrets(campaignId, secretIds);
}
