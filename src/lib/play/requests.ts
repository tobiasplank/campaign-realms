/**
 * Play requests: what DM roles change on a player's sheet (hit points,
 * spell slots, uses, conditions, food and water, ...) and the rolls they
 * ask for. DM roles never write a player's sections; the owner's browser
 * applies changes to the play state and shows asked rolls as a dialog.
 *
 * Requests are sealed with the play state key, which only the owner and
 * DM roles (through the `state` grant to the DM key) hold. The additional
 * data binds character, key version, kind and request id, so the server
 * can't move a request to another character or change its kind.
 */
import { hasOnly, isInt, isObject, isOneOf, isUuid } from '../validate';
import { decryptAesGcm, encryptJson, encryptPadded } from '../crypto/aes';
import { fetchWire } from '../api/client';
import { arr, bool, int, looseObject, obj, oneOf, record, str, type Parser } from '../api/wire';
import { bytesToUtf8, utf8ToBytes } from '../crypto/encoding';
import { unpadPlaintext } from '../crypto/padding';
import type { HandedOver } from '../encounters/handedEffects';
import { ABILITIES, SKILLS, type Ability, type Skill } from '../srd/vocabulary';
import { ROLL_KINDS, type RollKind } from './rollLog';
import { parsePlayState, type CharacterPlayState } from './state';

export type PlayRequestKind = 'change' | 'roll';

/** What the owner's browser does with an asked roll's result (audit WP-17): `heal` heals the character by the total */
export const ROLL_FOLLOW_UPS = ['heal'] as const;
export type RollFollowUp = (typeof ROLL_FOLLOW_UPS)[number];

/** A roll a DM role asks the player to make, as the sheet computed it */
export type RollAsk =
  | { type: 'd20'; kind: RollKind; label: string; modifier: number; ability?: Ability; /** Of a skill check: the player's own traits may give Advantage on it */ skill?: Skill }
  | { type: 'formula'; kind: RollKind; label: string; formula: string; critical?: boolean; percent?: number; then?: RollFollowUp };

/** Top-level keys of the play state that changed; null removes a key */
export type PlayPatch = Partial<Record<keyof CharacterPlayState, unknown>>;

/**
 * Keys of the play state that are maps: a change patches only the entries
 * that changed (audit WP-17), so a DM change never overwrites what the owner
 * changed meanwhile in another entry of the same map.
 */
export const PLAY_MAP_KEYS = ['spentHitDice', 'spentUses', 'companions', 'restChoices', 'restBase', 'wear', 'repairs', 'equipped', 'packs', 'liquids', 'stowedFuel', 'doses'] as const;
type PlayMapKey = (typeof PLAY_MAP_KEYS)[number];
/** Maps whose emptiness means something (nothing spent, every slot cleared); the others go when empty */
const KEEP_EMPTY: readonly PlayMapKey[] = ['spentHitDice', 'spentUses', 'equipped'];

/** Changed entries of map keys; null removes an entry */
export type PlayMerge = Partial<Record<PlayMapKey, Record<string, unknown>>>;

export type PlayRequestBody = { kind: 'change'; patch: PlayPatch; merge?: PlayMerge; at: number; fight?: string; result?: HandedOver } | { kind: 'roll'; roll: RollAsk; at: number };

/** A sealed request before it is sent */
export interface PlayRequestEnvelope {
  id: string;
  keyVersion: number;
  iv: string;
  ciphertext: string;
}

/** A stored request as the API returns it */
export interface StoredPlayRequest {
  id: string;
  kind: PlayRequestKind;
  keyVersion: number;
  iv: string;
  ciphertext: string;
  senderId: string;
  createdAt: string;
}

/** Requests older than this are dropped unopened (an old ciphertext replayed by the server) */
export const PLAY_REQUEST_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/**
 * What a fight changed (`fight`: its id) waits for the owner's next visit,
 * which may be the next evening of play: nothing else carries them once the
 * fight was deleted (plan 20261221_plan_next_stage/02, phase 3)
 */
export const FIGHT_RESULT_MAX_AGE_MS = 400 * 24 * 60 * 60 * 1000;
const MAX_LABEL = 200;
const FORMULA = /^[0-9d+\- ]{1,40}$/i;

const aad = (characterId: string, keyVersion: number, kind: PlayRequestKind, id: string) =>
  utf8ToBytes(`campaign-realms/play-request/v1|${characterId}|${keyVersion}|${kind}|${id}`);

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const isMapKey = (key: string): key is PlayMapKey => (PLAY_MAP_KEYS as readonly string[]).includes(key);
const isMap = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * What differs between two play states: maps present on both sides by
 * entry (`merge`), everything else by top-level key (`patch`, null for
 * removed keys).
 */
export function playPatch(before: CharacterPlayState, after: CharacterPlayState): { patch: PlayPatch; merge: PlayMerge } {
  const patch: PlayPatch = {};
  const merge: PlayMerge = {};
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof CharacterPlayState>;
  for (const key of keys) {
    // Says on which maximum the damage was counted, so it goes along with that and is no change of its own
    if (key === 'trackers') continue;
    // No choices are the same as an empty map of them: the first change is one entry, too
    const was: unknown = before[key] ?? (key === 'restChoices' || key === 'restBase' ? {} : undefined);
    const now: unknown = after[key] ?? (key === 'restChoices' || key === 'restBase' ? {} : undefined);
    if (same(was, now)) continue;
    if (isMapKey(key) && isMap(was) && isMap(now)) {
      const entries: Record<string, unknown> = {};
      for (const entry of new Set([...Object.keys(was), ...Object.keys(now)])) {
        if (!same(was[entry], now[entry])) entries[entry] = now[entry] === undefined ? null : now[entry];
      }
      merge[key] = entries;
      continue;
    }
    patch[key] = now === undefined ? null : now;
  }
  if ('damage' in patch && after.trackers) patch.trackers = after.trackers;
  return { patch, merge };
}

/** Applies a patch and its map entries; null when the result is no valid play state */
export function applyPlayPatch(state: CharacterPlayState, patch: PlayPatch, merge: PlayMerge = {}): CharacterPlayState | null {
  const next: Record<string, unknown> = { ...state };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete next[key];
    else next[key] = value;
  }
  for (const [key, entries] of Object.entries(merge)) {
    if (!isMapKey(key) || !isMap(entries)) return null;
    const current = isMap(next[key]) ? { ...next[key] } : {};
    for (const [entry, value] of Object.entries(entries)) {
      if (value === null) delete current[entry];
      else current[entry] = value;
    }
    if (Object.keys(current).length === 0 && !KEEP_EMPTY.includes(key)) delete next[key];
    else next[key] = current;
  }
  return parsePlayState(next);
}

/** Strict parser for an asked roll */
export function parseRollAsk(value: unknown): RollAsk | null {
  if (!isObject(value)) return null;
  const v = value;
  if (!hasOnly(v, v.type === 'd20' ? ['type', 'kind', 'label', 'modifier', 'ability', 'skill'] : ['type', 'kind', 'label', 'formula', 'critical', 'percent', 'then'])) return null;
  if (!(ROLL_KINDS as readonly unknown[]).includes(v.kind)) return null;
  if (typeof v.label !== 'string' || v.label.length === 0 || v.label.length > MAX_LABEL) return null;
  const kind = v.kind as RollKind;
  if (v.type === 'd20') {
    if (typeof v.modifier !== 'number' || !Number.isInteger(v.modifier) || Math.abs(v.modifier) > 100) return null;
    if (v.ability !== undefined && !(ABILITIES as readonly unknown[]).includes(v.ability)) return null;
    const skill = SKILLS.find((item) => item === v.skill);
    if (v.skill !== undefined && (!skill || kind !== 'skill')) return null;
    return { type: 'd20', kind, label: v.label, modifier: v.modifier, ...(v.ability ? { ability: v.ability as Ability } : {}), ...(skill ? { skill } : {}) };
  }
  if (v.type === 'formula') {
    if (typeof v.formula !== 'string' || !FORMULA.test(v.formula)) return null;
    if (v.critical !== undefined && typeof v.critical !== 'boolean') return null;
    if (v.percent !== undefined && !isInt(v.percent, 1, 100)) return null;
    if (v.then !== undefined && !isOneOf(ROLL_FOLLOW_UPS, v.then)) return null;
    return {
      type: 'formula',
      kind,
      label: v.label,
      formula: v.formula,
      ...(v.critical ? { critical: true } : {}),
      ...(v.percent !== undefined ? { percent: v.percent } : {}),
      ...(v.then !== undefined ? { then: v.then } : {}),
    };
  }
  return null;
}

async function parseBody(kind: PlayRequestKind, value: unknown): Promise<PlayRequestBody | null> {
  if (!isObject(value)) return null;
  const v = value;
  if (!hasOnly(v, kind === 'roll' ? ['kind', 'roll', 'at'] : ['kind', 'patch', 'merge', 'at', 'fight', 'result'])) return null;
  if (v.kind !== kind || typeof v.at !== 'number' || !Number.isFinite(v.at)) return null;
  if (kind === 'roll') {
    const roll = parseRollAsk(v.roll);
    return roll ? { kind, roll, at: v.at } : null;
  }
  // Values are checked when the patch is applied (`parsePlayState`); here only the shape
  if (!isMap(v.patch) || (v.merge !== undefined && (!isMap(v.merge) || !Object.entries(v.merge).every(([key, entries]) => isMapKey(key) && isMap(entries))))) return null;
  if (v.fight !== undefined && !isUuid(v.fight)) return null;
  // Rare, so its parser loads only for one
  const result = v.result === undefined ? undefined : (await import('../encounters/handedEffects')).parseHandedOver(v.result);
  if (result === null || (result && v.fight === undefined)) return null;
  return { kind, patch: v.patch, ...(v.merge !== undefined ? { merge: v.merge } : {}), at: v.at, ...(v.fight !== undefined ? { fight: v.fight } : {}), ...(result ? { result } : {}) };
}

export async function sealPlayRequest(
  key: Uint8Array,
  characterId: string,
  keyVersion: number,
  id: string,
  body: PlayRequestBody,
): Promise<{ iv: string; ciphertext: string }> {
  const context = aad(characterId, keyVersion, body.kind, id);
  // A fight is packed and padded; its parts load only where one is handed over
  if (body.kind === 'change' && body.result) return encryptPadded(key, await (await import('../encounters/handedPacking')).packHandedOver(body), context);
  return encryptJson(key, body, context);
}

function readJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(bytesToUtf8(bytes));
  } catch {
    return null;
  }
}

/** Opens a stored request; null when it can't be opened, is malformed or too old. Throws only when a part of the page doesn't load: the request then waits */
export async function openPlayRequest(key: Uint8Array, characterId: string, keyVersion: number, stored: StoredPlayRequest, now = Date.now()): Promise<PlayRequestBody | null> {
  if (stored.keyVersion !== keyVersion) return null;
  let bytes: Uint8Array;
  let packed: boolean;
  try {
    bytes = await decryptAesGcm(key, { iv: stored.iv, ciphertext: stored.ciphertext }, aad(characterId, keyVersion, stored.kind, stored.id));
    // JSON starts with a brace, a packed fight with the length in its padding, whose first byte is 0
    packed = bytes[0] === 0;
    if (packed) bytes = unpadPlaintext(bytes);
  } catch {
    return null;
  }
  const value = packed ? await (await import('../encounters/handedPacking')).unpackHandedOver(bytes) : readJson(bytes);
  const body = await parseBody(stored.kind, value);
  const maxAge = body?.kind === 'change' && body.fight ? FIGHT_RESULT_MAX_AGE_MS : PLAY_REQUEST_MAX_AGE_MS;
  if (!body || now - body.at > maxAge || body.at - now > 5 * 60 * 1000) return null;
  return body;
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

/** The server answered and took nothing; after any other failure it may have */
export class RequestRefused extends Error {}

const call = <T>(url: string, init: RequestInit | undefined, parser: Parser<T>): Promise<T> =>
  fetchWire(url, init, parser, (status, message) => new (status >= 400 && status < 500 ? RequestRefused : Error)(message ?? `HTTP ${status}`), { requireSuccess: true });

const storedRequestWire: Parser<StoredPlayRequest> = obj({
  id: str,
  kind: oneOf(['change', 'roll'] as const),
  keyVersion: int,
  iv: str,
  ciphertext: str,
  senderId: str,
  createdAt: str,
});

export async function fetchPlayRequests(characterId: string): Promise<StoredPlayRequest[]> {
  const body = await call(`/api/characters/${characterId}/play-requests`, undefined, looseObject({ requests: arr(storedRequestWire) }));
  return body.requests;
}

/** Own characters of a campaign with changes of DM roles that wait, in one answer */
export async function fetchWaitingChanges(campaignId: string): Promise<string[]> {
  return (await call(`/api/campaigns/${campaignId}/play-requests`, undefined, looseObject({ characters: arr(str) }))).characters;
}

/** Seals a request under an id of its own */
export async function envelopeFor(key: Uint8Array, characterId: string, keyVersion: number, body: PlayRequestBody, id: string = crypto.randomUUID()): Promise<PlayRequestEnvelope> {
  return { id, keyVersion, ...(await sealPlayRequest(key, characterId, keyVersion, id, body)) };
}

/** Sends a sealed request; the same one again is refused, so it counts once */
export async function postPlayRequest(characterId: string, kind: PlayRequestKind, { id, ...sealed }: PlayRequestEnvelope): Promise<void> {
  await call(`/api/characters/${characterId}/play-requests`, { method: 'POST', body: JSON.stringify({ id, kind, ...sealed }) }, looseObject({}));
}

/** Seals and sends a request (DM roles) */
export async function sendPlayRequest(key: Uint8Array, characterId: string, keyVersion: number, body: PlayRequestBody): Promise<void> {
  await postPlayRequest(characterId, body.kind, await envelopeFor(key, characterId, keyVersion, body));
}

/**
 * What became of a change its sender asks for: it waits for the owner's
 * browser, is part of the play state that browser stored, or went without
 * that. The server remembers the last two for two days, so `unknown` means
 * that it never arrived or was finished longer ago.
 */
export const PLAY_OUTCOMES = ['waiting', 'applied', 'dropped', 'unknown'] as const;
export type PlayOutcome = (typeof PLAY_OUTCOMES)[number];
/** Ids in one question; no more requests wait per character */
export const OUTCOMES_MAX = 100;

export async function fetchPlayOutcomes(characterId: string, ids: readonly string[]): Promise<Record<string, PlayOutcome>> {
  if (ids.length === 0) return {};
  const requestIds = ids.slice(0, OUTCOMES_MAX).join(',');
  return (await call(`/api/characters/${characterId}/play-requests?outcomes=${requestIds}`, undefined, looseObject({ outcomes: record(oneOf(PLAY_OUTCOMES)) }))).outcomes;
}

/** Takes an asked roll off the list, to roll or to decline it; false when it was gone: another window or device had it, or it was withdrawn */
export async function takeRollRequest(characterId: string, id: string): Promise<boolean> {
  return (await call(`/api/characters/${characterId}/play-requests`, { method: 'DELETE', body: JSON.stringify({ take: id }) }, looseObject({ taken: bool }))).taken;
}

/** Removes requests; `applied`: the owner's browser stored the play state that holds them */
export async function deletePlayRequests(characterId: string, ids: string[], applied: boolean): Promise<void> {
  if (ids.length === 0) return;
  await call(`/api/characters/${characterId}/play-requests`, { method: 'DELETE', body: JSON.stringify({ ids, applied }) }, looseObject({}));
}
