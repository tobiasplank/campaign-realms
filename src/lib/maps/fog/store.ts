/**
 * Fog in a DM's browser (plan 20261225_plan_map_fog.md, sections 3 to 7):
 * switching it on, storing what a group sees step by step, and lifting it.
 * Until a save went through, players keep what they had; files of a refused
 * save go back at once.
 */
import { apiFetch } from '../../api/request';
import { MAP_BUCKET } from '../../assets';
import type { CampaignKeys } from '../../campaign/keys';
import { ContentRequestError, ContentSaveError, deleteCampaignContent, fetchCampaignContent, openCampaignContent, requestContentRow, saveCampaignContent, sealCampaignContent, type ContentHandle } from '../../campaignContent/client';
import { saveWithRetry } from '../../campaignContent/library';
import type { ContentRecord } from '../../campaignContent/wire';
import { generateRawAesKey } from '../../crypto/aes';
import { base64ToBytes, bytesToBase64 } from '../../crypto/encoding';
import type { Identity } from '../../crypto/identity';
import { DM_ONLY } from '../../wiki/audience';
import { audiencePlan, fetchWikiRecipients, type WikiRecipients } from '../../wiki/store';
import type { MapAudience } from '../audience';
import { deleteMapFiles } from '../client';
import { storeFigures, storeStroke, type FigureSource } from '../figures/step';
import { placeOfTile } from '../files';
import { MAP_CONTENT, VIEW_CONTENT } from '../kinds';
import type { FogLook, MapFog, MapPayload } from '../map';
import type { OpenMap } from '../marksStore';
import { tileName, type TileAt } from '../tiles';
import { MapUploadError, sendPatiently, uploadError } from '../upload';
import { fetchFogGroups, fetchFogs, fetchFogsOf, fetchViewList, fetchViews, FogRequestError, sendLift } from './client';
import { filePlan } from './filePlan';
import type { KeptFog } from './keeper';
import { tilesNeeded, type LockedTile, type MakeInput } from './make';
import { makeFilesBeside } from './makeBeside';
import { coveredMask, shownCells, type FogMask } from './mask';
import { openFog, openView, sealFog, sealView } from './seal';
import { fogJson, isBehind, onSize, sameCells, type FogPayload } from './state';
import { coveredTight } from './tight';
import { viewGrid, viewMask, viewPlaces, withNewKey, type MapViewPayload, type ViewFile, type ViewHead } from './view';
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
export async function switchFogOn(access: FogAccess, open: OpenMap, { title, look }: { title: string; look: FogLook }): Promise<void> {
  const { campaignId, keys, identity } = access;
  const { map } = open;
  // Where players put their figures last: the first group's fog ends the copy they lie on
  await takeMovesOver(access, open);
  const { audience: _audience, ...payload } = map.payload;
  const fog: MapFog = { key: bytesToBase64(generateRawAesKey()), sheet: crypto.randomUUID(), shift: newShift(secureRandom), ...(title ? { title } : {}), look };
  await saveWithRetry(() => saveCampaignContent(MAP_CONTENT, { campaignId, kind: 'map', visibility: 'gm', payload: { ...payload, fog }, previous: map.handle, rekey: map.handle.visibility !== 'gm' || map.rekeyRequired }, keys, identity));
}

export async function changeFog({ campaignId, keys, identity }: FogAccess, { map }: FoggedMap, { title, look }: { title: string; look: FogLook }): Promise<void> {
  const { key, sheet, shift } = map.payload.fog;
  await saveWithRetry(() => saveCampaignContent(MAP_CONTENT, { campaignId, kind: 'map', visibility: 'gm', payload: { ...map.payload, fog: { key, sheet, shift, ...(title ? { title } : {}), look } }, previous: map.handle, rekey: map.rekeyRequired }, keys, identity));
}

/** Ends the fog and shows the whole map to its new audience, in one step */
export async function liftFog(access: FogAccess, open: FoggedMap, next: MapAudience): Promise<void> {
  const { campaignId, keys, identity } = access;
  const { id, map } = open;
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
  await takeMovesOver(access, open);
  try {
    await sendLift(campaignId, { mapId: id, content: body, dropMoves: false });
  } catch (err) {
    if (!isFogConflict(err)) throw err;
    // Perhaps somebody moved in the same second. Whoever moves again now can't hold the fog in place.
    await takeMovesOver(access, open);
    await sendLift(campaignId, { mapId: id, content: body, dropMoves: true });
  }
  // Now the copy of the whole map
  await takeMovesOver(access, open);
}

/** The map as it is on the server now, whatever this page holds; null when it is gone, closed or without fog */
export async function newestMap(access: FogAccess, open: FoggedMap): Promise<FoggedMap | null> {
  const newest = await mapNow(access, open);
  return newest && isFogged(newest) ? newest : null;
}

/** The same for every map */
export async function mapNow({ campaignId, keys, identity }: FogAccess, open: OpenMap): Promise<OpenMap | null> {
  const record = await requestContentRow(campaignId, open.id);
  const result = record && (await openCampaignContent(MAP_CONTENT, record, keys, identity));
  if (!record || !result?.ok || result.value.kind !== 'map') return null;
  return { ...open, map: { payload: result.value.payload, handle: result.handle, rekeyRequired: record.rekeyRequired, savedAt: record.updatedAt, record } };
}

/** Where the figures of a map get what they need of it and of its fog */
export const figureSource = (access: FogAccess, open: OpenMap): FigureSource => ({
  mapId: open.id,
  map: () => mapNow(access, open),
  groups: async (map) => (isFogged(map) ? loadGroupFogs(access, map) : { fogs: [], locked: [] }),
});

/** Fog is never held up by figures: what goes wrong with them here is made up for by the next browser of a DM role */
async function takeMovesOver(access: FogAccess, open: OpenMap): Promise<void> {
  await storeFigures(access, figureSource(access, open), []).catch((err: unknown) => console.error('[maps] Storing figures beside the fog failed:', err instanceof Error ? err.name : 'unknown'));
}

/**
 * What the map says right before players are told: making pictures takes a
 * while, and a place hidden meanwhile must not come back. Another picture or
 * fog than the one the step was made for is a conflict.
 */
async function toldBy(access: FogAccess, open: FoggedMap): Promise<FoggedMap['map']['payload']> {
  const { payload } = open.map;
  const now = (await newestMap(access, open))?.map.payload;
  if (!now || pictureOf(now) !== pictureOf(payload) || now.fog.key !== payload.fog.key || now.fog.sheet !== payload.fog.sheet) throw new FogRequestError(409, '');
  return now;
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
  // The fogs first: a head without its fog is nothing, a fog without its head can't be stored
  const rows = await fetchFogs(access.campaignId, id);
  return openFogs(access, map, rows, rows.length > 0 ? await loadHeads(access) : new Map());
}

/** The fogs of several maps by the map's id, with a few requests for all; one broken map doesn't keep the others from being opened */
export async function loadFogsOf(access: FogAccess, maps: readonly FoggedMap[]): Promise<Map<string, PromiseSettledResult<GroupFog[]>>> {
  const rows = await fetchFogsOf(access.campaignId, maps.map(({ id }) => id));
  const heads = rows.length > 0 ? await loadHeads(access) : new Map();
  const opened = await Promise.allSettled(maps.map(async ({ id, map }) => (await openFogs(access, map, rows.filter((row) => row.map === id), heads)).fogs));
  return new Map(maps.map(({ id }, index) => [id, opened[index]]));
}

type FogRow = Awaited<ReturnType<typeof fetchFogs>>[number];

async function openFogs({ campaignId }: FogAccess, map: FoggedMap['map'], rows: readonly FogRow[], heads: Awaited<ReturnType<typeof loadHeads>>): Promise<{ fogs: GroupFog[]; locked: string[] }> {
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

async function tilesOfView(files: readonly ViewFile[], { first, keys }: ViewHead, needed: ReadonlySet<string>, load: (path: string) => Promise<Uint8Array>): Promise<MakeInput['ofView']> {
  const found: Promise<MakeInput['ofView'][number]>[] = [];
  for (const { path, key, tiles } of files) {
    let start = 0;
    for (const { length, ...tile } of tiles) {
      const from = start;
      start += length;
      if (needed.has(tileName(tile))) found.push(load(path).then((bytes) => ({ tile, bytes: bytes.slice(from, from + length), key: base64ToBytes(keys[key - first]) })));
    }
  }
  return Promise.all(found);
}

/** Pictures locked with older keys than the last so many are locked anew when a view changes */
const KEYS_IN_USE = 25;

interface NextInput {
  view: string;
  head: ViewHead;
  before: FogPayload | null;
  wanted: FogMask;
}
interface NextFog {
  fog: FogPayload;
  /** Players get other pictures */
  changed: boolean;
  /** There was no room for the pictures of this step, so it waits */
  held: boolean;
}

/** The campaign has no room for more map files */
export const isNoRoom = (err: unknown): boolean => err instanceof MapUploadError && err.problem === 'full';

/** One step for one group: its new fog, and its new files already uploaded */
async function picturedStep({ campaignId }: FogAccess, map: FoggedMap['map']['payload'], { view, head, before, wanted }: NextInput, loadMap: (path: string) => Promise<Uint8Array>, sent: string[]): Promise<NextFog> {
  const picture = pictureOf(map);
  const have = before ? onSize(before.stored, map.picture) : coveredMask(map.picture);
  const anew = before !== null && before.picture !== picture;
  // For a new picture everything players have at once, so that nothing they know goes away in between
  const stored = anew ? { ...have, open: have.open.map((value, index) => value & wanted.open[index]) } : (nextStep(have, wanted) ?? have);
  const old = anew ? [] : (before?.files ?? []);
  const work = fogWork(anew || !before ? null : have, stored, map.fog.shift, new Set(old.flatMap(({ tiles }) => tiles.map(tileName))));
  const changed = anew || work.make.length + work.drop.length > 0;
  if (!changed) return { fog: { v: 1, picture, wanted, stored, files: old }, changed, held: false };
  const newest = head.first + head.keys.length - 1;
  const { rest, keep } = filePlan(old, work, newest - KEYS_IN_USE);
  const loadView = fileCache(loadFile);
  const made =
    work.make.length + keep.length === 0
      ? []
      : await makeFilesBeside({
          mask: { size: stored.size, columns: stored.columns },
          shown: shownCells(stored),
          shift: map.fog.shift,
          mapKey: base64ToBytes(map.picture.key),
          viewKey: base64ToBytes(head.keys[head.keys.length - 1]),
          make: work.make,
          keep,
          ofMap: await tilesOfMap(map, work.make.filter(({ tile }) => tile.level === 0).map(({ tile }) => mapTile(tile, map.fog.shift)), loadMap),
          ofView: await tilesOfView(old, head, tilesNeeded(work.make, keep), loadView),
        });
  const added: ViewFile[] = [];
  for (const { tiles, bytes } of made) {
    const path = await sendPatiently({ campaignId, mapId: view }, bytes, { stopped: () => false }).catch((err: unknown) => Promise.reject(uploadError(err)));
    sent.push(path);
    added.push({ path, key: newest, tiles });
  }
  return { fog: { v: 1, picture, wanted, stored, files: [...rest, ...added] }, changed, held: false };
}

/**
 * The same step without new pictures: what is to be covered goes with whole
 * tiles, what is to be uncovered waits. The view keeps the picture it was
 * made from, also when the map has another one by now.
 */
function roomlessStep(map: FoggedMap['map']['payload'], before: FogPayload | null, wanted: FogMask): NextFog {
  if (!before) return { fog: { v: 1, picture: pictureOf(map), wanted, stored: coveredMask(map.picture), files: [] }, changed: false, held: true };
  // Both masks count on the view's own picture
  const want = onSize(wanted, before.stored.size);
  const after = { ...before.stored, open: before.stored.open.map((value, index) => value & want.open[index]) };
  if (sameCells(after, before.stored)) return { fog: { ...before, wanted: want }, changed: false, held: true };
  return { fog: { ...before, wanted: want, ...coveredTight(before.stored, before.files, after, map.fog.shift) }, changed: true, held: false };
}

async function nextOf(access: FogAccess, map: FoggedMap['map']['payload'], input: NextInput, loadMap: (path: string) => Promise<Uint8Array>, sent: string[]): Promise<NextFog> {
  const own: string[] = [];
  try {
    const next = await picturedStep(access, map, input, loadMap, own);
    sent.push(...own);
    return next;
  } catch (err) {
    if (own.length > 0) await deleteMapFiles(access.campaignId, own).catch(() => undefined);
    if (!isNoRoom(err)) throw err;
    return roomlessStep(map, input.before, input.wanted);
  }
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
  /** Stored with the pictures there are, whatever is still wanted */
  still?: boolean;
}

/** How often a long step looks up from its pictures */
const LOOK_UP_MS = 2_000;

/**
 * Waits for `work` and calls `meanwhile` every few seconds until it is done,
 * one call at a time; the last one ends before this does. What fails there is
 * not the step's failure.
 */
async function alongside<T>(work: Promise<T>, meanwhile: () => Promise<void>): Promise<T> {
  let done = false;
  const end = work.then(
    () => void (done = true),
    () => void (done = true),
  );
  for (;;) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([end, new Promise((resolve) => (timer = setTimeout(resolve, LOOK_UP_MS)))]);
    clearTimeout(timer);
    if (done) return work;
    await meanwhile().catch((err: unknown) => console.error('[maps] Following a map between its pictures failed:', err instanceof Error ? err.name : 'unknown'));
  }
}

/** The same group stored again meanwhile, when only what players are told or its keys changed; otherwise the old one, which the server refuses */
const carriedOn = (before: GroupFog, now: GroupFog | null | undefined): GroupFog => (now && JSON.stringify(fogJson(now.fog)) === JSON.stringify(fogJson(before.fog)) ? now : before);

/**
 * Stores the next step of all these groups together, or of none; players are
 * told what the map says when it is stored. `meanwhile` is asked while
 * pictures are made; it may tell the players of these groups something and
 * then answers their fogs, on which the step goes on.
 */
export async function storeFogs(access: FogAccess, open: FoggedMap, changes: readonly FogChange[], meanwhile?: () => Promise<readonly GroupFog[] | null>): Promise<GroupFog[]> {
  const { payload: map } = open.map;
  const { campaignId, keys, identity } = access;
  const sent: string[] = [];
  const heads: string[] = [];
  const loadMap = fileCache(loadFile);
  try {
    const steps: { group: string; before: GroupFog | null; head: GroupFog['head']; told: boolean; next: NextFog }[] = [];
    let newer: readonly GroupFog[] = [];
    const lookUp = async () => void (newer = (await meanwhile?.()) ?? newer);
    // One after the other: a phone has room for the pictures of one group
    for (const { group, before, wanted, told = false, still = false } of changes) {
      let head = before?.head;
      if (!head) {
        const payload: ViewHead = { v: 1, first: 0, keys: [bytesToBase64(generateRawAesKey())] };
        const handle = await saveWithRetry(() => saveCampaignContent(VIEW_CONTENT, { campaignId, kind: 'map_view', visibility: 'gm', payload }, keys, identity));
        heads.push(handle.id);
        head = { payload, handle };
      }
      const next = still && before ? { fog: before.fog, changed: false, held: false } : await alongside(nextOf(access, map, { view: head.handle.id, head: head.payload, before: before?.fog ?? null, wanted }, loadMap, sent), lookUp);
      steps.push({ group, before, head, told: told || next.changed, next });
    }
    // One group's uncovering must not keep another's covering from being stored
    if (steps.every(({ next: { held } }) => held)) throw new MapUploadError('full');
    const now = steps.some(({ told }) => told) ? await toldBy(access, open) : map;
    const next: { sealed: SealedFog; result: GroupFog }[] = [];
    for (const { group, before: first, head: firstHead, told, next: { fog, changed } } of steps) {
      const view = firstHead.handle.id;
      const before = first && carriedOn(first, newer.find((one) => one.view === view));
      const head = before?.head ?? firstHead;
      const revision = (before?.revision ?? 0) + 1;
      const seen = told ? viewOf(now, fog.stored, fog.files) : null;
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
    const groups = next.map(({ sealed: { view, group, revision, iv, ciphertext, seen } }) => ({ view, group, revision, iv, ciphertext, seen: seen && 'iv' in seen ? { iv: seen.iv, ciphertext: seen.ciphertext, files: seen.files } : seen }));
    // With the figures, so that covering takes them out of sight in the same step
    await storeStroke(access, figureSource(access, open), open, groups, next.map(({ result }) => result));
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
  const failures: unknown[] = [];
  for (const { view, group } of groups) {
    const head = heads.get(view);
    const empty = !shown.has(view);
    // A head alone would tell players that there is a map; the server refuses it too
    if (!head || (head.record.visibility === 'gm' && empty)) continue;
    people ??= await fetchWikiRecipients(campaignId, identity);
    const { visibility, recipients, stale } = audiencePlan(group, people, head.record);
    if (!stale) continue;
    const held = new Set(head.handle.holders ?? []);
    const left = [...held].some((user) => !recipients.some(({ userId }) => userId === user));
    // All is covered again: who comes now learns nothing of the map
    const readers = empty ? recipients.filter(({ userId }) => held.has(userId)) : recipients;
    if (empty && !left) continue;
    try {
      const payload = left ? withNewKey(head.payload, await oldestKey(campaignId, view, head.payload), bytesToBase64(generateRawAesKey())) : head.payload;
      const selected = visibility === 'selected' && readers.length > 0;
      await saveWithRetry(() => saveCampaignContent(VIEW_CONTENT, { campaignId, kind: 'map_view', visibility: selected ? 'selected' : 'gm', payload, previous: head.handle, rekey: true, ...(selected ? { recipients: readers } : {}) }, keys, identity));
    } catch (err) {
      // Another DM's browser does the same; whoever left another group must not wait for this one
      if (err instanceof ContentSaveError || !isFogConflict(err)) failures.push(err);
    }
  }
  if (failures.length > 0) throw new AggregateError(failures, 'views of groups');
}

/** From here on keys are looked through before another one is added */
const KEYS_MANY = 50;

/** Number of the first key a picture of the view may still use */
async function oldestKey(campaignId: string, view: string, { first, keys }: ViewHead): Promise<number> {
  if (keys.length < KEYS_MANY) return first;
  const [state] = await fetchViews(campaignId, [view]);
  const last = first + keys.length - 1;
  if (!state) return last;
  const seen = await openView(keys, campaignId, view, state);
  return seen ? seen.files.reduce((least, { key }) => Math.min(least, key), last) : first;
}
