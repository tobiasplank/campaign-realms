/**
 * Fog on maps between browser and server (plan 20261225_plan_map_fog.md,
 * section 3): the fogs of a map for DM roles, the views for everyone who may
 * read them.
 */
import { fetchWire } from '../../api/client';
import { arr, int, looseObject, obj, str } from '../../api/wire';
import { MAPS_AT_ONCE, VIEWS_AT_ONCE, type LiftFog, type SealedFog } from './wire';

export class FogRequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'FogRequestError';
    this.status = status;
  }
}

const toError = (status: number, message: string | undefined) => new FogRequestError(status, message ?? '');
const fogsOf = (campaignId: string) => `/api/campaigns/${campaignId}/map-fogs`;
const viewsOf = (campaignId: string) => `/api/campaigns/${campaignId}/map-views`;

/** Asks for `size` ids at a time, one request after the other */
async function inParts<T>(ids: readonly string[], size: number, ask: (some: readonly string[]) => Promise<T[]>): Promise<T[]> {
  const all: T[] = [];
  for (let start = 0; start < ids.length; start += size) all.push(...(await ask(ids.slice(start, start + size))));
  return all;
}

const sealed = { revision: int, iv: str, ciphertext: str };
const parseFogs = looseObject({ fogs: arr(obj({ view: str, group: str, ...sealed })) });
const parseFogsOfMaps = looseObject({ fogs: arr(obj({ view: str, map: str, group: str, ...sealed })) });
const parseGroups = looseObject({ fogs: arr(obj({ view: str, map: str, group: str })) });
const parseList = looseObject({ views: arr(obj({ id: str, revision: int })) });
const parseViews = looseObject({ views: arr(obj({ id: str, ...sealed })) });

/** The sealed fogs of one map */
export const fetchFogs = async (campaignId: string, mapId: string) => (await fetchWire(`${fogsOf(campaignId)}?map=${mapId}`, undefined, parseFogs, toError, { requireSuccess: true })).fogs;
/** The sealed fogs of several maps, a few requests for all */
export const fetchFogsOf = async (campaignId: string, mapIds: readonly string[]) =>
  inParts(mapIds, MAPS_AT_ONCE, async (ids) => (await fetchWire(`${fogsOf(campaignId)}?maps=${ids.join(',')}`, undefined, parseFogsOfMaps, toError, { requireSuccess: true })).fogs);
/** Which group each view of the campaign belongs to */
export const fetchFogGroups = async (campaignId: string) => (await fetchWire(fogsOf(campaignId), undefined, parseGroups, toError, { requireSuccess: true })).fogs;
/** Views the caller may read that show something */
export const fetchViewList = async (campaignId: string) => (await fetchWire(viewsOf(campaignId), undefined, parseList, toError, { requireSuccess: true })).views;
/** Their states */
export const fetchViews = async (campaignId: string, all: readonly string[]) =>
  inParts(all, VIEWS_AT_ONCE, async (ids) => (await fetchWire(`${viewsOf(campaignId)}?ids=${ids.join(',')}`, undefined, parseViews, toError, { requireSuccess: true })).views);

export const sendFogs = async (campaignId: string, mapId: string, groups: readonly SealedFog[]): Promise<void> => void (await fetchWire(fogsOf(campaignId), { method: 'PUT', body: JSON.stringify({ mapId, groups }) }, looseObject({}), toError, { requireSuccess: true }));
export const sendLift = async (campaignId: string, lift: LiftFog): Promise<void> => void (await fetchWire(fogsOf(campaignId), { method: 'POST', body: JSON.stringify({ action: 'lift', ...lift }) }, looseObject({}), toError, { requireSuccess: true }));
