/**
 * Keeps the views of groups in line with their map (plan
 * 20261225_plan_map_fog.md, step 4): a new title, look, grid or picture, and
 * above all a place that is hidden now. Runs in every browser of a DM role
 * (`AudienceAutomat`); what a view shows of the map stays as it is.
 */
import type { CampaignContentKind } from '../../../types/database.types';
import { fetchContentOutline } from '../../campaignContent/client';
import { loadMaps } from '../marksStore';
import { fetchFogGroups, fetchViewList, fetchViews } from './client';
import { openView } from './seal';
import { isFogConflict, isFogged, isNoRoom, loadGroupFogs, pictureOf, storeFogs, viewOf, type FogAccess, type FoggedMap, type GroupFog } from './store';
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
  /** When there was no room for the new pictures of a view: making them anew at every signal would only cost time */
  roomless: Map<string, number>;
}
export const newMemory = (): RefreshMemory => ({ checked: new Map(), roomless: new Map() });
const ROOM_AGAIN_MS = 600_000;

/** One map; answers what failed. `now` in milliseconds. */
async function refreshMap(access: FogAccess, map: FoggedMap, views: readonly string[], { checked, roomless }: RefreshMemory, now: number): Promise<unknown[]> {
  for (let tries = 1; ; tries += 1) {
    const shown = new Map((await fetchViewList(access.campaignId)).map(({ id, revision }) => [id, revision]));
    const state = [map.map.handle.revision, ...views.map((view) => `${view} ${shown.get(view) ?? 0}`).sort()].join();
    if (checked.get(map.id) === state) return [];
    const old = await outdated(access, map, (await loadGroupFogs(access, map)).fogs, shown);
    if (old.length === 0) {
      checked.set(map.id, state);
      return [];
    }
    const failures: unknown[] = [];
    // One by one: a hidden place leaves the other groups even when one fails
    for (const { group, told } of old) {
      const { view, fog: { wanted } } = group;
      try {
        let before = group;
        // What the map says first, with the pictures there are: a hidden place must not wait for new ones
        if (told) [before] = await storeFogs(access, map, [{ group: group.group, before, wanted, told: true, still: true }]);
        const again = roomless.get(view);
        if (before.fog.picture === pictureOf(map.map.payload) || (again !== undefined && now < again)) continue;
        await storeFogs(access, map, [{ group: group.group, before, wanted, told: true }]);
        roomless.delete(view);
      } catch (err) {
        if (isNoRoom(err)) roomless.set(view, now + ROOM_AGAIN_MS);
        failures.push(err);
      }
    }
    if (!failures.some(isFogConflict) || tries >= TRIES_MAX) return failures;
  }
}

/** Every map and every group on its own; what failed is thrown at the end */
export async function refreshViews(access: FogAccess, memory: RefreshMemory, now: number): Promise<void> {
  const { campaignId, keys, identity } = access;
  if (!(await fetchContentOutline(campaignId)).some(({ kind }) => kind === VIEW)) return;
  const groups = await fetchFogGroups(campaignId);
  if (groups.length === 0) return;
  const failures: unknown[] = [];
  for (const map of (await loadMaps(campaignId, keys, identity)).maps) {
    const views = groups.filter((group) => group.map === map.id).map(({ view }) => view);
    if (views.length === 0 || !isFogged(map)) continue;
    failures.push(...(await refreshMap(access, map, views, memory, now).catch((err: unknown) => [err])));
  }
  if (failures.length > 0) throw new AggregateError(failures, 'maps with fog');
}
