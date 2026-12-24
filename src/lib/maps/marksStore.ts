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
import type { CampaignContentVisibility } from '../../types/database.types';
import { MAP_CONTENT } from './kinds';
import type { MapPayload, MapSecretPayload } from './map';
import { markSteps, mergeMarks, splitMarks, tooManyMarks, type Known, type KnownTargets, type MapMarks } from './marks';

interface Stored<T> {
  payload: T;
  handle: ContentHandle;
  rekeyRequired: boolean;
}

export interface OpenMap {
  id: string;
  map: Stored<MapPayload>;
  /** The part of DM roles; null for players and for maps that never had a hidden mark, 'locked' when it can't be opened */
  secret: Stored<MapSecretPayload> | 'locked' | null;
}

/** A map that can't be opened */
export interface LockedMap {
  id: string;
  visibility: CampaignContentVisibility;
  savedAt: string;
}

export class MapMarksError extends Error {
  /** `too-many`: marks were added past the limit; `locked`: the DM part can't be opened, so nothing can be added to it */
  readonly problem: 'too-many' | 'locked';

  constructor(problem: MapMarksError['problem']) {
    super(problem);
    this.name = 'MapMarksError';
    this.problem = problem;
  }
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

/** All maps the caller may read. One that can't be opened never keeps the others from being read. */
export async function loadMaps(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<{ maps: OpenMap[]; locked: LockedMap[] }> {
  const records = await fetchCampaignContent(campaignId, ['map', 'map_secret']);
  const maps: OpenMap[] = [];
  const locked: LockedMap[] = [];
  const secrets = new Map<string, Stored<MapSecretPayload> | 'locked'>();
  await Promise.all(
    records.map(async (record) => {
      const result = await openCampaignContent(MAP_CONTENT, record, keys, identity).catch((err: unknown) => {
        console.error('[maps] Opening a map failed:', err instanceof Error ? err.name : 'unknown');
        return null;
      });
      const { id, kind, visibility, rekeyRequired, updatedAt } = record;
      if (!result?.ok) {
        if (kind === 'map') locked.push({ id, visibility, savedAt: updatedAt });
        else secrets.set(id, 'locked');
      } else if (result.value.kind === 'map') maps.push({ id, map: { payload: result.value.payload, handle: result.handle, rekeyRequired }, secret: null });
      else secrets.set(id, { payload: result.value.payload, handle: result.handle, rekeyRequired });
    }),
  );
  const withSecret = maps.map(async (open) => {
    const secret = secrets.get(await secretIdOf(open.id)) ?? null;
    // A part that names another map is not the one of this map
    return { ...open, secret: secret && secret !== 'locked' && secret.payload.mapId !== open.id ? ('locked' as const) : secret };
  });
  return { maps: await Promise.all(withSecret), locked };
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

const openSecret = ({ secret }: OpenMap) => (secret === 'locked' ? null : secret);

/** All marks of a map as DM roles see them */
export const marksOf = (open: OpenMap): MapMarks => mergeMarks(open.map.payload, openSecret(open)?.payload ?? null);

const stepsFor = (open: OpenMap, marks: MapMarks, known: KnownTargets) =>
  markSteps(open.id, { map: open.map.payload, secret: openSecret(open)?.payload ?? null }, splitMarks(marks, open.map.payload, known, () => crypto.randomUUID()));

/** Stores the marks of a map, each in the part it belongs to; true when something changed */
export async function saveMarks(campaignId: string, open: OpenMap, marks: MapMarks, known: KnownTargets, keys: CampaignKeys, identity: Identity): Promise<boolean> {
  if (tooManyMarks(marksOf(open), marks)) throw new MapMarksError('too-many');
  const steps = stepsFor(open, marks, known);
  // Without the DM part nobody knows what else it holds, so it is never written anew
  if (open.secret === 'locked' && steps.some((step) => 'secret' in step)) throw new MapMarksError('locked');
  const { handle: map, rekeyRequired } = open.map;
  const stored = openSecret(open);
  let secret = stored?.handle ?? null;
  let rekeySecret = stored?.rekeyRequired ?? false;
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

/** A map players see whose marks could not be brought in line: a hidden place may still stand on it */
export interface MapProblem {
  id: string;
  /** Null when the map itself can't be opened */
  title: string | null;
  savedAt: string | null;
}

/**
 * Moves marks whose place or map was shown, hidden or deleted, and deletes DM
 * parts whose map is gone. Runs in every browser of a DM role; the outline
 * tells first whether there is a map at all. Every map is followed on its own;
 * those that failed are named, so that the DM roles learn of them.
 */
export async function reconcileMapMarks(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<MapProblem[]> {
  const outline = await fetchContentOutline(campaignId);
  if (!outline.some((row) => row.kind === 'map' || row.kind === 'map_secret')) return [];
  const { maps, locked } = await loadMaps(campaignId, keys, identity);
  const problems: MapProblem[] = locked.filter((map) => map.visibility !== 'gm').map(({ id, savedAt }) => ({ id, title: null, savedAt }));
  const known = knownFrom(outline);
  const moving = maps.filter((open) => stepsFor(open, marksOf(open), known).length > 0);
  if (moving.length === 0 && (await lostSecrets(outline)).length === 0) return problems;

  // Marks and rows may be deleted now, so only the newest state counts
  const fresh = await requestContentOutline(campaignId);
  const now = knownFrom(fresh);
  for (const open of moving) {
    try {
      await saveMarks(campaignId, open, marksOf(open), now, keys, identity);
    } catch (err) {
      // Another DM role was faster; its change signal starts the next run
      if (isStatus(err, 409)) continue;
      console.error('[maps] Moving the marks of a map failed:', err instanceof Error ? err.name : 'unknown');
      if (open.map.handle.visibility !== 'gm') problems.push({ id: open.id, title: open.map.payload.title, savedAt: null });
    }
  }
  for (const id of await lostSecrets(fresh)) {
    await deleteCampaignContent(campaignId, id).catch((err: unknown) => {
      if (!isStatus(err, 404)) console.error('[maps] Deleting the DM part of a deleted map failed:', err instanceof Error ? err.name : 'unknown');
    });
  }
  return problems;
}
