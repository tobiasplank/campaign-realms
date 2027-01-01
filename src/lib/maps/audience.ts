/**
 * Who sees a map (plan 09, building plan 7): everyone, parties and single
 * characters, or DM roles only, as with shops and wiki entries. The picture
 * keeps its key: what a browser already has can't be taken back, but the
 * server gives the files only to those who may read the map now.
 */
import type { CampaignKeys } from '../campaign/keys';
import { fetchContentOutline, saveCampaignContent } from '../campaignContent/client';
import { saveWithRetry } from '../campaignContent/library';
import { leavesAlone } from '../campaignContent/runs';
import type { Identity } from '../crypto/identity';
import type { CampaignContentVisibility } from '../../types/database.types';
import { DM_ONLY } from '../wiki/audience';
import { audiencePlan, fetchWikiRecipients, mayHaveAudience, type WikiRecipients } from '../wiki/store';
import { MAP_CONTENT } from './kinds';
import type { MapPayload } from './map';
import { loadMaps, type OpenMap } from './marksStore';

export type MapAudience = { shownTo: 'party' | 'gm' } | { shownTo: 'selected'; audience: string };

/** What a DM role chose; the row itself may still wait for the keys of a player */
export function audienceOf({ map }: OpenMap): MapAudience {
  if (map.payload.audience) return { shownTo: 'selected', audience: map.payload.audience };
  return { shownTo: map.handle.visibility === 'party' ? 'party' : 'gm' };
}

interface Target {
  visibility: CampaignContentVisibility;
  recipients?: ReturnType<typeof audiencePlan>['recipients'];
}

const store = (campaignId: string, { map }: OpenMap, payload: MapPayload, { visibility, recipients }: Target, keys: CampaignKeys, identity: Identity) =>
  saveWithRetry(() => saveCampaignContent(MAP_CONTENT, { campaignId, kind: 'map', visibility, payload, previous: map.handle, rekey: true, ...(recipients ? { recipients } : {}) }, keys, identity));

export async function saveMapAudience(campaignId: string, open: OpenMap, next: MapAudience, keys: CampaignKeys, identity: Identity): Promise<void> {
  const { audience: _before, ...payload } = open.map.payload;
  // Nobody chosen is the same as hidden
  if (next.shownTo !== 'selected' || next.audience === DM_ONLY) {
    await store(campaignId, open, payload, { visibility: next.shownTo === 'party' ? 'party' : 'gm' }, keys, identity);
    return;
  }
  const { visibility, recipients } = audiencePlan(next.audience, await fetchWikiRecipients(campaignId, identity), open.map.record ?? null);
  await store(campaignId, open, { ...payload, audience: next.audience }, visibility === 'selected' ? { visibility, recipients } : { visibility }, keys, identity);
}

/** Maps for parties and characters follow who belongs to them (`AudienceAutomat`) */
export async function reconcileMapAudiences(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<void> {
  // A map whose players had no keys yet is a row for DM roles only, so every map may have an audience
  if (!(await fetchContentOutline(campaignId)).some((row) => row.kind === 'map' && (mayHaveAudience(row) || row.visibility === 'gm'))) return;
  const { maps } = await loadMaps(campaignId, keys, identity);
  const chosen = maps.filter(({ map }) => map.payload.audience);
  if (chosen.length === 0) return;
  const people: WikiRecipients = await fetchWikiRecipients(campaignId, identity);
  for (const open of chosen) {
    const { visibility, recipients, stale } = audiencePlan(open.map.payload.audience ?? DM_ONLY, people, open.map.record ?? null);
    const target = visibility === 'selected' ? { visibility, recipients } : { visibility };
    if (!stale || (await leavesAlone([open.map.handle], open.map.handle, target))) continue;
    await store(campaignId, open, open.map.payload, target, keys, identity);
  }
}
