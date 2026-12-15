/**
 * Repair offers (plan 20261215_plan_play_streams_and_casting.md, phase R):
 * a character casts a repair spell (Mending, campaign spells with a repair
 * power) on an item of another player's character. Members can't read
 * other inventories, so the offer names only the spell; the owner's browser
 * chooses the item, reads the spell's power from its own rules content and
 * books the stage change through its inventory ledger.
 *
 * Nothing is spent before the owner chose: the owner answers (accepted with
 * the item, or declined); for spells of level 1 and higher the caster's
 * browser then spends the slot and releases the offer, and only then does
 * the owner book the repair (`repairOfferStep`).
 *
 * Offers and answers are sealed with the campaign key; the additional data
 * binds the character, the key version and the offer id, so the server
 * can't move them to another character or offer.
 */
import { decryptJson, encryptJson } from '../crypto/aes';
import { utf8ToBytes } from '../crypto/encoding';
import { fetchWire } from '../api/client';
import { arr, int, looseObject, nullable, obj, oneOf, str, type Parser } from '../api/wire';
import { parseCastWay, type CastWay } from '../play/spellbook';
import { clip, hasOnly, isInt, isObject, isText, isUuid } from '../validate';

export const REPAIR_OFFER_VERSION = 1;
/** Offers nobody acted on are dropped after this (about a scene at the table) */
export const REPAIR_OFFER_MAX_AGE_MS = 60 * 60 * 1000;
const NAME_MAX = 80;
const REF_MAX = 200;
const CONDITION_MAX = 60;

export const REPAIR_RELEASES = ['go', 'no_slot'] as const;
export type RepairRelease = (typeof REPAIR_RELEASES)[number];

export interface RepairOfferBody {
  v: typeof REPAIR_OFFER_VERSION;
  /** Spell reference (`srd:spell:mending`, `campaign:<id>@<revision>`) */
  spell: string;
  /** Level the spell is cast at (0 for cantrips) */
  level: number;
  /** The casting character: id and name */
  from: string;
  caster: string;
  /** Name of the target character, for the caster's waiting list */
  target: string;
  /** The way to cast the caster chose (slot level, free cast, item); its browser spends exactly this one. Offers from before it was added carry none */
  cast?: CastWay;
  at: number;
}

export interface RepairAnswerBody {
  v: typeof REPAIR_OFFER_VERSION;
  accepted: boolean;
  /** Accepted: the item's name (for the caster) and the inventory line (for the owner's booking) */
  item?: string;
  line?: { ref: string; condition: string };
  at: number;
}

export interface StoredRepairOffer {
  id: string;
  characterId: string;
  senderId: string;
  keyVersion: number;
  iv: string;
  ciphertext: string;
  answer: { iv: string; ciphertext: string } | null;
  release: RepairRelease | null;
  createdAt: string;
}

/** Strict parser of an opened offer; null on anything unexpected */
export function parseRepairOfferBody(value: unknown): RepairOfferBody | null {
  if (!isObject(value) || !hasOnly(value, ['v', 'spell', 'level', 'from', 'caster', 'target', 'cast', 'at'])) return null;
  if (value.v !== REPAIR_OFFER_VERSION || !isText(value.spell, REF_MAX) || !isInt(value.level, 0, 9) || !isUuid(value.from)) return null;
  if (!isText(value.caster, NAME_MAX) || !isText(value.target, NAME_MAX) || typeof value.at !== 'number' || !Number.isFinite(value.at)) return null;
  const cast = value.cast === undefined ? null : parseCastWay(value.cast);
  if (value.cast !== undefined && !cast) return null;
  return { v: REPAIR_OFFER_VERSION, spell: value.spell, level: value.level, from: value.from, caster: value.caster, target: value.target, ...(cast ? { cast } : {}), at: value.at };
}

/** Strict parser of an opened answer; accepted answers carry item and line, declined ones neither */
export function parseRepairAnswerBody(value: unknown): RepairAnswerBody | null {
  if (!isObject(value) || !hasOnly(value, ['v', 'accepted', 'item', 'line', 'at'])) return null;
  if (value.v !== REPAIR_OFFER_VERSION || typeof value.accepted !== 'boolean' || typeof value.at !== 'number' || !Number.isFinite(value.at)) return null;
  if (!value.accepted) return value.item === undefined && value.line === undefined ? { v: REPAIR_OFFER_VERSION, accepted: false, at: value.at } : null;
  const line = value.line;
  if (!isText(value.item, NAME_MAX) || !isObject(line) || !hasOnly(line, ['ref', 'condition']) || !isText(line.ref, REF_MAX) || !isText(line.condition, CONDITION_MAX)) return null;
  return { v: REPAIR_OFFER_VERSION, accepted: true, item: value.item, line: { ref: line.ref, condition: line.condition }, at: value.at };
}

const offerAad = (characterId: string, keyVersion: number, id: string) => utf8ToBytes(`campaign-realms/repair-offer/v1|${characterId}|${keyVersion}|${id}`);
const answerAad = (characterId: string, keyVersion: number, id: string) => utf8ToBytes(`campaign-realms/repair-answer/v1|${characterId}|${keyVersion}|${id}`);

export function repairOfferBody(input: { spell: string; level: number; from: string; caster: string; target: string; cast?: CastWay }, now = Date.now()): RepairOfferBody {
  return { v: REPAIR_OFFER_VERSION, spell: input.spell, level: input.level, from: input.from, caster: clip(input.caster, NAME_MAX), target: clip(input.target, NAME_MAX), ...(input.cast ? { cast: { ...input.cast } } : {}), at: now };
}

export function repairAnswerBody(choice: { item: string; line: { ref: string; condition: string } } | null, now = Date.now()): RepairAnswerBody {
  return choice ? { v: REPAIR_OFFER_VERSION, accepted: true, item: clip(choice.item, NAME_MAX), line: { ...choice.line }, at: now } : { v: REPAIR_OFFER_VERSION, accepted: false, at: now };
}

export function sealRepairOffer(key: Uint8Array, characterId: string, keyVersion: number, id: string, body: RepairOfferBody): Promise<{ iv: string; ciphertext: string }> {
  return encryptJson(key, body, offerAad(characterId, keyVersion, id));
}

export function sealRepairAnswer(key: Uint8Array, stored: Pick<StoredRepairOffer, 'id' | 'characterId' | 'keyVersion'>, body: RepairAnswerBody): Promise<{ iv: string; ciphertext: string }> {
  return encryptJson(key, body, answerAad(stored.characterId, stored.keyVersion, stored.id));
}

/** Opens a stored offer; null when it can't be opened or is malformed */
export async function openRepairOffer(key: Uint8Array, keyVersion: number, stored: StoredRepairOffer): Promise<RepairOfferBody | null> {
  if (stored.keyVersion !== keyVersion) return null;
  try {
    return parseRepairOfferBody(await decryptJson(key, { iv: stored.iv, ciphertext: stored.ciphertext }, offerAad(stored.characterId, keyVersion, stored.id)));
  } catch {
    return null;
  }
}

/** Opens a stored answer; null when there is none or it can't be opened */
export async function openRepairAnswer(key: Uint8Array, keyVersion: number, stored: StoredRepairOffer): Promise<RepairAnswerBody | null> {
  if (!stored.answer || stored.keyVersion !== keyVersion) return null;
  try {
    return parseRepairAnswerBody(await decryptJson(key, stored.answer, answerAad(stored.characterId, keyVersion, stored.id)));
  } catch {
    return null;
  }
}

/**
 * What a browser does next with an offer, from the side it sees it on
 * (`owner`: the target character's owner, `caster`: the casting
 * character's owner). Pure, so both sides follow the same steps.
 */
export type RepairOfferStep =
  | 'ask' // owner: show the offer
  | 'spend' // caster: spend the slot, then release
  | 'book' // owner: book the repair (released)
  | 'no-slot' // owner: tell that the caster had no way to cast left, remove
  | 'heard' // caster: tell the answer (declined, or a cantrip repaired), remove
  | 'expired' // either: remove unanswered or unreleased offers after the time limit
  | 'wait'; // nothing to do on this side yet

export function repairOfferStep(
  side: 'owner' | 'caster',
  offer: RepairOfferBody,
  answer: RepairAnswerBody | null,
  release: RepairRelease | null,
  now = Date.now(),
): RepairOfferStep {
  const old = now - offer.at > REPAIR_OFFER_MAX_AGE_MS;
  if (!answer) return old ? 'expired' : side === 'owner' ? 'ask' : 'wait';
  const costs = answer.accepted && offer.level > 0;
  if (!costs) return side === 'caster' ? 'heard' : 'wait';
  if (release === 'go') return side === 'owner' ? 'book' : 'wait';
  if (release === 'no_slot') return side === 'owner' ? 'no-slot' : 'wait';
  if (old) return 'expired';
  return side === 'caster' ? 'spend' : 'wait';
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

const call = <T>(url: string, init: RequestInit | undefined, parser: Parser<T>): Promise<T> =>
  fetchWire(url, init, parser, (status, message) => new Error(message ?? `HTTP ${status}`), { requireSuccess: true });

const storedOfferWire: Parser<StoredRepairOffer> = obj({
  id: str,
  characterId: str,
  senderId: str,
  keyVersion: int,
  iv: str,
  ciphertext: str,
  answer: nullable(obj({ iv: str, ciphertext: str })),
  release: nullable(oneOf(REPAIR_RELEASES)),
  createdAt: str,
});

const url = (campaignId: string) => `/api/campaigns/${campaignId}/repair-offers`;

/** Offers for the caller's characters and offers the caller sent, in one campaign */
export async function fetchRepairOffers(campaignId: string): Promise<StoredRepairOffer[]> {
  return (await call(url(campaignId), undefined, looseObject({ offers: arr(storedOfferWire) }))).offers;
}

/** Seals and sends an offer with the campaign key */
export async function sendRepairOffer(key: Uint8Array, keyVersion: number, campaignId: string, characterId: string, body: RepairOfferBody): Promise<void> {
  const id = crypto.randomUUID();
  const sealed = await sealRepairOffer(key, characterId, keyVersion, id, body);
  await call(url(campaignId), { method: 'POST', body: JSON.stringify({ id, characterId, keyVersion, ...sealed }) }, looseObject({}));
}

/** The owner's answer, sealed with the campaign key */
export async function answerRepairOffer(key: Uint8Array, campaignId: string, stored: StoredRepairOffer, body: RepairAnswerBody): Promise<void> {
  const answer = await sealRepairAnswer(key, stored, body);
  await call(url(campaignId), { method: 'PATCH', body: JSON.stringify({ id: stored.id, answer }) }, looseObject({}));
}

/** The caster's release of an accepted leveled spell */
export async function releaseRepairOffer(campaignId: string, id: string, release: RepairRelease): Promise<void> {
  await call(url(campaignId), { method: 'PATCH', body: JSON.stringify({ id, release }) }, looseObject({}));
}

export async function deleteRepairOffers(campaignId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await call(url(campaignId), { method: 'DELETE', body: JSON.stringify({ ids }) }, looseObject({}));
}
