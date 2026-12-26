/** Keeps what groups see of maps with fog in line in the background (plan 20261225_plan_map_fog.md); loads only where a map has fog */
import type { CampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';
import { newMemory, refreshViews, type RefreshMemory } from '../../../lib/maps/fog/refresh';
import { isNoRoom, reconcileViewAudiences } from '../../../lib/maps/fog/store';

/** By campaign; ids, revisions and times only */
const memories = new Map<string, RefreshMemory>();

/** Answers whether trying again soon can help: room for pictures doesn't come by waiting */
export async function followFog(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<boolean> {
  const memory = memories.get(campaignId) ?? newMemory();
  memories.set(campaignId, memory);
  const access = { campaignId, keys, identity };
  const failures: unknown[] = [];
  const keep = (err: unknown) => void failures.push(...(err instanceof AggregateError ? (err.errors as unknown[]) : [err]));
  // The keys first: whoever left must not wait for new pictures, and neither for the other
  await reconcileViewAudiences(access).catch(keep);
  await refreshViews(access, memory, performance.now()).catch(keep);
  for (const err of failures) console.error('[maps] Following maps with fog failed:', err instanceof Error ? err.name : 'unknown');
  return failures.some((err) => !isNoRoom(err));
}
