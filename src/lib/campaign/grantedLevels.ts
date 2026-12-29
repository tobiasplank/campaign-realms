/**
 * Levels DM roles grant on the character sheet in campaigns with milestones,
 * and take back while the player hasn't levelled up yet (pure rules:
 * `changeGrantedLevel`). The sheet is read again around taking back, because
 * the player may level up while the DM's page still shows the old level.
 */
import { uuidV7 } from '../crypto/campaignContent';
import type { Identity } from '../crypto/identity';
import { changeGrantedLevel } from './advancements';
import { loadAdvancementRequests, loadLedger, notifyAdvancement, pendingOf, updateLedger, type StandingInput } from './advancementStore';
import type { CampaignKeys } from './keys';
import { sheetLevels } from './trustedEntries';

/** `changed`: it stood elsewhere than the page showed; `leveled`: the sheet already has the level that should go */
export type GrantOutcome = 'done' | 'changed' | 'leveled';

/** DM roles: grants a level up to `to`, or takes a granted one back while the sheet doesn't have it yet */
export async function setGrantedLevel(input: StandingInput & { from: number; to: number; reason: string }, keys: CampaignKeys, identity: Identity): Promise<GrantOutcome> {
  const { campaignId, characterId, level, from, to } = input;
  const back = to < from;
  const reached = async () => back && ((await sheetLevels(campaignId, [characterId], keys)).get(characterId) ?? level) > to;
  if (await reached()) return 'leveled';
  const [ledger, requests] = await Promise.all([loadLedger(campaignId, keys, identity), loadAdvancementRequests(campaignId, keys, identity)]);
  const meta = { id: uuidV7(), at: new Date().toISOString(), by: identity.userId, reason: input.reason.trim() };
  let changed = false;
  await updateLedger(campaignId, keys, identity, ledger, (current) => {
    const next = changeGrantedLevel(current, { characterId, sheetLevel: level, from, to }, pendingOf(current, requests, input), meta);
    changed = next !== current;
    return next;
  });
  if (!changed) return 'changed';
  if (!back) {
    await notifyAdvancement(campaignId, 'level_granted', [characterId]);
    return 'done';
  }
  // The player may have saved the level up in the same moment. It is taken back by now, so a failed look is no failure
  const meanwhile = await reached().catch((err) => {
    console.error('[advancement] Reading the sheet after taking a level back failed:', err);
    return false;
  });
  return meanwhile ? 'leveled' : 'done';
}
