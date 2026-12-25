/**
 * Campaign and DM keys in the browser (plan section 6.3, phase 8a).
 *
 * `ensureCampaignKeys` is called by every client that opens a campaign with
 * an unlocked identity:
 *   1. A DM role creates missing keys (version 0: new or older campaign).
 *   2. The caller unwraps their own copies and checks them against the
 *      campaign's key check. A copy that fails stays where it is (`broken`):
 *      it may be the last one, and the reason may lie with this page. Where
 *      another member holds the key it is set aside, and they deliver a new
 *      one beside it. A key nobody holds any more is `lost`.
 *   3. The caller delivers every key they hold to members still waiting.
 * Keys stay in memory for the tab; nothing is stored unencrypted. Islands
 * share one run (api/shared.ts) until a key or member signal arrives.
 */
import type { Identity } from '../crypto/identity';
import { campaignKeysUrl } from './invites';
import { noteKeys } from './missingKeys';
import { keyTrust } from '../crypto/keyTrust';
import { campaignKeyCheck, deriveDmKeypair, generateCampaignKey, unwrapCampaignKey, unwrapOlderCampaignKey, wrapCampaignKey, type DmKeypair } from '../crypto/campaignKeys';
import type { HybridPublicKeys } from '../crypto/types';
import {
  KeyWrapError,
  unwrapKeyForDm,
  unwrapKeyWithCampaignKey,
  wrapKeyForDm,
  wrapKeyWithCampaignKey,
  type KeyWrapContext,
} from '../crypto/keyWrap';
import { CHARACTER_SECTIONS, type CharacterSectionName } from '../crypto/characterSections';
import { fetchWire } from '../api/client';
import { dropAllShared, dropShared, shared } from '../api/shared';
import { arr, bool, int, looseObject, nullable, obj, oneOf, str, type Parser } from '../api/wire';
import { hybridKeysWire } from '../crypto/keysWire';
import { unwrapContentKey, wrapContentKey, type ContentKeyContext } from '../crypto/campaignContent';
import { CAMPAIGN_KEY_KINDS, type CampaignKeyKind } from '../../types/database.types';

export interface CampaignKeyRecipient {
  userId: string;
  keyKind: CampaignKeyKind;
  keyVersion: number;
  publicKeys: { x25519PublicKey: string; mlkemPublicKey: string };
}

/** A character section key granted to the campaign ('campaign') or its DM roles ('campaign_gm') */
export interface CampaignGrant {
  id: string;
  characterId: string;
  section: CharacterSectionName;
  /** Section key version of the character */
  keyVersion: number;
  recipientKind: 'campaign' | 'campaign_gm';
  wrappedKey: string;
}

/** A campaign content key granted to the campaign ('campaign') or its DM roles ('campaign_gm') */
export interface CampaignContentGrant {
  id: string;
  contentId: string;
  /** Content key version */
  keyVersion: number;
  recipientKind: 'campaign' | 'campaign_gm';
  wrappedKey: string;
}

/** Response of GET /api/campaigns/<id>/keys */
export interface CampaignKeyState {
  campaignId: string;
  isDm: boolean;
  /** Set when a member left or lost a DM role; the next DM client rotates */
  rotation: Record<CampaignKeyKind, boolean>;
  /** Campaign grants to re-wrap (DM roles, only while a rotation is due) */
  grants: CampaignGrant[];
  /** Content grants to re-wrap (DM roles, only while a rotation is due) */
  contentGrants: CampaignContentGrant[];
  versions: Record<CampaignKeyKind, number>;
  checks: Record<CampaignKeyKind, string | null>;
  /** Public half of the DM keypair; players wrap their sheet key for it */
  dmPublicKeys: HybridPublicKeys | null;
  own: Record<CampaignKeyKind, string | null>;
  recipients: CampaignKeyRecipient[];
}

/** The key state with what the server says beside it */
export interface LoadedKeyState extends CampaignKeyState {
  /** Keys another member holds; null: the server does not say */
  heldByOthers: readonly CampaignKeyKind[] | null;
}

export interface CampaignKeys {
  campaignId: string;
  keys: Partial<Record<CampaignKeyKind, { key: Uint8Array; version: number }>>;
  /** Derived from the DM key (DM roles only) */
  dmKeypair: DmKeypair | null;
  /** The campaign's current versions and DM public key, as the server reported them */
  state: LoadedKeyState;
  /** Kinds the caller may hold but has no usable copy of yet */
  waiting: CampaignKeyKind[];
  /** Those of `waiting` whose copy is there but does not open */
  broken: CampaignKeyKind[];
  /** Those of `waiting` that no member holds any more, so nobody can hand them on */
  lost: CampaignKeyKind[];
  /** Copies delivered to other members in this run */
  delivered: number;
  /** Keys rotated in this run */
  rotated: CampaignKeyKind[];
  /**
   * Members whose public keys differ from the ones this browser pinned
   * (keyTrust.ts); they get no copies until the change is accepted.
   */
  keyChanges: string[];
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

export const request = <T>(url: string, init: RequestInit, parser: Parser<T>): Promise<T> =>
  fetchWire(url, init, parser, (status, message) => new CampaignKeyError(status, message ?? String(status)));

const done = looseObject({});
const keyKindWire = oneOf(['campaign', 'dm'] as const);
const recipientKindWire = oneOf(['campaign', 'campaign_gm'] as const);
const perKind = <T>(parser: Parser<T>) => obj({ campaign: parser, dm: parser });

const keyStateWire: Parser<CampaignKeyState> = obj({
  campaignId: str,
  isDm: bool,
  rotation: perKind(bool),
  grants: arr(obj({ id: str, characterId: str, section: oneOf(CHARACTER_SECTIONS), keyVersion: int, recipientKind: recipientKindWire, wrappedKey: str })),
  contentGrants: arr(obj({ id: str, contentId: str, keyVersion: int, recipientKind: recipientKindWire, wrappedKey: str })),
  versions: perKind(int),
  checks: perKind(nullable(str)),
  dmPublicKeys: nullable(hybridKeysWire),
  own: perKind(nullable(str)),
  recipients: arr(obj({ userId: str, keyKind: keyKindWire, keyVersion: int, publicKeys: obj({ x25519PublicKey: str, mlkemPublicKey: str }) })),
});

export async function fetchCampaignKeyState(campaignId: string): Promise<LoadedKeyState> {
  const { state, heldByOthers } = await request(campaignKeysUrl(campaignId), {}, looseObject({ state: keyStateWire }, { heldByOthers: arr(keyKindWire) }));
  return { ...state, heldByOthers: heldByOthers ?? null };
}

/** Older versions opened in this tab, by `<user>:<campaign>` */
const olderCache = new Map<string, Map<string, Uint8Array>>();
/** The key versions those were loaded beside: a key change makes one more version an older one */
const versionsSeen = new Map<string, string>();

/**
 * The caller's own copies of earlier key versions, by `<kind>:<version>`:
 * a paused fight holds events from before and after a key change (plan
 * 20261221_plan_next_stage/02, 4.4). Copies that can't be opened are left
 * out. For reading only; never seal anything with them.
 */
export async function loadOlderCampaignKeys(campaignId: string, identity: Identity): Promise<ReadonlyMap<string, Uint8Array>> {
  const cacheKey = `${identity.userId}:${campaignId}`;
  const cached = olderCache.get(cacheKey);
  if (cached) return cached;
  const { older } = await request(`${campaignKeysUrl(campaignId)}?older=1`, {}, looseObject({ older: arr(obj({ keyKind: keyKindWire, keyVersion: int, wrappedKey: str })) }));
  const keys = new Map<string, Uint8Array>();
  for (const copy of older) {
    try {
      keys.set(`${copy.keyKind}:${copy.keyVersion}`, await unwrapOlderCampaignKey(copy.wrappedKey, { campaignId, keyKind: copy.keyKind, keyVersion: copy.keyVersion }, identity.userId, identity.privateKeys));
    } catch (err) {
      if (!(err instanceof KeyWrapError)) throw err;
    }
  }
  olderCache.set(cacheKey, keys);
  return keys;
}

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
 * nothing: nobody can open the old key any more.
 */
export async function createKey(
  state: CampaignKeyState,
  keyKind: CampaignKeyKind,
  identity: Identity,
  rewrap?: 'restart' | ((newKey: Uint8Array, newDmKeypair: DmKeypair | null) => Promise<RewrappedGrants>),
): Promise<void> {
  const fromVersion = state.versions[keyKind];
  const ctx = { campaignId: state.campaignId, keyKind, keyVersion: fromVersion + 1 };
  const key = generateCampaignKey();
  const dmKeypair = keyKind === 'dm' ? await deriveDmKeypair(key, state.campaignId, ctx.keyVersion) : null;
  const restarts = rewrap === 'restart';
  const grants = typeof rewrap === 'function' ? await rewrap(key, dmKeypair) : { rewrapped: [], rewrappedContent: [] };
  await request(campaignKeysUrl(state.campaignId), {
    method: 'POST',
    body: JSON.stringify({
      action: restarts ? 'restart' : 'rotate',
      keyKind,
      fromVersion,
      keyCheck: await campaignKeyCheck(key, ctx),
      wrappedKey: await wrapCampaignKey(key, ctx, identity.userId, identity.publicKeys),
      ...(dmKeypair ? { dmPublicKeys: dmKeypair.publicKeys } : {}),
      ...(restarts ? {} : grants),
    }),
  }, done);
}

/**
 * Rotates a key after a member left or lost a DM role. The caller needs the
 * current key: without it another DM has to rotate, or, when nobody holds it
 * any more, someone starts over on purpose (`restartCampaignKeys`, lostKeys.ts). Returns
 * whether the key was rotated.
 */
async function rotateKey(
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

async function openOwnKeys(state: CampaignKeyState, identity: Identity): Promise<Pick<CampaignKeys, 'keys' | 'waiting' | 'broken'>> {
  const keys: CampaignKeys['keys'] = {};
  const waiting: CampaignKeyKind[] = [];
  const broken: CampaignKeyKind[] = [];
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
      // Never deleted: nobody can tell a damaged copy from a sound one met with the wrong keys, and it may be the last
      console.error('[campaign-keys] The own copy of a key can not be opened:', keyKind, version);
      waiting.push(keyKind);
      broken.push(keyKind);
    }
  }
  return { keys, waiting, broken };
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

async function deliverKeys(state: CampaignKeyState, keys: CampaignKeys['keys'], identity: Identity): Promise<{ delivered: number; keyChanges: string[] }> {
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
  for (let index = 0; index < deliveries.length; index += MAX_KEYS_PER_REQUEST) {
    await request(campaignKeysUrl(state.campaignId), {
      method: 'POST',
      body: JSON.stringify({ action: 'distribute', keys: deliveries.slice(index, index + MAX_KEYS_PER_REQUEST) }),
    }, done);
  }
  return { delivered: deliveries.length, keyChanges: changed };
}

/** Whether a key exists that neither the caller nor anybody else has a copy of */
export const isLost = (state: LoadedKeyState, keyKind: CampaignKeyKind): boolean =>
  state.versions[keyKind] > 0 && !state.own[keyKind] && state.heldByOthers !== null && !state.heldByOthers.includes(keyKind);

/** What changes who holds which key; content and inventory writes don't */
const KEY_TABLES = ['campaign_keys', 'campaign_members', 'campaigns', 'characters', 'character_key_grants'] as const;
const KEY_WRITES = ['', 'keys', 'members', 'crowns', 'characters', 'npcs'] as const;

/**
 * Makes sure the caller holds the keys of a campaign and hands them on.
 * Throws CampaignKeyError when the server refuses a request.
 */
export async function ensureCampaignKeys(campaignId: string, identity: Identity): Promise<CampaignKeys> {
  const key = `keys:${identity.userId}:${campaignId}`;
  const run = shared(key, { campaignId, tables: KEY_TABLES, writes: KEY_WRITES }, () => openCampaignKeys(campaignId, identity));
  const result = await run;
  // A missing copy or an unconfirmed key change may be settled at any moment: look again next time
  if (result.waiting.length > 0 || result.keyChanges.length > 0) dropShared(key);
  return result;
}

/** Whether two results hold the same keys, so nothing opened with them has to load again */
export function sameKeys(a: CampaignKeys, b: CampaignKeys): boolean {
  const mark = ({ campaignId, keys, waiting, broken, state }: CampaignKeys) => JSON.stringify([campaignId, CAMPAIGN_KEY_KINDS.map((kind) => [keys[kind]?.version ?? null, state.versions[kind], waiting.includes(kind), broken.includes(kind)])]);
  return mark(a) === mark(b);
}

async function openCampaignKeys(campaignId: string, identity: Identity): Promise<CampaignKeys> {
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

  const rotated: CampaignKeyKind[] = [];
  for (let attempt = 0; attempt < MAX_ROTATE_ATTEMPTS && state.isDm; attempt += 1) {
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
        if (!(err instanceof CampaignKeyError)) throw err;
        if (err.status !== 409) {
          // The rotation stays due; the current keys still open the campaign.
          console.error('[campaign-keys] Rotation failed:', err.status);
          continue;
        }
        // Another DM rotated, or a character joined in between: fetch and retry.
      }
      progressed = true;
    }
    if (!progressed) break;
    state = await fetchCampaignKeyState(campaignId);
  }

  const { keys, waiting, broken: unopened } = await openOwnKeys(state, identity);
  const dmKeypair = await openDmKeypair(state, keys, waiting);
  const { delivered, keyChanges } = await deliverKeys(state, keys, identity);
  // Rare, so it loads only then
  const broken = unopened.length > 0 ? await (await import('./lostKeys')).setAsideBroken(state, unopened) : unopened;
  const lost = waiting.filter((keyKind) => isLost(state, keyKind));
  const result: CampaignKeys = { campaignId, keys, dmKeypair, state, waiting, broken, lost, delivered, rotated, keyChanges };
  const reader = `${identity.userId}:${campaignId}`;
  const versions = `${state.versions.campaign}:${state.versions.dm}`;
  if (versionsSeen.get(reader) !== versions) olderCache.delete(reader);
  versionsSeen.set(reader, versions);
  noteKeys(campaignId, result);
  rewrapInventoryOnce(result, identity);
  return result;
}

/** `campaignId:dmVersion` pairs whose inventory was checked in this tab */
const inventoryChecked = new Set<string>();

/**
 * After a DM key rotation, and for entries whose DM wrap a DM role flagged as
 * broken (WP-05b), every member wraps the inventory entries they read for the
 * current DM key (once per tab and DM key version, in the background).
 */
function rewrapInventoryOnce(keys: CampaignKeys, identity: Identity): void {
  const version = keys.state.versions.dm;
  const marker = `${keys.campaignId}:${version}`;
  if (version < 1 || inventoryChecked.has(marker)) return;
  inventoryChecked.add(marker);
  void import('./inventoryStore')
    .then(({ rewrapInventoryForDm }) => rewrapInventoryForDm(keys.campaignId, keys, identity))
    .then((count) => {
      if (count > 0) console.info(`[campaign-keys] ${count} inventory entries wrapped for the new DM key.`);
    })
    .catch((err: unknown) => {
      inventoryChecked.delete(marker);
      console.warn('[campaign-keys] Wrapping inventory entries for the new DM key failed:', err);
    });
}

/**
 * Forgets every opened campaign key. A browser tab loses them when the page
 * unloads; a long-running process (the local MCP server) calls this on
 * sign-out and when idle.
 */
export function forgetCampaignKeys(): void {
  olderCache.clear();
  versionsSeen.clear();
  dropAllShared();
}
