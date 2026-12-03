/**
 * Campaign and DM keys in the browser (plan section 6.3, phase 8a).
 *
 * `ensureCampaignKeys` is called by every client that opens a campaign with
 * an unlocked identity:
 *   1. A DM role creates missing keys (version 0: new or older campaign).
 *   2. The caller unwraps their own copies and checks them against the
 *      campaign's key check. A copy that fails is discarded, so another
 *      member can deliver it again.
 *   3. The caller delivers every key they hold to members still waiting.
 * Keys stay in memory for the tab; nothing is stored unencrypted.
 */
import type { Identity } from '../crypto/identity';
import { campaignKeyCheck, deriveDmKeypair, generateCampaignKey, unwrapCampaignKey, wrapCampaignKey, type DmKeypair } from '../crypto/campaignKeys';
import type { HybridPublicKeys } from '../crypto/types';
import { KeyWrapError } from '../crypto/keyWrap';
import { CAMPAIGN_KEY_KINDS, type CampaignKeyKind } from '../../types/database.types';

export interface CampaignKeyRecipient {
  userId: string;
  keyKind: CampaignKeyKind;
  keyVersion: number;
  publicKeys: { x25519PublicKey: string; mlkemPublicKey: string };
}

/** Response of GET /api/campaigns/<id>/keys */
export interface CampaignKeyState {
  campaignId: string;
  isDm: boolean;
  versions: Record<CampaignKeyKind, number>;
  checks: Record<CampaignKeyKind, string | null>;
  /** Public half of the DM keypair; players wrap their sheet key for it */
  dmPublicKeys: HybridPublicKeys | null;
  own: Record<CampaignKeyKind, string | null>;
  recipients: CampaignKeyRecipient[];
}

export interface CampaignKeys {
  campaignId: string;
  keys: Partial<Record<CampaignKeyKind, { key: Uint8Array; version: number }>>;
  /** Derived from the DM key (DM roles only) */
  dmKeypair: DmKeypair | null;
  /** The campaign's current versions and DM public key, as the server reported them */
  state: CampaignKeyState;
  /** Kinds the caller may hold but has no usable copy of yet */
  waiting: CampaignKeyKind[];
  /** Copies delivered to other members in this run */
  delivered: number;
}

export class CampaignKeyError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const MAX_KEYS_PER_REQUEST = 50;
const MAX_ROTATE_ATTEMPTS = 3;
const keysUrl = (campaignId: string) => `/api/campaigns/${campaignId}/keys`;
const cache = new Map<string, CampaignKeys>();

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...init.headers },
  });
  const body = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok) throw new CampaignKeyError(response.status, body.error ?? response.statusText);
  return body;
}

export async function fetchCampaignKeyState(campaignId: string): Promise<CampaignKeyState> {
  return (await request<{ state: CampaignKeyState }>(keysUrl(campaignId))).state;
}

/** Creates version `from + 1` of a key and keeps the caller's own copy */
async function createKey(state: CampaignKeyState, keyKind: CampaignKeyKind, identity: Identity): Promise<void> {
  const fromVersion = state.versions[keyKind];
  const ctx = { campaignId: state.campaignId, keyKind, keyVersion: fromVersion + 1 };
  const key = generateCampaignKey();
  const dmPublicKeys = keyKind === 'dm' ? (await deriveDmKeypair(key, state.campaignId, ctx.keyVersion)).publicKeys : undefined;
  await request(keysUrl(state.campaignId), {
    method: 'POST',
    body: JSON.stringify({
      action: 'rotate',
      keyKind,
      fromVersion,
      keyCheck: await campaignKeyCheck(key, ctx),
      wrappedKey: await wrapCampaignKey(key, ctx, identity.userId, identity.publicKeys),
      ...(dmPublicKeys ? { dmPublicKeys } : {}),
    }),
  });
}

async function openOwnKeys(state: CampaignKeyState, identity: Identity): Promise<Pick<CampaignKeys, 'keys' | 'waiting'>> {
  const keys: CampaignKeys['keys'] = {};
  const waiting: CampaignKeyKind[] = [];
  for (const keyKind of CAMPAIGN_KEY_KINDS) {
    if (keyKind === 'dm' && !state.isDm) continue;
    const version = state.versions[keyKind];
    const wrapped = state.own[keyKind];
    const check = state.checks[keyKind];
    if (version === 0 || !wrapped || !check) {
      waiting.push(keyKind);
      continue;
    }
    try {
      const key = await unwrapCampaignKey(wrapped, { campaignId: state.campaignId, keyKind, keyVersion: version }, identity.userId, identity.privateKeys, check);
      keys[keyKind] = { key, version };
    } catch (err) {
      if (!(err instanceof KeyWrapError)) throw err;
      // A wrong or damaged copy: drop it so another member delivers a new one.
      await request(keysUrl(state.campaignId), { method: 'DELETE', body: JSON.stringify({ keyKind, keyVersion: version }) }).catch(() => undefined);
      waiting.push(keyKind);
    }
  }
  return { keys, waiting };
}

/**
 * Derives the DM keypair and compares its public half with the one the
 * server stores. A mismatch means the stored public key was replaced; the DM
 * key is then not used, so nothing new is granted to a foreign key.
 */
async function openDmKeypair(state: CampaignKeyState, keys: CampaignKeys['keys'], waiting: CampaignKeyKind[]): Promise<DmKeypair | null> {
  const dm = keys.dm;
  if (!dm) return null;
  const keypair = await deriveDmKeypair(dm.key, state.campaignId, dm.version);
  const stored = state.dmPublicKeys;
  if (stored && stored.x25519PublicKey === keypair.publicKeys.x25519PublicKey && stored.mlkemPublicKey === keypair.publicKeys.mlkemPublicKey) {
    return keypair;
  }
  console.error('[campaign-keys] The stored DM public key does not match the DM key');
  delete keys.dm;
  waiting.push('dm');
  return null;
}

async function deliverKeys(state: CampaignKeyState, keys: CampaignKeys['keys']): Promise<number> {
  const deliveries = [];
  for (const recipient of state.recipients) {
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
  for (let index = 0; index < deliveries.length; index += MAX_KEYS_PER_REQUEST) {
    await request(keysUrl(state.campaignId), {
      method: 'POST',
      body: JSON.stringify({ action: 'distribute', keys: deliveries.slice(index, index + MAX_KEYS_PER_REQUEST) }),
    });
  }
  return deliveries.length;
}

/**
 * Makes sure the caller holds the keys of a campaign and hands them on.
 * Throws CampaignKeyError when the server refuses a request.
 */
export async function ensureCampaignKeys(campaignId: string, identity: Identity): Promise<CampaignKeys> {
  let state = await fetchCampaignKeyState(campaignId);

  for (let attempt = 0; attempt < MAX_ROTATE_ATTEMPTS && state.isDm; attempt += 1) {
    const missing = CAMPAIGN_KEY_KINDS.filter((keyKind) => state.versions[keyKind] === 0);
    if (missing.length === 0) break;
    try {
      for (const keyKind of missing) await createKey(state, keyKind, identity);
    } catch (err) {
      // Another DM created the key at the same moment: use theirs.
      if (!(err instanceof CampaignKeyError) || err.status !== 409) throw err;
    }
    state = await fetchCampaignKeyState(campaignId);
  }

  const { keys, waiting } = await openOwnKeys(state, identity);
  const dmKeypair = await openDmKeypair(state, keys, waiting);
  const delivered = await deliverKeys(state, keys);
  const result: CampaignKeys = { campaignId, keys, dmKeypair, state, waiting, delivered };
  cache.set(campaignId, result);
  return result;
}

/** Keys opened earlier in this tab, if any */
export function cachedCampaignKeys(campaignId: string): CampaignKeys | null {
  return cache.get(campaignId) ?? null;
}

export function forgetCampaignKeys(): void {
  cache.clear();
}
