/**
 * Fog in a DM's browser (plan 20261225_plan_map_fog.md, sections 3 to 7):
 * switching it on, storing what a group sees step by step, and lifting it.
 * Until a save went through, players keep what they had; files of a refused
 * save go back at once.
 */
import { apiFetch } from '../../api/request';
import { MAP_BUCKET } from '../../assets';
import type { CampaignKeys } from '../../campaign/keys';
import { ContentRequestError, ContentSaveError, deleteCampaignContent, fetchCampaignContent, openCampaignContent, saveCampaignContent, sealCampaignContent, type ContentHandle } from '../../campaignContent/client';
import { saveWithRetry } from '../../campaignContent/library';
import type { ContentRecord } from '../../campaignContent/wire';
import { generateRawAesKey } from '../../crypto/aes';
import { base64ToBytes, bytesToBase64 } from '../../crypto/encoding';
import type { Identity } from '../../crypto/identity';
import { DM_ONLY } from '../../wiki/audience';
import { audiencePlan, fetchWikiRecipients, type WikiRecipients } from '../../wiki/store';
import type { MapAudience } from '../audience';
import { deleteMapFiles } from '../client';
import { placeOfTile } from '../files';
import { MAP_CONTENT, VIEW_CONTENT } from '../kinds';
import type { FogLook, MapFog, MapPayload } from '../map';
import type { OpenMap } from '../marksStore';
import { tileName, type TileAt } from '../tiles';
import { sendPatiently } from '../upload';
import { fetchFogGroups, fetchFogs, fetchViewList, FogRequestError, sendFogs, sendLift } from './client';
import { filePlan } from './filePlan';
import type { KeptFog } from './keeper';
import { tilesNeeded, type LockedTile, type MakeInput } from './make';
import { makeFilesBeside } from './makeBeside';
import { coveredMask, shownCells, type FogMask } from './mask';
import { openFog, sealFog, sealView } from './seal';
import { isBehind, onSize, type FogPayload } from './state';
import { viewGrid, viewMask, viewPlaces, type MapViewPayload, type ViewFile, type ViewHead } from './view';
import { fogWork, mapTile, newShift, nextStep } from './viewTiles';
import type { SealedFog } from './wire';

export interface FogAccess {
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
}

/** The fog of one group with the head of its view */
export interface GroupFog extends KeptFog {
  view: string;
  revision: number;
  fog: FogPayload;
  head: { payload: ViewHead; handle: ContentHandle };
}

/** A map with fog; other maps have no fogs */
export type FoggedMap = OpenMap & { map: { payload: MapPayload & { fog: MapFog } } };
export const isFogged = (open: OpenMap): open is FoggedMap => open.map.payload.fog !== undefined;

const secureRandom = (): number => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
/** Names the picture a view was made from */
export const pictureOf = ({ picture }: Pick<MapPayload, 'picture'>): string => picture.files[0].path;

/** Covers a map for everyone. Players who saw it before may have kept the picture. */
export async function switchFogOn({ campaignId, keys, identity }: FogAccess, { map }: OpenMap, { title, look }: { title: string; look: FogLook }): Promise<void> {
  const { audience: _audience, ...payload } = map.payload;
  const fog: MapFog = { key: bytesToBase64(generateRawAesKey()), sheet: crypto.randomUUID(), shift: newShift(secureRandom), ...(title ? { title } : {}), look };
  await saveWithRetry(() => saveCampaignContent(MAP_CONTENT, { campaignId, kind: 'map', visibility: 'gm', payload: { ...payload, fog }, previous: map.handle, rekey: map.handle.visibility !== 'gm' || map.rekeyRequired }, keys, identity));
}

export async function changeFog({ campaignId, keys, identity }: FogAccess, { map }: FoggedMap, { title, look }: { title: string; look: FogLook }): Promise<void> {
  const { key, sheet, shift } = map.payload.fog;
  await saveWithRetry(() => saveCampaignContent(MAP_CONTENT, { campaignId, kind: 'map', visibility: 'gm', payload: { ...map.payload, fog: { key, sheet, shift, ...(title ? { title } : {}), look } }, previous: map.handle, rekey: map.rekeyRequired }, keys, identity));
}

/** Ends the fog and shows the whole map to its new audience, in one step */
export async function liftFog({ campaignId, keys, identity }: FogAccess, { id, map }: FoggedMap, next: MapAudience): Promise<void> {
  const { fog: _fog, ...payload } = map.payload;
  const chosen = next.shownTo === 'selected' && next.audience !== DM_ONLY ? next.audience : null;
  const plan = chosen === null ? null : audiencePlan(chosen, await fetchWikiRecipients(campaignId, identity), null);
  const visibility = plan?.visibility ?? (next.shownTo === 'party' ? 'party' : 'gm');
  const { body } = await sealCampaignContent(
    MAP_CONTENT,
    { campaignId, kind: 'map', visibility, payload: { ...payload, ...(chosen === null ? {} : { audience: chosen }) }, previous: map.handle, rekey: true, ...(plan && visibility === 'selected' ? { recipients: plan.recipients } : {}) },
    keys,
    identity,
  );
  await sendLift(campaignId, { mapId: id, content: body });
}

async function loadHeads({ campaignId, keys, identity }: FogAccess): Promise<Map<string, { payload: ViewHead; handle: ContentHandle; record: ContentRecord }>> {
  const heads = new Map<string, { payload: ViewHead; handle: ContentHandle; record: ContentRecord }>();
  await Promise.all(
    (await fetchCampaignContent(campaignId, ['map_view'])).map(async (record) => {
      const result = await openCampaignContent(VIEW_CONTENT, record, keys, identity);
      if (result.ok) heads.set(record.id, { payload: result.value.payload, handle: result.handle, record });
    }),
  );
  return heads;
}

/** `locked` are groups whose fog this browser can't open: nothing can be changed there */
export async function loadGroupFogs(access: FogAccess, { id, map }: FoggedMap): Promise<{ fogs: GroupFog[]; locked: string[] }> {
  const { campaignId } = access;
  // The fogs first: a head without its fog is nothing, a fog without its head can't be stored
  const rows = await fetchFogs(campaignId, id);
  const heads = rows.length > 0 ? await loadHeads(access) : new Map();
  const [fogs, locked]: [GroupFog[], string[]] = [[], []];
  for (const { view, group, revision, iv, ciphertext } of rows) {
    const [head, fog] = [heads.get(view), await openFog(map.payload.fog.key, campaignId, view, revision, { iv, ciphertext })];
    if (head && fog) fogs.push(groupFog(map.payload, { view, group, revision, fog, head }));
    else locked.push(group);
  }
  return { fogs, locked };
}

const groupFog = (map: MapPayload, { view, group, revision, fog, head }: Pick<GroupFog, 'view' | 'group' | 'revision' | 'fog' | 'head'>): GroupFog => ({
  view,
  group,
  revision,
  fog,
  head,
  wanted: onSize(fog.wanted, map.picture),
  behind: isBehind(fog, pictureOf(map)),
});

/** What a group's players get; null while they see nothing */
export function viewOf({ title, grid, cell, north, places = [], fog }: MapPayload & { fog: MapFog }, stored: FogMask, files: ViewFile[]): MapViewPayload | null {
  const mask = viewMask(stored, fog.shift);
  // Only places every player knows stand in the map's own part
  return mask && { v: 1, sheet: fog.sheet, title: fog.title ?? title, look: fog.look, mask, files, grid: grid?.shown ? viewGrid(grid, fog.shift) : null, cell, north, places: viewPlaces(places, stored, fog.shift) };
}

const loadFile = async (path: string): Promise<Uint8Array> => {
  const response = await apiFetch(`/api/assets/${MAP_BUCKET}/${path}`);
  if (!response.ok) throw new FogRequestError(response.status, '');
  return new Uint8Array(await response.arrayBuffer());
};

/** Every file once, however many of its tiles are asked for */
function fileCache(load: (path: string) => Promise<Uint8Array>): (path: string) => Promise<Uint8Array> {
  const files = new Map<string, Promise<Uint8Array>>();
  return (path) => {
    const file = files.get(path) ?? load(path);
    files.set(path, file);
    return file;
  };
}

async function tilesOfMap({ picture }: MapPayload, tiles: readonly TileAt[], load: (path: string) => Promise<Uint8Array>): Promise<LockedTile[]> {
  return Promise.all(
    tiles.map(async (tile) => {
      const place = placeOfTile(picture, tile);
      if (!place) throw new Error('tile of the map');
      return { tile, bytes: (await load(place.path)).slice(place.start, place.end) };
    }),
  );
}

async function tilesOfView(files: readonly ViewFile[], keys: readonly string[], needed: ReadonlySet<string>, load: (path: string) => Promise<Uint8Array>): Promise<MakeInput['ofView']> {
  const found: Promise<MakeInput['ofView'][number]>[] = [];
  for (const { path, key, tiles } of files) {
    let start = 0;
    for (const { length, ...tile } of tiles) {
      const from = start;
      start += length;
      if (needed.has(tileName(tile))) found.push(load(path).then((bytes) => ({ tile, bytes: bytes.slice(from, from + length), key: base64ToBytes(keys[key]) })));
    }
  }
  return Promise.all(found);
}

/** One step for one group: its new fog, and its new files already uploaded */
async function nextOf({ campaignId }: FogAccess, map: FoggedMap['map']['payload'], { view, keys, before, wanted }: { view: string; keys: readonly string[]; before: FogPayload | null; wanted: FogMask }, loadMap: (path: string) => Promise<Uint8Array>, sent: string[]): Promise<{ fog: FogPayload; changed: boolean }> {
  const picture = pictureOf(map);
  const have = before ? onSize(before.stored, map.picture) : coveredMask(map.picture);
  const anew = before !== null && before.picture !== picture;
  // For a new picture everything players have at once, so that nothing they know goes away in between
  const stored = anew ? { ...have, open: have.open.map((value, index) => value & wanted.open[index]) } : (nextStep(have, wanted) ?? have);
  const work = fogWork(anew || !before ? null : have, stored, map.fog.shift);
  const files = anew ? [] : (before?.files ?? []);
  const changed = anew || work.make.length + work.drop.length > 0;
  if (!changed) return { fog: { v: 1, picture, wanted, stored, files }, changed };
  const { rest, keep } = filePlan(files, work);
  const loadView = fileCache(loadFile);
  const made =
    work.make.length + keep.length === 0
      ? []
      : await makeFilesBeside({
          mask: { size: stored.size, columns: stored.columns },
          shown: shownCells(stored),
          shift: map.fog.shift,
          mapKey: base64ToBytes(map.picture.key),
          viewKey: base64ToBytes(keys[keys.length - 1]),
          make: work.make,
          keep,
          ofMap: await tilesOfMap(map, work.make.filter(({ tile }) => tile.level === 0).map(({ tile }) => mapTile(tile, map.fog.shift)), loadMap),
          ofView: await tilesOfView(files, keys, tilesNeeded(work.make, keep), loadView),
        });
  const added: ViewFile[] = [];
  for (const { tiles, bytes } of made) {
    const path = await sendPatiently({ campaignId, mapId: view }, bytes, { stopped: () => false });
    sent.push(path);
    added.push({ path, key: keys.length - 1, tiles });
  }
  return { fog: { v: 1, picture, wanted, stored, files: [...rest, ...added] }, changed };
}

/** Another DM was faster, or the state here is an old one */
export const isFogConflict = (err: unknown): boolean => (err instanceof FogRequestError || err instanceof ContentRequestError) && err.status === 409;

/** Whether nothing was stored for certain; without an answer the save may have gone through */
const surelyRefused = (err: unknown): boolean => !(err instanceof FogRequestError) || (err.status >= 400 && err.status < 500);

export interface FogChange {
  group: string;
  before: GroupFog | null;
  wanted: FogMask;
  /** Title, places or look changed: players get a new state although nothing was uncovered */
  told?: boolean;
}

/** Stores the next step of all these groups together, or of none */
export async function storeFogs(access: FogAccess, { id, map: { payload: map } }: FoggedMap, changes: readonly FogChange[]): Promise<GroupFog[]> {
  const { campaignId, keys, identity } = access;
  const sent: string[] = [];
  const heads: string[] = [];
  const loadMap = fileCache(loadFile);
  try {
    const next: { sealed: SealedFog; result: GroupFog }[] = [];
    // One after the other: a phone has room for the pictures of one group
    for (const { group, before, wanted, told = false } of changes) {
      let head = before?.head;
      if (!head) {
        const payload: ViewHead = { v: 1, keys: [bytesToBase64(generateRawAesKey())] };
        const handle = await saveWithRetry(() => saveCampaignContent(VIEW_CONTENT, { campaignId, kind: 'map_view', visibility: 'gm', payload }, keys, identity));
        heads.push(handle.id);
        head = { payload, handle };
      }
      const view = head.handle.id;
      const { fog, changed } = await nextOf(access, map, { view, keys: head.payload.keys, before: before?.fog ?? null, wanted }, loadMap, sent);
      const revision = (before?.revision ?? 0) + 1;
      const seen = changed || told ? viewOf(map, fog.stored, fog.files) : null;
      const files = fog.files.map(({ path }) => path);
      next.push({
        sealed: {
          view,
          group: before ? null : group,
          revision,
          ...(await sealFog(map.fog.key, campaignId, view, revision, fog)),
          seen: seen ? { ...(await sealView(head.payload.keys, campaignId, view, seen)), files } : changed ? { files: [] } : null,
        },
        result: groupFog(map, { view, group, revision, fog, head }),
      });
    }
    await sendFogs(campaignId, id, next.map(({ sealed: { view, group, revision, iv, ciphertext, seen } }) => ({ view, group, revision, iv, ciphertext, seen: seen && 'iv' in seen ? { iv: seen.iv, ciphertext: seen.ciphertext, files: seen.files } : seen })));
    return next.map(({ result }) => result);
  } catch (err) {
    // The server keeps files in force, so asking is safe also when the answer got lost
    if (sent.length > 0) await deleteMapFiles(campaignId, sent).catch(() => undefined);
    // A head nobody uses would only wait for the nightly run
    if (surelyRefused(err)) for (const head of heads) await deleteCampaignContent(campaignId, head).catch(() => undefined);
    throw err;
  }
}

/**
 * Gives the keys of the views to the players of their groups: after the first
 * uncovering, and when somebody joined or left (`AudienceAutomat`). Whoever
 * left keeps the old keys, so what is uncovered from then on gets a new one.
 */
export async function reconcileViewAudiences(access: FogAccess): Promise<void> {
  const { campaignId, keys, identity } = access;
  const groups = await fetchFogGroups(campaignId);
  if (groups.length === 0) return;
  const [heads, shown] = [await loadHeads(access), new Set((await fetchViewList(campaignId)).map(({ id }) => id))];
  let people: WikiRecipients | null = null;
  for (const { view, group } of groups) {
    const head = heads.get(view);
    // A head alone would tell players that there is a map; the server refuses it too
    if (!head || (head.record.visibility === 'gm' && !shown.has(view))) continue;
    people ??= await fetchWikiRecipients(campaignId, identity);
    const { visibility, recipients, stale } = audiencePlan(group, people, head.record);
    if (!stale) continue;
    const left = (head.handle.holders ?? []).some((user) => !recipients.some(({ userId }) => userId === user));
    const payload: ViewHead = left ? { v: 1, keys: [...head.payload.keys, bytesToBase64(generateRawAesKey())] } : head.payload;
    try {
      await saveWithRetry(() => saveCampaignContent(VIEW_CONTENT, { campaignId, kind: 'map_view', visibility, payload, previous: head.handle, rekey: true, ...(visibility === 'selected' ? { recipients } : {}) }, keys, identity));
    } catch (err) {
      // Another DM's browser does the same; it goes on with the others
      if (err instanceof ContentSaveError || !isFogConflict(err)) throw err;
    }
  }
}
