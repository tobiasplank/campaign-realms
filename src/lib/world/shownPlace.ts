/**
 * Name of the place characters are at, for the head of the campaign's overview
 * (redesign, stage 5). A file of its own, loaded once the keys are open: the
 * page stands without the world register.
 */
import { fetchMemberships } from '../campaign/parties';
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { loadWhereabouts, loadWorldNodes } from './index';
import { sharedPlace } from './whereabouts';

/** Null while they are apart, have no place, or are where this reader can't look */
export async function shownPlace(campaignId: string, characterIds: readonly string[], keys: CampaignKeys, identity: Identity): Promise<string | null> {
  if (characterIds.length === 0) return null;
  const [{ whereabouts }, memberships] = await Promise.all([loadWhereabouts(campaignId, keys, identity), fetchMemberships(campaignId)]);
  const place = sharedPlace(characterIds, whereabouts, memberships);
  if (!place) return null;
  return (await loadWorldNodes(campaignId, keys, identity)).find((node) => node.id === place)?.payload.title ?? null;
}
