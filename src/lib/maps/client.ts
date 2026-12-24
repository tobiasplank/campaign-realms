/**
 * The campaign's stored map files in the browser (plan 09, phase 2): the
 * list with the room left, and deleting. DM roles only; the server checks.
 */
import { fetchWire } from '../api/client';
import { arr, int, looseObject, obj, str } from '../api/wire';
import type { StoredMapFile } from './files';

export class MapFilesError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const toError = (status: number, message: string | undefined) => new MapFilesError(status, message ?? '');
const urlOf = (campaignId: string) => `/api/campaigns/${campaignId}/map-files`;

export interface MapStorage {
  used: number;
  limit: number;
  /** The server's time; a device's clock may be wrong by days */
  now: string;
  files: StoredMapFile[];
}

const parseStorage = looseObject({ used: int, limit: int, now: str, files: arr(obj({ path: str, bytes: int, storedAt: str })) });

export const fetchMapStorage = (campaignId: string): Promise<MapStorage> => fetchWire(urlOf(campaignId), undefined, parseStorage, toError, { requireSuccess: true });

/** Files one request deletes; the largest map has fewer */
export const MAP_FILES_PER_REQUEST = 100;

export async function deleteMapFiles(campaignId: string, paths: readonly string[]): Promise<void> {
  for (let start = 0; start < paths.length; start += MAP_FILES_PER_REQUEST) {
    await fetchWire(urlOf(campaignId), { method: 'DELETE', body: JSON.stringify({ paths: paths.slice(start, start + MAP_FILES_PER_REQUEST) }) }, looseObject({}), toError, { requireSuccess: true });
  }
}
