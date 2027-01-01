/**
 * What rarely happens to campaign keys, apart from `keys.ts` so that no page
 * loads it for nothing: a copy that does not open is set aside while another
 * member holds the key, and a campaign whose key nobody holds any more
 * starts over with a new one, also when the only copy left does not open.
 * After a take-over the DM key starts over by itself where it is gone.
 */
import { bool, looseObject } from '../api/wire';
import type { Identity } from '../crypto/identity';
import { CAMPAIGN_KEY_KINDS, type CampaignKeyKind } from '../../types/database.types';
import { campaignKeysUrl } from './invites';
import { createKey } from './keyRotation';
import { CampaignKeyError, ensureCampaignKeys, fetchCampaignKeyState, isLost, openOwnKeys, request, type LoadedKeyState } from './keys';

/** Asks for new copies of those that don't open; returns the kinds nobody can deliver (`broken`) and those another member holds although no new copy will come (`held`) */
export async function setAsideBroken(state: LoadedKeyState, unopened: readonly CampaignKeyKind[]): Promise<Record<'broken' | 'held', CampaignKeyKind[]>> {
  const broken: CampaignKeyKind[] = [];
  const held: CampaignKeyKind[] = [];
  // Without an answer about the others neither is known: the keys are waited for, and a new start is not offered
  if (state.heldByOthers === null) return { broken, held };
  for (const keyKind of unopened) {
    if (!state.heldByOthers.includes(keyKind)) {
      broken.push(keyKind);
      continue;
    }
    try {
      const { setAside } = await request(campaignKeysUrl(state.campaignId), { method: 'POST', body: JSON.stringify({ action: 'set-aside', keyKind }) }, looseObject({ setAside: bool }));
      if (!setAside) held.push(keyKind);
    } catch (err) {
      if (!(err instanceof CampaignKeyError)) throw err;
      console.error('[campaign-keys] Setting a copy aside failed:', err.status);
      held.push(keyKind);
    }
  }
  return { broken, held };
}

/**
 * A new start for the keys nobody holds any more, or of which the caller has
 * the only copy and can't open it (DM roles, only on their own wish): new
 * content can be sealed again, what the old keys sealed stays closed. Views
 * load again by themselves once the keys are opened.
 */
export async function restartCampaignKeys(campaignId: string, identity: Identity): Promise<void> {
  const state = await fetchCampaignKeyState(campaignId);
  if (!state.isDm) return;
  // Without an answer about the others, a new start could shut them out
  if (state.heldByOthers === null) throw new CampaignKeyError(503, 'Who else holds the keys is unknown');
  const { broken } = await openOwnKeys(state, identity);
  for (const keyKind of CAMPAIGN_KEY_KINDS) {
    const damaged = broken.includes(keyKind) && !state.heldByOthers.includes(keyKind);
    if (damaged || isLost(state, keyKind)) await createKey(state, keyKind, identity, 'restart');
  }
  await ensureCampaignKeys(campaignId, identity);
}

/**
 * Right after a take-over: makes a new DM key when the old one went with the
 * account of the former owner. The server only allows it while nobody has a
 * copy of any version, former members included. Otherwise nothing changes,
 * and `KeyNotice` says what to do. Returns whether there is a new key.
 */
export async function replaceLostDmKey(campaignId: string, identity: Identity): Promise<boolean> {
  const state = await fetchCampaignKeyState(campaignId);
  if (!state.isDm || !isLost(state, 'dm')) return false;
  try {
    await createKey(state, 'dm', identity, 'replace-lost');
    return true;
  } catch (err) {
    // Somebody still has a copy, or there is a new key by now
    if (err instanceof CampaignKeyError && err.status === 409) return false;
    throw err;
  }
}
