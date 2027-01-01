/**
 * Loading and saving Experience Points and granted levels of a campaign
 * (step L5; pure rules in advancements.ts).
 *
 * - The ledger is campaign content of kind 'advancements'; only DM roles
 *   save it (`updateLedger`, which applies the change again when another DM
 *   saved in between).
 * - Players' entries are messages of type 'advancement', encrypted with the
 *   campaign key; inside the ciphertext the player signs the entry together
 *   with campaign and sender, so neither the server nor another member can
 *   move it.
 */
import { apiFetch } from '../api/request';
import { decryptCampaignMessage, encryptCampaignMessage } from '../crypto/campaignCrypto';
import { base64ToBytes, bytesToBase64, utf8ToBytes } from '../crypto/encoding';
import { mayUse } from '../crypto/formerMembers';
import type { Identity } from '../crypto/identity';
import { signHybrid, verifyHybrid } from '../crypto/signing';
import { fetchCampaignContent, openCampaignContent, saveCampaignContent, ContentRequestError, type ContentHandle } from '../campaignContent/client';
import { ADVANCEMENT_CONTENT } from './advancementKinds';
import { saveWithRetry } from '../campaignContent/library';
import { loadOlderCampaignKeys, type CampaignKeys } from './keys';
import { fetchMemberKeys } from './memberKeys';
import { fetchStreamMessages, postStreamMessage } from './rollStream';
import { isObject } from '../validate';
import {
  addLedgerEntry,
  emptyLedger,
  foldTrustedEntries,
  openRequests,
  ownEntries,
  parseAdvancementRequest,
  standingOf,
  xpTotalEntry,
  type AdvancementLedger,
  type AdvancementRequest,
  type CharacterStanding,
  type LedgerEntry,
  type OpenRequest,
} from './advancements';
import { countsAtOnce, parseCharacterRulesInput, type CampaignCharacterRules } from './rules';
import { uuidV7 } from '../crypto/campaignContent';
import { xpForLevel } from '../rules/srd521/advancement';
import { fetchWire } from '../api/client';
import { looseObject, narrowed } from '../api/wire';

export interface OpenLedger {
  ledger: AdvancementLedger;
  /** null while the campaign has no ledger yet */
  handle: ContentHandle | null;
  /** The ledger exists but can't be read (damaged or no key yet), or nobody stands for what a former member wrote in it */
  unreadable: boolean;
}

export async function loadLedger(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenLedger> {
  const [record] = await fetchCampaignContent(campaignId, ['advancements']);
  if (!record) return { ledger: emptyLedger(), handle: null, unreadable: false };
  const opened = await openCampaignContent(ADVANCEMENT_CONTENT, record, keys, identity);
  if (!opened.ok || opened.value.kind !== 'advancements') return { ledger: emptyLedger(), handle: null, unreadable: true };
  return { ledger: opened.value.payload, handle: opened.handle, unreadable: !mayUse(opened.handle) };
}

/**
 * Applies `change` to the current ledger and saves it (DM roles). When
 * another DM saved in the meantime (409), the newest ledger is loaded and
 * `change` applied again, so no award gets lost. A `change` that returns the
 * same ledger saves nothing.
 */
export async function updateLedger(
  campaignId: string,
  keys: CampaignKeys,
  identity: Identity,
  current: OpenLedger,
  change: (ledger: AdvancementLedger) => AdvancementLedger,
): Promise<OpenLedger> {
  if (current.unreadable) throw new ContentRequestError(409, 'ledger unreadable');
  let base = current;
  for (let attempt = 0; ; attempt += 1) {
    const next = change(base.ledger);
    if (next === base.ledger) return base;
    try {
      const previous = base.handle;
      const handle = await saveWithRetry(() =>
        saveCampaignContent(ADVANCEMENT_CONTENT, { campaignId, kind: 'advancements', visibility: 'party', payload: next, ...(previous ? { previous } : {}) }, keys, identity),
      );
      return { ledger: next, handle, unreadable: false };
    } catch (err) {
      if (!(err instanceof ContentRequestError) || err.status !== 409 || attempt >= 2) throw err;
      base = await loadLedger(campaignId, keys, identity);
      if (base.unreadable) throw err;
    }
  }
}

/** What a player's entry message holds */
interface SignedRequest {
  request: AdvancementRequest;
  signature: string;
}

const signedBytes = (campaignId: string, senderId: string, request: AdvancementRequest) =>
  utf8ToBytes(`${campaignId}|${senderId}|${JSON.stringify(request)}`);

export class AdvancementError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'AdvancementError';
  }
}

/** Sends a player's entry for their own character */
export async function sendAdvancementRequest(campaignId: string, keys: CampaignKeys, identity: Identity, request: AdvancementRequest): Promise<void> {
  const campaignKey = keys.keys.campaign;
  if (!campaignKey) throw new AdvancementError(409, 'campaign key missing');
  // The parsed form fixes the key order, so the signed JSON is the one readers rebuild
  const normalized = parseAdvancementRequest(request);
  if (!normalized) throw new AdvancementError(400, 'invalid request');
  const signature = bytesToBase64(signHybrid('advancement-request', signedBytes(campaignId, identity.userId, normalized), identity.signingKeys));
  const content: SignedRequest = { request: normalized, signature };
  const { ciphertext, iv } = await encryptCampaignMessage(campaignKey.key, content);
  await postStreamMessage(campaignId, { type: 'advancement', keyVersion: campaignKey.version, iv, ciphertext }, (status, text) => new AdvancementError(status, text ?? 'send failed'));
}

export interface AdvancementEntries {
  /** Newest first */
  requests: OpenRequest[];
  /** Entries under a key this member has no copy of; what they say is unknown */
  locked: { id: string; senderId: string }[];
}

/**
 * Players' entries of the campaign with a valid signature of their sender.
 * Entries from before a key change are opened with the older copies of the
 * key, so none is lost with it; a damaged one is left out.
 */
export async function loadAdvancementEntries(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<AdvancementEntries> {
  const messages = await fetchStreamMessages(campaignId, 'advancement', (status, text) => new AdvancementError(status, text ?? 'load failed'));
  const campaignKey = keys.keys.campaign;
  if (!campaignKey || messages.length === 0) return { requests: [], locked: [] };
  const older = messages.some((envelope) => envelope.keyVersion !== campaignKey.version) ? await loadOlderCampaignKeys(campaignId, identity) : null;
  const members = new Map((await fetchMemberKeys(campaignId)).map((member) => [member.userId, member.publicKeys]));
  const result: OpenRequest[] = [];
  const locked: AdvancementEntries['locked'] = [];
  for (const envelope of messages) {
    const key = envelope.keyVersion === campaignKey.version ? campaignKey.key : older?.get(`campaign:${envelope.keyVersion}`);
    const senderKeys = members.get(envelope.senderId);
    if (!senderKeys) continue;
    if (!key) {
      locked.push({ id: envelope.id, senderId: envelope.senderId });
      continue;
    }
    try {
      const content = await decryptCampaignMessage(key, envelope.ciphertext, envelope.iv);
      if (!isObject(content) || typeof content.signature !== 'string') continue;
      const request = parseAdvancementRequest(content.request);
      if (!request) continue;
      const valid = verifyHybrid(
        'advancement-request',
        signedBytes(campaignId, envelope.senderId, request),
        base64ToBytes(content.signature),
        { ed25519PublicKey: senderKeys.ed25519PublicKey, mldsaPublicKey: senderKeys.mldsaPublicKey },
      );
      if (valid) result.push({ id: envelope.id, senderId: envelope.senderId, createdAt: envelope.createdAt, request });
    } catch {
      // Damaged or foreign ciphertext: not counted
    }
  }
  return { requests: result, locked };
}

/** The entries this member can read, newest first */
export const loadAdvancementRequests = async (campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenRequest[]> =>
  (await loadAdvancementEntries(campaignId, keys, identity)).requests;

/**
 * Lets the owners of the named characters know about an award (DM roles).
 * The server learns which characters received an entry, not the amounts.
 * Failing only costs the notification, so errors are logged, not thrown.
 */
export async function notifyAdvancement(campaignId: string, kind: 'xp_awarded' | 'level_granted', characterIds: readonly string[]): Promise<void> {
  if (characterIds.length === 0) return;
  try {
    const response = await apiFetch(`/api/campaigns/${campaignId}/advancement-notify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ kind, characterIds: [...new Set(characterIds)] }),
    });
    if (!response.ok) console.error('[advancement] Notifying failed:', response.status);
  } catch (err) {
    console.error('[advancement] Notifying failed:', err);
  }
}

/** The campaign's rules for characters (pages get them with their HTML) */
export async function fetchCharacterRules(campaignId: string): Promise<CampaignCharacterRules> {
  return (await fetchWire(`/api/campaigns/${campaignId}/character-rules`, undefined, looseObject({ rules: narrowed(parseCharacterRulesInput) }), (status, text) => new AdvancementError(status, text ?? 'load failed'))).rules;
}

/** Whose standing is asked for; `level` is the sheet's, for characters without a ledger entry yet */
export interface StandingInput {
  campaignId: string;
  characterId: string;
  ownerId: string;
  level: number;
  rules: Pick<CampaignCharacterRules, 'advancement' | 'playerAdvancement'>;
}

/** Why the ledger's numbers count for nothing yet: a former member wrote them and no DM stands for them, or they don't open here */
export type StandingWait = 'unconfirmed' | 'unreadable';

export interface LoadedStanding {
  /** null while the ledger waits: the character keeps its level and gains none */
  standing: CharacterStanding | null;
  waits: StandingWait | null;
  /** The player's entries for this character no DM has answered yet, newest first */
  pending: OpenRequest[];
  /** Latest experience points the player entered themselves that the ledger holds, newest first */
  entered: LedgerEntry[];
}

/** Entries of the player a DM role sees on the sheet */
const ENTERED_SHOWN = 3;

export const pendingOf = (ledger: AdvancementLedger, requests: readonly OpenRequest[], input: Pick<StandingInput, 'characterId' | 'ownerId'>) =>
  openRequests(ledger, requests, new Map([[input.characterId, input.ownerId]])).filter((entry) => entry.request.characterId === input.characterId);

/** Where a character stands, with the entries that still wait */
export async function loadStanding(input: StandingInput, keys: CampaignKeys, identity: Identity): Promise<LoadedStanding> {
  const [ledger, requests] = await Promise.all([loadLedger(input.campaignId, keys, identity), loadAdvancementRequests(input.campaignId, keys, identity)]);
  if (ledger.unreadable) return { standing: null, waits: ledger.handle ? 'unconfirmed' : 'unreadable', pending: [], entered: [] };
  const pending = pendingOf(ledger.ledger, requests, input);
  return { waits: null, standing: standingOf(ledger.ledger, input.characterId, pending, input.rules, () => xpForLevel(input.level)), pending, entered: ownEntries(ledger.ledger, input.characterId, input.ownerId, ENTERED_SHOWN) };
}

/** DM roles: brings a character's XP to `total` with one ledger entry and tells its owner about a gain */
export async function setXpTotal(input: StandingInput & { total: number; reason: string }, keys: CampaignKeys, identity: Identity): Promise<void> {
  const [ledger, requests] = await Promise.all([loadLedger(input.campaignId, keys, identity), loadAdvancementRequests(input.campaignId, keys, identity)]);
  const startXp = () => xpForLevel(input.level);
  let gained = false;
  await updateLedger(input.campaignId, keys, identity, ledger, (current) => {
    // Entries that count but aren't taken in yet come first, so the total is the one the bar showed
    const counting = pendingOf(current, requests, input).filter((open) => countsAtOnce(input.rules, open.request));
    const taken = foldTrustedEntries(current, counting, startXp, () => ({ id: uuidV7(), at: new Date().toISOString() }));
    const shown = standingOf(taken, input.characterId, [], input.rules, startXp).xp;
    const entry = xpTotalEntry(input.characterId, shown, input.total, { id: uuidV7(), at: new Date().toISOString(), by: identity.userId, reason: input.reason.trim() });
    gained = entry !== null && entry.amount > 0;
    return entry ? addLedgerEntry(taken, entry, startXp) : taken;
  });
  if (gained) await notifyAdvancement(input.campaignId, 'xp_awarded', [input.characterId]);
}
