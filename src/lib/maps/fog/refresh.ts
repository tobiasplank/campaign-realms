/**
 * Keeps the views of groups in line with their map (plan
 * 20261225_plan_map_fog.md, step 4): a new title, look, grid or picture, and
 * above all a place that is hidden now. Runs in every browser of a DM role
 * (`AudienceAutomat`); what a view shows of the map stays as it is.
 */
import type { CampaignContentKind } from '../../../types/database.types';
import { watchChanges } from '../../api/shared';
import { fetchContentOutline } from '../../campaignContent/client';
import { loadMaps } from '../marksStore';
import { fetchFogGroups, fetchViewList, fetchViews } from './client';
import { openView } from './seal';
import { isFogConflict, isFogged, isNoRoom, loadGroupFogs, newestMap, pictureOf, reconcileViewAudiences, storeFogs, viewOf, type FogAccess, type FoggedMap, type GroupFog } from './store';
import { parseMapView, viewJson, type MapViewPayload } from './view';

const VIEW: CampaignContentKind = 'map_view';
/** Another DM's browser may do the same at the same moment */
const TRIES_MAX = 3;

/** Read back as players read it, so that two equal views give the same text */
function textOf(view: MapViewPayload | null): string {
  const read = view && parseMapView(viewJson(view));
  return read ? JSON.stringify(viewJson(read)) : '';
}

interface Outdated {
  group: GroupFog;
  /** Title, places, look or grid are others; otherwise only the picture is */
  told: boolean;
}

/** Fogs whose players hold something else than the map says now */
async function outdated({ campaignId }: FogAccess, map: FoggedMap, fogs: readonly GroupFog[], shown: ReadonlyMap<string, number>): Promise<Outdated[]> {
  const ids = fogs.map(({ view }) => view).filter((view) => shown.has(view));
  const states = new Map((ids.length > 0 ? await fetchViews(campaignId, ids) : []).map((state) => [state.id, state]));
  const { payload } = map.map;
  const checked = await Promise.all(
    fogs.map(async (group) => {
      const { view, head, fog } = group;
      const state = states.get(view);
      if (!state) return [];
      const now = await openView(head.payload.keys, campaignId, view, state);
      const told = textOf(now) !== textOf(viewOf(payload, fog.stored, fog.files));
      return told || fog.picture !== pictureOf(payload) ? [{ group, told }] : [];
    }),
  );
  return checked.flat();
}

/** What a browser remembers between two runs, so that most of them only ask for lists */
export interface RefreshMemory {
  /** State of a map that was in line, by its id */
  checked: Map<string, string>;
  /** Until when a view waits because there was no room for its new pictures: making them anew at every signal would only cost time */
  roomless: Map<string, number>;
}
export const newMemory = (): RefreshMemory => ({ checked: new Map(), roomless: new Map() });
const ROOM_AGAIN_MS = 600_000;

/** What hides a place or takes somebody out of a group. Of this page's own writes those of content count: the pictures themselves are none. */
const HIDING = { tables: ['campaign_content', 'campaign_members', 'campaign_party_members', 'characters'], writes: ['content'] } as const;
/** Without a live stream everything may have changed at any time */
const LOOK_AGAIN_MS = 5_000;

interface Behind {
  map: FoggedMap;
  group: GroupFog;
}

/** Tells players of one map what it says now, with the pictures there are; answers whose pictures are old, and what failed */
async function tellMap(access: FogAccess, first: FoggedMap, views: readonly string[], { checked }: RefreshMemory): Promise<{ behind: Behind[]; failures: unknown[] }> {
  let map = first;
  for (let tries = 1; ; tries += 1) {
    const shown = new Map((await fetchViewList(access.campaignId)).map(({ id, revision }) => [id, revision]));
    const state = [map.map.handle.revision, ...views.map((view) => `${view} ${shown.get(view) ?? 0}`).sort()].join();
    if (checked.get(map.id) === state) return { behind: [], failures: [] };
    const old = await outdated(access, map, (await loadGroupFogs(access, map)).fogs, shown);
    if (old.length === 0) {
      checked.set(map.id, state);
      return { behind: [], failures: [] };
    }
    const [behind, failures]: [Behind[], unknown[]] = [[], []];
    // One by one: a hidden place leaves the other groups even when one fails
    for (const { group, told } of old) {
      try {
        const [now] = told ? await storeFogs(access, map, [{ group: group.group, before: group, wanted: group.fog.wanted, told: true, still: true }]) : [group];
        if (now.fog.picture !== pictureOf(map.map.payload)) behind.push({ map, group: now });
      } catch (err) {
        failures.push(err);
      }
    }
    if (!failures.some(isFogConflict) || tries >= TRIES_MAX) return { behind, failures };
    // Another browser was faster, perhaps with another map: never again with the old one
    const newest = await newestMap(access, map);
    if (!newest) return { behind: [], failures: [] };
    map = newest;
  }
}

async function tellAll(access: FogAccess, memory: RefreshMemory): Promise<{ behind: Behind[]; failures: unknown[] }> {
  const { campaignId, keys, identity } = access;
  const groups = await fetchFogGroups(campaignId);
  const all: { behind: Behind[]; failures: unknown[] } = { behind: [], failures: [] };
  if (groups.length === 0) return all;
  for (const map of (await loadMaps(campaignId, keys, identity)).maps) {
    const views = groups.filter((group) => group.map === map.id).map(({ view }) => view);
    if (views.length === 0 || !isFogged(map)) continue;
    const { behind, failures } = await tellMap(access, map, views, memory).catch((err: unknown) => ({ behind: [], failures: [err] }));
    all.behind.push(...behind);
    all.failures.push(...failures);
  }
  return all;
}

/**
 * What the maps say first, for every group of every map; then the pictures of
 * one group after the other, and before each of them again what the maps say
 * by then. While they are made it looks up as soon as a signal tells of a
 * change: a place hidden then goes at once from every view, and whoever left a
 * group is locked out, without letting go of the pictures. What failed is thrown at the end. `now` in milliseconds.
 */
export async function refreshViews(access: FogAccess, memory: RefreshMemory, now: number): Promise<void> {
  if (!(await fetchContentOutline(access.campaignId)).some(({ kind }) => kind === VIEW)) return;
  const { roomless } = memory;
  const unmade: unknown[] = [];
  const tries = new Map<string, number>();
  const watch = watchChanges({ campaignId: access.campaignId, ...HIDING });
  let looked = -Infinity;
  /** Answers the fogs of the map as they are now, or null when nothing happened */
  const lookUp = async (map: FoggedMap): Promise<readonly GroupFog[] | null> => {
    if (performance.now() - looked < LOOK_AGAIN_MS || !watch.changed()) return null;
    looked = performance.now();
    // What fails here is tried again, and told, once the pictures are done
    await reconcileViewAudiences(access).catch(() => undefined);
    await tellAll(access, memory);
    return (await loadGroupFogs(access, map)).fogs;
  };
  const runAll = async () => {
    for (;;) {
      const { behind, failures } = await tellAll(access, memory);
      const next = behind.find(({ group: { view } }) => (tries.get(view) ?? 0) < TRIES_MAX && now >= (roomless.get(view) ?? -Infinity));
      if (!next) {
        failures.push(...unmade);
        if (failures.length > 0) throw new AggregateError(failures, 'maps with fog');
        return;
      }
      const { map, group } = next;
      const tried = (tries.get(group.view) ?? 0) + 1;
      try {
        await storeFogs(access, map, [{ group: group.group, before: group, wanted: group.fog.wanted, told: true }], () => lookUp(map));
        roomless.delete(group.view);
        tries.set(group.view, TRIES_MAX);
      } catch (err) {
        const again = isFogConflict(err) && tried < TRIES_MAX;
        tries.set(group.view, again ? tried : TRIES_MAX);
        if (isNoRoom(err)) roomless.set(group.view, now + ROOM_AGAIN_MS);
        if (!again) unmade.push(err);
      }
    }
  };
  try {
    await runAll();
  } finally {
    watch.stop();
  }
}
