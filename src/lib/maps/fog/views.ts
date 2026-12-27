/**
 * Maps with fog as players see them (plan 20261225_plan_map_fog.md, section
 * 2): the views their browser may read, opened and put together. Somebody in
 * two groups sees both views of a map as one.
 */
import type { CampaignKeys } from '../../campaign/keys';
import { fetchCampaignContent, openCampaignContent } from '../../campaignContent/client';
import type { Identity } from '../../crypto/identity';
import { VIEW_CONTENT } from '../kinds';
import type { MapGridSettings, MapPayload, MapPlace } from '../map';
import { sceneOfViews, type MapScene } from '../view/scene';
import { fetchViews } from './client';
import { openView } from './seal';
import type { MapViewPayload, ViewHead, ViewMask } from './view';

type SeenHead = Pick<ViewHead, 'first'> & { id: string; keys: readonly string[] };

export interface OpenedView {
  /** Id of the head */
  id: string;
  first: number;
  keys: readonly string[];
  /** Another one with every storing */
  version: string;
  payload: MapViewPayload;
}

/** A map as far as somebody sees it */
export interface SeenMap {
  /** The same for everyone who sees a part of this map */
  id: string;
  title: string;
  north: number;
  /** Counted in the scene, as the places */
  grid: MapGridSettings | null;
  cell: MapPayload['cell'];
  places: MapPlace[];
  scene: MapScene;
  /** The views it is put together from, where figures and moves are found */
  views: readonly (SeenHead & { mask: ViewMask })[];
  /** Changes with what is seen of it */
  version: string;
}

export async function openViews(campaignId: string, heads: readonly SeenHead[]): Promise<{ views: OpenedView[]; locked: number }> {
  const views: OpenedView[] = [];
  let locked = 0;
  const byId = new Map(heads.map((head) => [head.id, head]));
  await Promise.all(
    (await fetchViews(campaignId, [...byId.keys()])).map(async (state) => {
      const head = byId.get(state.id);
      const payload = head && (await openView(head.keys, campaignId, state.id, state));
      if (head && payload) views.push({ ...head, version: state.iv, payload });
      else locked += 1;
    }),
  );
  return { views, locked };
}

/** Parts of the same map become one; the first group's title and look count */
export function seenMaps(views: readonly OpenedView[]): SeenMap[] {
  const maps = new Map<string, OpenedView[]>();
  for (const view of [...views].sort((a, b) => (a.id < b.id ? -1 : 1))) maps.set(view.payload.sheet, [...(maps.get(view.payload.sheet) ?? []), view]);
  return [...maps].map(([sheet, parts]) => {
    const [{ payload }] = parts;
    const scene = sceneOfViews(sheet, parts.map(({ id, first, keys, payload: { mask, look, files } }) => ({ id, first, keys, mask, look, files })));
    const places = new Map(parts.flatMap((part) => part.payload.places).map((place) => [place.id, place]));
    const grid = payload.grid && { ...payload.grid, originX: payload.grid.originX - scene.start.x, originY: payload.grid.originY - scene.start.y };
    return { id: sheet, title: payload.title, north: payload.north, grid, cell: payload.cell, scene, views: parts.map(({ id, first, keys, payload: { mask } }) => ({ id, first, keys, mask })), version: parts.map(({ version }) => version).join(' '), places: [...places.values()].map((place) => ({ ...place, x: place.x - scene.start.x, y: place.y - scene.start.y })) };
  });
}

/** All maps with fog the caller sees something of. A view that is just being replaced counts as `locked`. */
export async function loadSeenMaps(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<{ maps: SeenMap[]; locked: number }> {
  const heads: SeenHead[] = [];
  let closed = 0;
  await Promise.all(
    (await fetchCampaignContent(campaignId, ['map_view'])).map(async (record) => {
      const result = await openCampaignContent(VIEW_CONTENT, record, keys, identity).catch(() => null);
      if (result?.ok) heads.push({ id: record.id, first: result.value.payload.first, keys: result.value.payload.keys });
      else closed += 1;
    }),
  );
  if (heads.length === 0) return { maps: [], locked: closed };
  const { views, locked } = await openViews(campaignId, heads);
  return { maps: seenMaps(views), locked: locked + closed };
}
