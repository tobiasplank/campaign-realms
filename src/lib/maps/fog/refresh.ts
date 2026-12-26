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
import { isFogConflict, isFogged, loadGroupFogs, pictureOf, storeFogs, viewOf, type FogAccess, type FoggedMap, type GroupFog } from './store';
import { parseMapView, viewJson, type MapViewPayload } from './view';

const VIEW: CampaignContentKind = 'map_view';
/** Another DM's browser may do the same at the same moment */
const TRIES_MAX = 3;

/** Read back as players read it, so that two equal views give the same text */
function textOf(view: MapViewPayload | null): string {
  const read = view && parseMapView(viewJson(view));
  return read ? JSON.stringify(viewJson(read)) : '';
}

/** Fogs whose players hold something else than the map says now */
async function outdated({ campaignId }: FogAccess, map: FoggedMap, fogs: readonly GroupFog[], shown: ReadonlyMap<string, number>): Promise<GroupFog[]> {
  const ids = fogs.map(({ view }) => view).filter((view) => shown.has(view));
  const states = new Map((ids.length > 0 ? await fetchViews(campaignId, ids) : []).map((state) => [state.id, state]));
  const { payload } = map.map;
  const checked = await Promise.all(
    fogs.map(async (group) => {
      const { view, head, fog } = group;
      const state = states.get(view);
      if (!state) return [];
      const now = await openView(head.payload.keys, campaignId, view, state);
      return fog.picture === pictureOf(payload) && textOf(now) === textOf(viewOf(payload, fog.stored, fog.files)) ? [] : [group];
    }),
  );
  return checked.flat();
}

/** `checked` remembers what was in line, so that most runs only ask for lists */
export async function refreshViews(access: FogAccess, checked: Map<string, string>): Promise<void> {
  const { campaignId, keys, identity } = access;
  if (!(await fetchContentOutline(campaignId)).some(({ kind }) => kind === VIEW)) return;
  const groups = await fetchFogGroups(campaignId);
  if (groups.length === 0) return;
  const { maps } = await loadMaps(campaignId, keys, identity);
  for (const map of maps) {
    const views = groups.filter((group) => group.map === map.id).map(({ view }) => view);
    if (views.length === 0 || !isFogged(map)) continue;
    for (let tries = 1; ; tries += 1) {
      const shown = new Map((await fetchViewList(campaignId)).map(({ id, revision }) => [id, revision]));
      const state = [map.map.handle.revision, ...views.map((view) => `${view} ${shown.get(view) ?? 0}`).sort()].join();
      if (checked.get(map.id) === state) break;
      const old = await outdated(access, map, (await loadGroupFogs(access, map)).fogs, shown);
      if (old.length === 0) {
        checked.set(map.id, state);
        break;
      }
      try {
        // One by one: a hidden place leaves the first group even when the second fails
        for (const fog of old) await storeFogs(access, map, [{ group: fog.group, before: fog, wanted: fog.fog.wanted, told: true }]);
      } catch (err) {
        if (!isFogConflict(err) || tries >= TRIES_MAX) throw err;
        continue;
      }
      break;
    }
  }
}
