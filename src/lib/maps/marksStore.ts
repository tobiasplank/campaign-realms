/**
 * Maps with their places and links in the browser (plan 09, building plan
 * 2): loading both parts, storing marks and following places and maps whose
 * audience changed (`AudienceAutomat`). Without the upload, so that pages
 * which only follow changes stay small.
 */
import type { CampaignKeys } from '../campaign/keys';
import {
  ContentRequestError,
  deleteCampaignContent,
  fetchCampaignContent,
  fetchContentOutline,
  openCampaignContent,
  requestContentOutline,
  saveCampaignContent,
  type ContentHandle,
  type ContentOutline,
} from '../campaignContent/client';
import { saveWithRetry } from '../campaignContent/library';
import type { Identity } from '../crypto/identity';
import { MAP_CONTENT } from './kinds';
import type { MapPayload, MapSecretPayload } from './map';
import { markSteps, mergeMarks, splitMarks, type Known, type KnownTargets, type MapMarks } from './marks';

interface Stored<T> {
  payload: T;
  handle: ContentHandle;
  rekeyRequired: boolean;
}

export interface OpenMap {
  id: string;
  map: Stored<MapPayload>;
  /** The part of DM roles; null for players and for maps that never had a hidden mark */
  secret: Stored<MapSecretPayload> | null;
}

/**
 * Id of the DM part of a map. It follows from the map's id, so the browsers of
 * two DM roles that hide the first place at the same time write the same row,
 * and the database refuses the second one instead of keeping two.
 */
export async function secretIdOf(mapId: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`map_secret:${mapId}`))).slice(0, 16);
  // UUID version 8: made by the application
  hash[6] = (hash[6] & 0x0f) | 0x80;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

/** `complete` is false when a row could not be opened: then a missing DM part proves nothing, and no marks may be moved */
export async function loadMaps(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<{ maps: OpenMap[]; complete: boolean }> {
  const records = await fetchCampaignContent(campaignId, ['map', 'map_secret']);
  const opened = await Promise.all(records.map(async (record) => ({ record, result: await openCampaignContent(MAP_CONTENT, record, keys, identity) })));
  const maps: OpenMap[] = [];
  const secrets = new Map<string, Stored<MapSecretPayload>>();
  let complete = true;
  for (const { record, result } of opened) {
    if (!result.ok) complete = false;
    else {
      const { value, handle } = result;
      const { rekeyRequired } = record;
      if (value.kind === 'map') maps.push({ id: record.id, map: { payload: value.payload, handle, rekeyRequired }, secret: null });
      else secrets.set(record.id, { payload: value.payload, handle, rekeyRequired });
    }
  }
  const withSecrets = maps.map(async (open) => {
    const secret = secrets.get(await secretIdOf(open.id));
    return { ...open, secret: secret?.payload.mapId === open.id ? secret : null };
  });
  return { maps: await Promise.all(withSecrets), complete };
}

/** What players know, from the outline a DM role reads. Content for some players only counts as hidden. */
export function knownFrom(outline: readonly ContentOutline[]): KnownTargets {
  const rows = new Map(outline.map((row) => [row.id, row]));
  const of = (kind: ContentOutline['kind']) => (id: string): Known => {
    const row = rows.get(id);
    return row?.kind !== kind ? 'gone' : row.visibility === 'party' ? 'shared' : 'hidden';
  };
  return { place: of('world'), map: of('map') };
}

/** All marks of a map as DM roles see them */
export const marksOf = (open: OpenMap): MapMarks => mergeMarks(open.map.payload, open.secret?.payload ?? null);

const stepsFor = (open: OpenMap, marks: MapMarks, known: KnownTargets) =>
  markSteps(open.id, { map: open.map.payload, secret: open.secret?.payload ?? null }, splitMarks(marks, open.map.payload, known, () => crypto.randomUUID()));

/** Stores the marks of a map, each in the part it belongs to; true when something changed */
export async function saveMarks(campaignId: string, open: OpenMap, marks: MapMarks, known: KnownTargets, keys: CampaignKeys, identity: Identity): Promise<boolean> {
  const steps = stepsFor(open, marks, known);
  const { handle: map, rekeyRequired } = open.map;
  let secret = open.secret?.handle ?? null;
  let rekeySecret = open.secret?.rekeyRequired ?? false;
  for (const step of steps) {
    if ('map' in step) {
      // A new key for chosen players needs their list, so that waits for the next change of the audience
      const rekey = rekeyRequired && map.visibility !== 'selected';
      await saveWithRetry(() => saveCampaignContent(MAP_CONTENT, { campaignId, kind: 'map', visibility: map.visibility, payload: step.map, previous: map, rekey }, keys, identity));
    } else {
      const target = secret ? { previous: secret, rekey: rekeySecret } : { id: await secretIdOf(open.id) };
      secret = await saveWithRetry(() => saveCampaignContent(MAP_CONTENT, { campaignId, kind: 'map_secret', visibility: 'gm', payload: step.secret, ...target }, keys, identity));
      rekeySecret = false;
    }
  }
  return steps.length > 0;
}

const isStatus = (err: unknown, status: number) => err instanceof ContentRequestError && err.status === status;

/** Deletes the DM part of a map that is gone; someone else may have been faster */
export async function deleteSecretOf(campaignId: string, mapId: string): Promise<void> {
  await deleteCampaignContent(campaignId, await secretIdOf(mapId)).catch((err: unknown) => {
    if (!isStatus(err, 404)) throw err;
  });
}

/** DM parts whose map is gone, by the outline alone */
async function lostSecrets(outline: readonly ContentOutline[]): Promise<string[]> {
  const secrets = outline.filter((row) => row.kind === 'map_secret').map((row) => row.id);
  if (secrets.length === 0) return [];
  const wanted = new Set(await Promise.all(outline.filter((row) => row.kind === 'map').map((row) => secretIdOf(row.id))));
  return secrets.filter((id) => !wanted.has(id));
}

/**
 * Moves marks whose place or map was shown, hidden or deleted, and deletes DM
 * parts whose map is gone. Runs in every browser of a DM role; the outline
 * tells first whether there is a map at all.
 */
export async function reconcileMapMarks(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<number> {
  const outline = await fetchContentOutline(campaignId);
  if (!outline.some((row) => row.kind === 'map' || row.kind === 'map_secret')) return 0;
  const { maps, complete } = await loadMaps(campaignId, keys, identity);
  const known = knownFrom(outline);
  const moving = complete ? maps.filter((open) => stepsFor(open, marksOf(open), known).length > 0) : [];
  if (moving.length === 0 && (await lostSecrets(outline)).length === 0) return 0;

  // Marks and rows may be deleted now, so only the newest state counts
  const fresh = await requestContentOutline(campaignId);
  for (const id of await lostSecrets(fresh)) {
    await deleteCampaignContent(campaignId, id).catch((err: unknown) => {
      if (!isStatus(err, 404)) throw err;
    });
  }
  const now = knownFrom(fresh);
  let changed = 0;
  for (const open of moving) {
    try {
      if (await saveMarks(campaignId, open, marksOf(open), now, keys, identity)) changed += 1;
    } catch (err) {
      // Another DM role was faster; its change signal starts the next run
      if (!isStatus(err, 409)) throw err;
    }
  }
  return changed;
}
