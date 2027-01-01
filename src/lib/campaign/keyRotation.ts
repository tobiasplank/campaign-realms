/**
 * Makes new campaign keys (the first version, and the change after a member
 * left or lost a DM role) and hands keys on to waiting members. Apart from
 * `keys.ts`, which every campaign page loads, because all of it is rare.
 */
import type { Identity } from '../crypto/identity';
import { campaignKeyCheck, deriveDmKeypair, generateCampaignKey, wrapCampaignKey, type DmKeypair } from '../crypto/campaignKeys';
import { unwrapContentKey, wrapContentKey, type ContentKeyContext } from '../crypto/campaignContent';
import { keyTrust } from '../crypto/keyTrust';
import { KeyWrapError, unwrapKeyForDm, unwrapKeyWithCampaignKey, wrapKeyForDm, wrapKeyWithCampaignKey, type KeyWrapContext } from '../crypto/keyWrap';
import { looseObject } from '../api/wire';
import { CAMPAIGN_KEY_KINDS, type CampaignKeyKind } from '../../types/database.types';
import { campaignKeysUrl } from './invites';
import {
  CampaignKeyError,
  fetchCampaignKeyState,
  openDmKeypair,
  openOwnKeys,
  request,
  type CampaignContentGrant,
  type CampaignGrant,
  type CampaignKeys,
  type CampaignKeyState,
  type LoadedKeyState,
} from './keys';

const MAX_KEYS_PER_REQUEST = 50;
const MAX_ROTATE_ATTEMPTS = 3;

interface RewrappedGrant {
  grantId: string;
  wrappedKey: string;
}

interface RewrappedGrants {
  rewrapped: RewrappedGrant[];
  rewrappedContent: RewrappedGrant[];
}

/**
 * Creates version `from + 1` of a key and keeps the caller's own copy. For a
 * rotation, `rewrap` re-wraps every campaign grant of that kind for the new
 * key; the server moves them in the same transaction. A `restart` re-wraps
 * nothing: nobody can open the old key any more. `replace-lost` is a restart
 * of the DM key that the server refuses while anybody has a copy left.
 */
export async function createKey(
  state: CampaignKeyState,
  keyKind: CampaignKeyKind,
  identity: Identity,
  rewrap?: 'restart' | 'replace-lost' | ((newKey: Uint8Array, newDmKeypair: DmKeypair | null) => Promise<RewrappedGrants>),
): Promise<void> {
  const fromVersion = state.versions[keyKind];
  const ctx = { campaignId: state.campaignId, keyKind, keyVersion: fromVersion + 1 };
  const key = generateCampaignKey();
  const dmKeypair = keyKind === 'dm' ? await deriveDmKeypair(key, state.campaignId, ctx.keyVersion) : null;
  const restarts = typeof rewrap === 'string';
  const grants = typeof rewrap === 'function' ? await rewrap(key, dmKeypair) : { rewrapped: [], rewrappedContent: [] };
  await request(campaignKeysUrl(state.campaignId), {
    method: 'POST',
    body: JSON.stringify({
      action: restarts ? rewrap : 'rotate',
      keyKind,
      fromVersion,
      keyCheck: await campaignKeyCheck(key, ctx),
      wrappedKey: await wrapCampaignKey(key, ctx, identity.userId, identity.publicKeys),
      ...(dmKeypair ? { dmPublicKeys: dmKeypair.publicKeys } : {}),
      ...(restarts ? {} : grants),
    }),
  }, looseObject({}));
}

/**
 * Rotates a key after a member left or lost a DM role. The caller needs the
 * current key: without it another DM has to rotate, or, when nobody holds it
 * any more, someone starts over on purpose (`restartCampaignKeys`, lostKeys.ts). Returns whether the
 * key was rotated.
 */
export async function rotateKey(
  state: CampaignKeyState,
  keyKind: CampaignKeyKind,
  identity: Identity,
  keys: CampaignKeys['keys'],
  dmKeypair: DmKeypair | null,
): Promise<boolean> {
  const recipientKind = keyKind === 'dm' ? 'campaign_gm' : 'campaign';
  const grants = state.grants.filter((grant) => grant.recipientKind === recipientKind);
  const contentGrants = state.contentGrants.filter((grant) => grant.recipientKind === recipientKind);
  const current = keys[keyKind];
  if (!current || (keyKind === 'dm' && !dmKeypair)) return false;

  // Open every section and content key before anything is sent; a damaged grant stops the rotation.
  const sectionKeys: { grant: CampaignGrant; ctx: KeyWrapContext; key: Uint8Array }[] = [];
  const contentKeys: { grant: CampaignContentGrant; ctx: ContentKeyContext; key: Uint8Array }[] = [];
  try {
    for (const grant of grants) {
      const ctx: KeyWrapContext = {
        characterId: grant.characterId,
        section: grant.section,
        keyVersion: grant.keyVersion,
        recipientKind,
        recipientId: state.campaignId,
      };
      const key =
        keyKind === 'dm'
          ? await unwrapKeyForDm(grant.wrappedKey, ctx, (dmKeypair as DmKeypair).privateKeys)
          : await unwrapKeyWithCampaignKey(grant.wrappedKey, ctx, current.key);
      sectionKeys.push({ grant, ctx, key });
    }
    for (const grant of contentGrants) {
      const ctx: ContentKeyContext = { contentId: grant.contentId, keyVersion: grant.keyVersion, recipientKind, recipientId: state.campaignId };
      const key = await unwrapContentKey(
        grant.wrappedKey,
        ctx,
        keyKind === 'dm' ? { privateKeys: (dmKeypair as DmKeypair).privateKeys } : { campaignKey: current.key },
      );
      contentKeys.push({ grant, ctx, key });
    }
  } catch (err) {
    if (!(err instanceof KeyWrapError)) throw err;
    console.error('[campaign-keys] A character or content grant can not be opened; the key is not rotated.');
    return false;
  }

  await createKey(state, keyKind, identity, async (newKey, newDmKeypair) => ({
    rewrapped: await Promise.all(
      sectionKeys.map(async ({ grant, ctx, key }) => ({
        grantId: grant.id,
        wrappedKey:
          keyKind === 'dm'
            ? await wrapKeyForDm(key, ctx, (newDmKeypair as DmKeypair).publicKeys)
            : await wrapKeyWithCampaignKey(key, ctx, newKey),
      })),
    ),
    rewrappedContent: await Promise.all(
      contentKeys.map(async ({ grant, ctx, key }) => ({
        grantId: grant.id,
        wrappedKey: await wrapContentKey(
          key,
          ctx,
          keyKind === 'dm' ? { publicKeys: (newDmKeypair as DmKeypair).publicKeys } : { campaignKey: newKey },
        ),
      })),
    ),
  }));
  return true;
}

/** Creates the keys a new or older campaign lacks (version 0) and returns the state with them */
export async function createMissingKeys(before: LoadedKeyState, identity: Identity): Promise<LoadedKeyState> {
  let state = before;
  for (let attempt = 0; attempt < MAX_ROTATE_ATTEMPTS && state.isDm; attempt += 1) {
    const missing = CAMPAIGN_KEY_KINDS.filter((keyKind) => state.versions[keyKind] === 0);
    if (missing.length === 0) break;
    try {
      for (const keyKind of missing) await createKey(state, keyKind, identity);
    } catch (err) {
      // Another DM created the key at the same moment: use theirs.
      if (!(err instanceof CampaignKeyError) || err.status !== 409) throw err;
    }
    state = await fetchCampaignKeyState(state.campaignId);
  }
  return state;
}

/**
 * Changes every key that is due and says which, with the state afterwards.
 * `refused`: one stays due, because the server refused it or no answer came.
 * The keys of the state then still open the campaign.
 */
export async function rotateDueKeys(before: LoadedKeyState, identity: Identity): Promise<{ state: LoadedKeyState; rotated: CampaignKeyKind[]; refused: boolean }> {
  let state = before;
  let refused = false;
  const rotated: CampaignKeyKind[] = [];
  for (let attempt = 0; attempt < MAX_ROTATE_ATTEMPTS && state.isDm; attempt += 1) {
    refused = false;
    const due = CAMPAIGN_KEY_KINDS.filter((keyKind) => state.rotation[keyKind] && state.versions[keyKind] > 0 && !rotated.includes(keyKind));
    if (due.length === 0) break;
    const current = await openOwnKeys(state, identity);
    const currentDm = await openDmKeypair(state, current.keys, current.waiting);
    let progressed = false;
    for (const keyKind of due) {
      try {
        if (!(await rotateKey(state, keyKind, identity, current.keys, currentDm))) continue;
        rotated.push(keyKind);
      } catch (err) {
        const status = err instanceof CampaignKeyError ? err.status : null;
        if (status !== 409) {
          console.error('[campaign-keys] Rotation failed:', status ?? err);
          refused = true;
          if (status !== null) continue;
        }
        // Another DM rotated, a character joined in between, or no answer came: fetch and retry.
      }
      progressed = true;
    }
    if (!progressed) break;
    try {
      state = await fetchCampaignKeyState(state.campaignId);
    } catch (err) {
      // Without a connection the state read before still opens the campaign
      if (err instanceof CampaignKeyError) throw err;
      return { state, rotated, refused: true };
    }
  }
  return { state, rotated, refused };
}

/**
 * Hands every key the caller holds to the members still waiting for it. A
 * delivery the server refuses never keeps the caller out: their own keys are
 * open, the others go on waiting and the next run tries again.
 */
export async function deliverKeys(state: CampaignKeyState, keys: CampaignKeys['keys'], identity: Identity): Promise<Pick<CampaignKeys, 'delivered' | 'keyChanges' | 'handoverFailed'>> {
  const deliveries = [];
  // Never hand keys to public keys that changed since this browser pinned them.
  const { trusted, changed } = keyTrust(identity.userId).screen(state.recipients);
  for (const recipient of trusted) {
    const held = keys[recipient.keyKind];
    if (!held || held.version !== recipient.keyVersion) continue;
    const ctx = { campaignId: state.campaignId, keyKind: recipient.keyKind, keyVersion: held.version };
    deliveries.push({
      userId: recipient.userId,
      keyKind: recipient.keyKind,
      keyVersion: held.version,
      wrappedKey: await wrapCampaignKey(held.key, ctx, recipient.userId, recipient.publicKeys),
    });
  }
  let delivered = 0;
  try {
    while (delivered < deliveries.length) {
      const next = deliveries.slice(delivered, delivered + MAX_KEYS_PER_REQUEST);
      await request(campaignKeysUrl(state.campaignId), { method: 'POST', body: JSON.stringify({ action: 'distribute', keys: next }) }, looseObject({}));
      delivered += next.length;
    }
  } catch (err) {
    console.error('[campaign-keys] Handing on keys failed:', err instanceof CampaignKeyError ? err.status : err);
    // 409: somebody changed the key meanwhile, and its signal starts the next run
    return { delivered, keyChanges: changed, handoverFailed: !(err instanceof CampaignKeyError && err.status === 409) };
  }
  return { delivered, keyChanges: changed, handoverFailed: false };
}
