/**
 * Maps with their places and links in the browser (plan 09, building plan
 * 2): loading both parts, storing marks and following places and maps whose
 * audience changed (`AudienceAutomat`). Without the upload, so that pages
 * which only follow changes stay small.
 */
import type { CampaignKeys } from '../campaign/keys';
import {
  ContentRequestError,
  ContentSaveError,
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
import { isDue, leavesAlone, playersRead } from '../campaignContent/runs';
import type { Identity } from '../crypto/identity';
import { keyedRowId } from '../crypto/rowId';
import type { ContentRecord } from '../campaignContent/wire';
import type { CampaignContentVisibility } from '../../types/database.types';
import { MAP_CONTENT } from './kinds';
import type { MapPayload, MapSecretPayload } from './map';
import { emptySecret, gatherSecrets, isEmptySecret, markSteps, mergeMarks, splitMarks, tooManyMarks, withOwnMaps, type Known, type KnownTargets, type MapMarks } from './marks';

interface Stored<T> {
  payload: T;
  handle: ContentHandle;
  rekeyRequired: boolean;
  savedAt: string;
}

/**
 * The DM part of a map. Two rows exist only when two DM roles created them at
 * the same moment with different versions of the DM key: then `payload` is
 * both together, every browser writes to the row with the lowest id, and the
 * `others` count until that one holds their marks, and are emptied then.
 */
export interface StoredSecret extends Stored<MapSecretPayload> {
  others: Stored<MapSecretPayload>[];
}

export interface OpenMap {
  id: string;
  /** `record` tells whose keys the row holds; missing right after creating */
  map: Stored<MapPayload> & { record?: ContentRecord };
  /** The part of DM roles; null for players and for maps that never had a hidden mark, 'locked' when it can't be opened */
  secret: StoredSecret | 'locked' | null;
  /** Ids of the rows of the DM part */
  secretIds: string[];
}

/** A row of kind 'map_secret'; without `mapId` it can't be opened, and nobody knows whose it is */
interface SecretRow {
  id: string;
  mapId: string | null;
  savedAt: string;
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

/** Id of a new DM part (rowId.ts); stored ones are found by the map they name */
export const secretIdOf = (campaignId: string, mapId: string, dmKey: Uint8Array): Promise<string> => keyedRowId('map-secret', campaignId, mapId, dmKey);

const newestFirst = (a: Stored<unknown>, b: Stored<unknown>) => (a.savedAt === b.savedAt ? 0 : a.savedAt < b.savedAt ? 1 : -1);

/** The rows of one map as one DM part */
function gathered(rows: readonly Stored<MapSecretPayload>[]): StoredSecret | null {
  const [newest, ...older] = [...rows].sort(newestFirst).map((row) => row.payload);
  const [first, ...others] = [...rows].sort((a, b) => (a.handle.id < b.handle.id ? -1 : 1));
  return newest && first ? { ...first, payload: gatherSecrets([newest, ...older]), others } : null;
}

/** Marks stand in more rows than the one that is written to */
const isScattered = ({ secret }: OpenMap): boolean => secret !== null && secret !== 'locked' && secret.others.some((row) => !isEmptySecret(row.payload));

/**
 * All maps the caller may read. One that can't be opened never keeps the
 * others from being read. `secretRows` are all DM parts, also those of maps
 * that are gone.
 */
export async function loadMaps(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<{ maps: OpenMap[]; locked: LockedMap[]; secretRows: SecretRow[] }> {
  const records = await fetchCampaignContent(campaignId, ['map', 'map_secret']);
  const found: Pick<OpenMap, 'id' | 'map'>[] = [];
  const locked: LockedMap[] = [];
  const secrets = new Map<string, Stored<MapSecretPayload>[]>();
  const secretRows: SecretRow[] = [];
  await Promise.all(
    records.map(async (record) => {
      const result = await openCampaignContent(MAP_CONTENT, record, keys, identity).catch((err: unknown) => {
        console.error('[maps] Opening a map failed:', err instanceof Error ? err.name : 'unknown');
        return null;
      });
      const { id, kind, visibility, rekeyRequired, updatedAt: savedAt } = record;
      if (!result?.ok) {
        if (kind === 'map') locked.push({ id, visibility, savedAt });
        else secretRows.push({ id, mapId: null, savedAt });
      } else if (result.value.kind === 'map') found.push({ id, map: { payload: result.value.payload, handle: result.handle, rekeyRequired, savedAt, record } });
      else {
        const { payload } = result.value;
        secretRows.push({ id, mapId: payload.mapId, savedAt });
        secrets.set(payload.mapId, [...(secrets.get(payload.mapId) ?? []), { payload, handle: result.handle, rekeyRequired, savedAt }]);
      }
    }),
  );
  const dm = keys.keys.dm;
  const maps = found.map(async (open): Promise<OpenMap> => {
    // A row that can't be opened but has the id a new one would get is this map's: nothing can be written there
    const secret = gathered(secrets.get(open.id) ?? []);
    const own = dm && !secret && secretRows.some((row) => row.mapId === null) ? await secretIdOf(campaignId, open.id, dm.key) : null;
    const closed = secretRows.find((row) => row.mapId === null && row.id === own);
    if (closed) closed.mapId = open.id;
    const secretIds = secretRows.filter((row) => row.mapId === open.id).map((row) => row.id);
    return { ...open, secret: secret ?? (closed ? 'locked' : null), secretIds };
  });
  return { maps: await Promise.all(maps), locked, secretRows };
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

function newSecretId(campaignId: string, mapId: string, keys: CampaignKeys): Promise<string> {
  if (!keys.keys.dm) throw new ContentSaveError('keys-missing');
  return secretIdOf(campaignId, mapId, keys.keys.dm.key);
}

/** What DM roles set for a whole map */
export type MapSettings = Pick<MapPayload, 'title' | 'folder' | 'grid' | 'cell'>;
const settingsOf = ({ title, folder, grid, cell }: MapPayload): MapSettings => ({ title, folder, grid, cell });

/** Stores the marks of a map, each in the part it belongs to, and new settings with them; true when something changed */
export async function saveMarks(campaignId: string, open: OpenMap, marks: MapMarks, known: KnownTargets, keys: CampaignKeys, identity: Identity, details: Partial<MapSettings> = {}): Promise<boolean> {
  if (tooManyMarks(marksOf(open), marks)) throw new MapMarksError('too-many');
  const settings: MapSettings = { ...settingsOf(open.map.payload), ...details };
  const steps = stepsFor(open, marks, known).map((step) => ('map' in step ? { map: { ...step.map, ...settings } } : step));
  const changed = JSON.stringify(settings) !== JSON.stringify(settingsOf(open.map.payload));
  // One taken from the players comes back with its next version
  if ((changed || open.map.handle.withheld) && !steps.some((step) => 'map' in step)) steps.push({ map: { ...open.map.payload, ...settings } });
  // Without the DM part nobody knows what else it holds, so it is never written anew
  if (open.secret === 'locked' && steps.some((step) => 'secret' in step)) throw new MapMarksError('locked');
  const saveSecret = (payload: MapSecretPayload, target: { previous: ContentHandle; rekey: boolean } | { id: string }) =>
    saveWithRetry(() => saveCampaignContent(MAP_CONTENT, { campaignId, kind: 'map_secret', visibility: 'gm', payload, ...target }, keys, identity));
  const { handle: map, rekeyRequired } = open.map;
  const stored = openSecret(open);
  let secret = stored?.handle ?? null;
  let rekeySecret = stored?.rekeyRequired ?? false;
  const scattered = isScattered(open);
  if (stored && scattered) {
    // Together first: a mark leaves its row only when the one that counts holds it. Emptied, not
    // deleted, because only a write is checked against the version it was made from.
    secret = await saveSecret(stored.payload, { previous: stored.handle, rekey: rekeySecret });
    rekeySecret = false;
    for (const row of stored.others) if (!isEmptySecret(row.payload)) await saveSecret(emptySecret(open.id), { previous: row.handle, rekey: row.rekeyRequired });
  }
  for (const step of steps) {
    if ('map' in step) {
      // A new key for chosen players needs their list, so that waits for the next change of the audience
      const rekey = rekeyRequired && map.visibility !== 'selected';
      await saveWithRetry(() => saveCampaignContent(MAP_CONTENT, { campaignId, kind: 'map', visibility: map.visibility, payload: step.map, previous: map, rekey }, keys, identity));
    } else {
      secret = await saveSecret(step.secret, secret ? { previous: secret, rekey: rekeySecret } : { id: await newSecretId(campaignId, open.id, keys) });
      rekeySecret = false;
    }
  }
  return scattered || steps.length > 0;
}

const isStatus = (err: unknown, status: number) => err instanceof ContentRequestError && err.status === status;

/** Deletes DM parts of maps that are gone; someone else may have been faster. What fails stays for the next run. */
export async function deleteSecrets(campaignId: string, ids: readonly string[]): Promise<void> {
  for (const id of ids) {
    await deleteCampaignContent(campaignId, id).catch((err: unknown) => {
      if (!isStatus(err, 404)) console.error('[maps] Deleting the DM part of a deleted map failed:', err instanceof Error ? err.name : 'unknown');
    });
  }
}

/** DM parts whose map is gone. Whose a closed one is nobody knows, so it goes only when there is no map at all. */
function lostSecrets(rows: readonly SecretRow[], outline: readonly ContentOutline[]): string[] {
  const maps = new Set(outline.filter((row) => row.kind === 'map').map((row) => row.id));
  return rows.filter(({ mapId }) => (mapId === null ? maps.size === 0 : !maps.has(mapId))).map((row) => row.id);
}

/** A place, or the map a link leads to */
export interface MarkedTarget {
  id: string;
  kind: 'place' | 'map' | 'road';
  /** Name of a link, its map or a road; places have theirs in the world register */
  name: string | null;
}

/** What DM roles have to know of a map players see */
export interface MapProblem {
  id: string;
  /** Null when the map itself can't be opened, or (with `secretLocked`) a DM part nobody knows the map of */
  title: string | null;
  savedAt: string;
  /** The DM part can't be opened: nothing can go there, and nothing can come back from it */
  secretLocked: boolean;
  /** Hidden, but players still see it on the map */
  seen: MarkedTarget[];
  /** Shown, but the map has no room for it */
  waiting: MarkedTarget[];
  /** Trying again may help (broken line, busy server) */
  retry: boolean;
}

/** False for refusals that stay the same however often one asks. A conflict (409) mostly means that another DM role was faster: the next try reads anew. */
const mayPass = (err: unknown): boolean => !(err instanceof MapMarksError) && !(err instanceof ContentSaveError) && !(err instanceof ContentRequestError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 409 && err.status !== 429);

/** The map and its DM part */
export const mapRows = (open: OpenMap): ContentHandle[] => {
  const secret = openSecret(open);
  return [open.map.handle, ...(secret ? [secret, ...secret.others].map((row) => row.handle) : [])];
};

const sharedMarks = ({ map }: OpenMap): MapMarks => mergeMarks(map.payload, null);
/** Roads that belong into the DM part, but still stand on the map */
function seenRoads(open: OpenMap): MarkedTarget[] {
  const { roads } = marksOf(open);
  return (open.map.payload.roads?.lines ?? []).filter((line) => roads.hidden.has(line.id)).map(({ id, name }) => ({ id, kind: 'road' as const, name: name ?? null }));
}

/** Marks of one kind of audience, each target once */
function targetsOf(marks: Omit<MapMarks, 'roads'>, known: KnownTargets, wanted: Known, titles: ReadonlyMap<string, string>): MarkedTarget[] {
  const places = [...(marks.placeId === null ? [] : [marks.placeId]), ...marks.places.map((place) => place.nodeId)].filter((id) => known.place(id) === wanted);
  const links = marks.links.filter((link) => known.map(link.mapId) === wanted);
  const all: MarkedTarget[] = [
    ...places.map((id) => ({ id, kind: 'place' as const, name: null })),
    ...links.map((link) => ({ id: link.mapId, kind: 'map' as const, name: titles.get(link.mapId) ?? (link.label || null) })),
  ];
  return [...new Map(all.map((target) => [target.id, target])).values()];
}

/**
 * Moves marks whose place or map was shown, hidden or deleted, and deletes DM
 * parts whose map is gone. Runs in every browser of a DM role; the outline
 * tells first whether there is a map at all. Every map is followed on its own;
 * what could not be brought in line is named, so that DM roles learn of it.
 */
export async function reconcileMapMarks(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<MapProblem[]> {
  const outline = await fetchContentOutline(campaignId);
  if (!outline.some((row) => row.kind === 'map' || row.kind === 'map_secret')) return [];
  const { maps, locked, secretRows } = await loadMaps(campaignId, keys, identity);
  const titles = new Map(maps.map((open) => [open.id, open.map.payload.title]));
  const problems: MapProblem[] = locked.filter((map) => map.visibility !== 'gm').map(({ id, savedAt }) => ({ id, title: null, savedAt, secretLocked: false, seen: [], waiting: [], retry: false }));
  let known = knownFrom(outline);
  const wanted = (open: OpenMap): MapMarks => {
    const mapped = new Set(maps.flatMap((other) => (other === open ? [] : (marksOf(other).placeId ?? []))));
    return withOwnMaps(marksOf(open), mapped, locked.length === 0);
  };
  const exposes = (open: OpenMap) => targetsOf(sharedMarks(open), known, 'hidden', titles).length > 0;
  const moving = new Set(maps.filter((open) => (open.map.handle.withheld || isScattered(open) || stepsFor(open, wanted(open), known).length > 0) && isDue(mapRows(open), open.map.handle, exposes(open))));
  if (moving.size > 0 || lostSecrets(secretRows, outline).length > 0) {
    // Marks and rows may be deleted now, so only the newest state counts
    const fresh = await requestContentOutline(campaignId);
    known = knownFrom(fresh);
    await deleteSecrets(campaignId, lostSecrets(secretRows, fresh));
  }
  if (maps.length + locked.length > 0) {
    problems.push(...secretRows.filter((row) => row.mapId === null).map(({ id, savedAt }) => ({ id, title: null, savedAt, secretLocked: true, seen: [], waiting: [], retry: false })));
  }
  for (const open of maps) {
    let failure: unknown = null;
    if (moving.has(open)) {
      try {
        if (await leavesAlone(mapRows(open), open.map.handle, exposes(open) ? 'hide' : null)) continue;
        await saveMarks(campaignId, open, wanted(open), known, keys, identity);
      } catch (err) {
        console.error('[maps] Moving the marks of a map failed:', err instanceof Error ? err.name : 'unknown');
        failure = err;
      }
    }
    if (!playersRead(open.map.handle)) continue;
    const problem: MapProblem = {
      id: open.id,
      title: open.map.payload.title,
      savedAt: open.map.savedAt,
      secretLocked: open.secret === 'locked',
      seen: failure ? [...targetsOf(sharedMarks(open), known, 'hidden', titles), ...seenRoads(open)] : [],
      waiting: targetsOf(splitMarks(marksOf(open), open.map.payload, known, () => '').hidden, known, 'shared', titles),
      retry: failure !== null && mayPass(failure),
    };
    if (failure || problem.secretLocked || problem.waiting.length > 0) problems.push(problem);
  }
  return problems;
}

/**
 * The way out when the DM part can't take hidden marks: takes all of them off
 * the map players see. Where they stood is lost.
 */
export async function removeHiddenMarks(campaignId: string, mapId: string, keys: CampaignKeys, identity: Identity): Promise<void> {
  const { maps } = await loadMaps(campaignId, keys, identity);
  const open = maps.find((map) => map.id === mapId);
  if (!open) throw new Error('map');
  const known = knownFrom(await requestContentOutline(campaignId));
  const marks = sharedMarks(open);
  const { hidden } = marksOf(open).roads;
  const left: MapMarks = {
    placeId: marks.placeId !== null && known.place(marks.placeId) === 'hidden' ? null : marks.placeId,
    places: marks.places.filter((place) => known.place(place.nodeId) !== 'hidden'),
    links: marks.links.filter((link) => known.map(link.mapId) !== 'hidden'),
    roads: { ...marks.roads, lines: marks.roads.lines.filter((line) => !hidden.has(line.id)) },
  };
  // As if the map had no DM part: nothing goes there, so nothing there is touched
  await saveMarks(campaignId, { ...open, secret: null, secretIds: [] }, left, known, keys, identity);
}

/**
 * For the interface that hides a place: takes it off the maps players see
 * right away. False when one of them still shows it; the background work
 * goes on and tells DM roles (`mapNotice.ts`).
 */
export async function takeOffMaps(campaignId: string, nodeId: string, keys: CampaignKeys, identity: Identity): Promise<boolean> {
  // Twice, because the background work of an open page may write the same map
  for (let tries = 0; tries < 2; tries += 1) {
    await reconcileMapMarks(campaignId, keys, identity);
    const { maps, locked } = await loadMaps(campaignId, keys, identity);
    const shown = maps.filter(({ map }) => playersRead(map.handle)).some((open) => sharedMarks(open).placeId === nodeId || sharedMarks(open).places.some((place) => place.nodeId === nodeId));
    if (!shown) return !locked.some((map) => map.visibility !== 'gm');
  }
  return false;
}
