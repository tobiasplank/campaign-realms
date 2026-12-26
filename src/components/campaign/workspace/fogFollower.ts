/** Keeps what groups see of maps with fog in line in the background (plan 20261225_plan_map_fog.md); loads only where a map has fog */
import type { CampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';
import { refreshViews } from '../../../lib/maps/fog/refresh';
import { reconcileViewAudiences } from '../../../lib/maps/fog/store';

/** What was in line, by campaign; ids and revisions only */
const checked = new Map<string, Map<string, string>>();

export async function followFog(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<void> {
  const seen = checked.get(campaignId) ?? new Map<string, string>();
  checked.set(campaignId, seen);
  // The keys first: whoever left must not wait for new pictures
  await reconcileViewAudiences({ campaignId, keys, identity });
  await refreshViews({ campaignId, keys, identity }, seen);
}
