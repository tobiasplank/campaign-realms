/**
 * Repair offers (plan 20261215_plan_play_streams_and_casting.md, phase R):
 * a character casts a repair spell (Mending, campaign spells with a repair
 * power) on an item of another player's character. Members can't read
 * other inventories, so the offer names only the spell; the owner's browser
 * chooses the item, reads the spell's power from its own rules content and
 * books the stage change through its inventory ledger.
 *
 * Offers are sealed with the campaign key; the additional data binds the
 * character, the key version and the offer id, so the server can't move an
 * offer to another character.
 */
import { decryptJson, encryptJson } from '../crypto/aes';
import { utf8ToBytes } from '../crypto/encoding';
import { fetchWire } from '../api/client';
import { arr, int, looseObject, obj, str, type Parser } from '../api/wire';
import { clip, hasOnly, isInt, isObject, isText } from '../validate';

export const REPAIR_OFFER_VERSION = 1;
/** Offers older than this are dropped unread (the caster's turn is long over) */
export const REPAIR_OFFER_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const CASTER_MAX = 80;
const REF_MAX = 200;

export interface RepairOfferBody {
  v: typeof REPAIR_OFFER_VERSION;
  /** Spell reference (`srd:spell:mending`, `campaign:<id>@<revision>`) */
  spell: string;
  /** Level the spell was cast at (0 for cantrips) */
  level: number;
  /** Name of the casting character, for the owner's dialog and the dice stream */
  caster: string;
  at: number;
}

export interface StoredRepairOffer {
  id: string;
  keyVersion: number;
  iv: string;
  ciphertext: string;
  senderId: string;
  createdAt: string;
}

/** Strict parser of an opened offer; null on anything unexpected */
export function parseRepairOfferBody(value: unknown): RepairOfferBody | null {
  if (!isObject(value) || !hasOnly(value, ['v', 'spell', 'level', 'caster', 'at'])) return null;
  if (value.v !== REPAIR_OFFER_VERSION || !isText(value.spell, REF_MAX) || !isInt(value.level, 0, 9) || !isText(value.caster, CASTER_MAX)) return null;
  if (typeof value.at !== 'number' || !Number.isFinite(value.at)) return null;
  return { v: REPAIR_OFFER_VERSION, spell: value.spell, level: value.level, caster: value.caster, at: value.at };
}

const aad = (characterId: string, keyVersion: number, id: string) => utf8ToBytes(`campaign-realms/repair-offer/v1|${characterId}|${keyVersion}|${id}`);

export function repairOfferBody(spell: string, level: number, caster: string, now = Date.now()): RepairOfferBody {
  return { v: REPAIR_OFFER_VERSION, spell, level, caster: clip(caster, CASTER_MAX), at: now };
}

export async function sealRepairOffer(key: Uint8Array, characterId: string, keyVersion: number, id: string, body: RepairOfferBody): Promise<{ iv: string; ciphertext: string }> {
  return encryptJson(key, body, aad(characterId, keyVersion, id));
}

/** Opens a stored offer; null when it can't be opened, is malformed or too old */
export async function openRepairOffer(key: Uint8Array, characterId: string, keyVersion: number, stored: StoredRepairOffer, now = Date.now()): Promise<RepairOfferBody | null> {
  if (stored.keyVersion !== keyVersion) return null;
  try {
    const body = parseRepairOfferBody(await decryptJson(key, { iv: stored.iv, ciphertext: stored.ciphertext }, aad(characterId, keyVersion, stored.id)));
    if (!body || now - body.at > REPAIR_OFFER_MAX_AGE_MS || body.at - now > 5 * 60 * 1000) return null;
    return body;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

const call = <T>(url: string, init: RequestInit | undefined, parser: Parser<T>): Promise<T> =>
  fetchWire(url, init, parser, (status, message) => new Error(message ?? `HTTP ${status}`), { requireSuccess: true });

const storedOfferWire: Parser<StoredRepairOffer> = obj({
  id: str,
  keyVersion: int,
  iv: str,
  ciphertext: str,
  senderId: str,
  createdAt: str,
});

export async function fetchRepairOffers(characterId: string): Promise<StoredRepairOffer[]> {
  return (await call(`/api/characters/${characterId}/repair-offers`, undefined, looseObject({ offers: arr(storedOfferWire) }))).offers;
}

/** Seals and sends an offer with the campaign key */
export async function sendRepairOffer(key: Uint8Array, characterId: string, keyVersion: number, body: RepairOfferBody): Promise<void> {
  const id = crypto.randomUUID();
  const sealed = await sealRepairOffer(key, characterId, keyVersion, id, body);
  await call(`/api/characters/${characterId}/repair-offers`, { method: 'POST', body: JSON.stringify({ id, keyVersion, ...sealed }) }, looseObject({}));
}

export async function deleteRepairOffers(characterId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await call(`/api/characters/${characterId}/repair-offers`, { method: 'DELETE', body: JSON.stringify({ ids }) }, looseObject({}));
}
