/**
 * What rarely happens to campaign keys, apart from `keys.ts` so that no page
 * loads it for nothing: a copy that does not open is set aside while another
 * member holds the key, and a campaign whose key nobody holds any more
 * starts over with a new one.
 */
import { bool, looseObject } from '../api/wire';
import type { Identity } from '../crypto/identity';
import { CAMPAIGN_KEY_KINDS, type CampaignKeyKind } from '../../types/database.types';
import { campaignKeysUrl } from './invites';
import { createKey } from './keyRotation';
import { CampaignKeyError, ensureCampaignKeys, fetchCampaignKeyState, isLost, request, type LoadedKeyState } from './keys';

/** Asks for new copies of those that don't open; returns the kinds nobody can deliver */
export async function setAsideBroken(state: LoadedKeyState, broken: readonly CampaignKeyKind[]): Promise<CampaignKeyKind[]> {
  const left: CampaignKeyKind[] = [];
  for (const keyKind of broken) {
    if (!state.heldByOthers?.includes(keyKind)) {
      left.push(keyKind);
      continue;
    }
    try {
      const { setAside } = await request(campaignKeysUrl(state.campaignId), { method: 'POST', body: JSON.stringify({ action: 'set-aside', keyKind }) }, looseObject({ setAside: bool }));
      if (!setAside) left.push(keyKind);
    } catch (err) {
      if (!(err instanceof CampaignKeyError)) throw err;
      console.error('[campaign-keys] Setting a copy aside failed:', err.status);
      left.push(keyKind);
    }
  }
  return left;
}

/**
 * A new start for the keys nobody holds any more (DM roles, only on their
 * own wish): new content can be sealed again, what the old keys sealed stays
 * closed. Views load again by themselves once the keys are opened.
 */
export async function restartCampaignKeys(campaignId: string, identity: Identity): Promise<void> {
  const state = await fetchCampaignKeyState(campaignId);
  if (!state.isDm) return;
  for (const keyKind of CAMPAIGN_KEY_KINDS) if (isLost(state, keyKind)) await createKey(state, keyKind, identity, 'restart');
  await ensureCampaignKeys(campaignId, identity);
}
