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
import { decryptJson, encryptJson } from '../crypto/aes';
import { fetchWire } from '../api/client';
import { arr, int, looseObject, obj, oneOf, str, type Parser } from '../api/wire';
import { utf8ToBytes } from '../crypto/encoding';
import { ABILITIES, type Ability } from '../srd/vocabulary';
import { parseTrackFields, type TrackFields } from './encounterTrack';
import { ROLL_KINDS, type RollKind } from './rollLog';
import { parsePlayState, type CharacterPlayState } from './state';

export type PlayRequestKind = 'change' | 'roll';

/** What the owner's browser does with an asked roll's result (audit WP-17): `heal` heals the character by the total */
export const ROLL_FOLLOW_UPS = ['heal'] as const;
export type RollFollowUp = (typeof ROLL_FOLLOW_UPS)[number];

/** A roll a DM role asks the player to make, as the sheet computed it */
export type RollAsk =
  | { type: 'd20'; kind: RollKind; label: string; modifier: number; ability?: Ability }
  | { type: 'formula'; kind: RollKind; label: string; formula: string; critical?: boolean; percent?: number; then?: RollFollowUp };

/** Top-level keys of the play state that changed; null removes a key */
export type PlayPatch = Partial<Record<keyof CharacterPlayState, unknown>>;

/**
 * Keys of the play state that are maps: a change patches only the entries
 * that changed (audit WP-17), so a DM change never overwrites what the owner
 * changed meanwhile in another entry of the same map.
 */
export const PLAY_MAP_KEYS = ['spentHitDice', 'spentUses', 'companions', 'restChoices', 'wear', 'repairs', 'equipped', 'packs', 'liquids', 'stowedFuel', 'doses'] as const;
type PlayMapKey = (typeof PLAY_MAP_KEYS)[number];
/** Maps whose emptiness means something (nothing spent, every slot cleared); the others go when empty */
const KEEP_EMPTY: readonly PlayMapKey[] = ['spentHitDice', 'spentUses', 'equipped'];

/** Changed entries of map keys; null removes an entry */
export type PlayMerge = Partial<Record<PlayMapKey, Record<string, unknown>>>;

/**
 * The values a DM role hands over after a fight (`src/lib/encounters/handedOver.ts`):
 * not only where they end but also what they were read from, so the owner's
 * browser can tell what changed on the sheet since and keeps it.
 */
export interface HandedOver {
  /** The sheet's values the DM role saw */
  from: TrackFields;
  /** What the fight made of them */
  fought: TrackFields;
  /** What the DM role hands over: the same, or what it changed */
  to: TrackFields;
  /** Last event of the fight that was booked in `from` */
  booked: number;
  /** Last event of the fight */
  seq: number;
}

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
 * The values after a fight (`fight`: its id) wait for the owner's next visit,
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
    const was: unknown = before[key];
    const now: unknown = after[key];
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
  if (!hasOnly(v, v.type === 'd20' ? ['type', 'kind', 'label', 'modifier', 'ability'] : ['type', 'kind', 'label', 'formula', 'critical', 'percent', 'then'])) return null;
  if (!(ROLL_KINDS as readonly unknown[]).includes(v.kind)) return null;
  if (typeof v.label !== 'string' || v.label.length === 0 || v.label.length > MAX_LABEL) return null;
  const kind = v.kind as RollKind;
  if (v.type === 'd20') {
    if (typeof v.modifier !== 'number' || !Number.isInteger(v.modifier) || Math.abs(v.modifier) > 100) return null;
    if (v.ability !== undefined && !(ABILITIES as readonly unknown[]).includes(v.ability)) return null;
    return { type: 'd20', kind, label: v.label, modifier: v.modifier, ...(v.ability ? { ability: v.ability as Ability } : {}) };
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

const SEQ_MAX = 1_000_000;

function parseHandedOver(value: unknown): HandedOver | null {
  if (!isObject(value) || !hasOnly(value, ['from', 'fought', 'to', 'booked', 'seq']) || !isInt(value.booked, 0, SEQ_MAX) || !isInt(value.seq, 0, SEQ_MAX)) return null;
  const [from, fought, to] = [parseTrackFields(value.from), parseTrackFields(value.fought), parseTrackFields(value.to)];
  return from && fought && to ? { from, fought, to, booked: value.booked, seq: value.seq } : null;
}

function parseBody(kind: PlayRequestKind, value: unknown): PlayRequestBody | null {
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
  const result = v.result === undefined ? undefined : parseHandedOver(v.result);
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
  return encryptJson(key, body, aad(characterId, keyVersion, body.kind, id));
}

/** Opens a stored request; null when it can't be opened, is malformed or too old */
export async function openPlayRequest(key: Uint8Array, characterId: string, keyVersion: number, stored: StoredPlayRequest, now = Date.now()): Promise<PlayRequestBody | null> {
  if (stored.keyVersion !== keyVersion) return null;
  try {
    const value = await decryptJson(key, { iv: stored.iv, ciphertext: stored.ciphertext }, aad(characterId, keyVersion, stored.kind, stored.id));
    const body = parseBody(stored.kind, value);
    const maxAge = body?.kind === 'change' && body.fight ? FIGHT_RESULT_MAX_AGE_MS : PLAY_REQUEST_MAX_AGE_MS;
    if (!body || now - body.at > maxAge || body.at - now > 5 * 60 * 1000) return null;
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

/** Seals a request under a fresh id */
export async function envelopeFor(key: Uint8Array, characterId: string, keyVersion: number, body: PlayRequestBody): Promise<PlayRequestEnvelope> {
  const id = crypto.randomUUID();
  return { id, keyVersion, ...(await sealPlayRequest(key, characterId, keyVersion, id, body)) };
}

/** Seals and sends a request (DM roles) */
export async function sendPlayRequest(key: Uint8Array, characterId: string, keyVersion: number, body: PlayRequestBody): Promise<void> {
  const { id, ...sealed } = await envelopeFor(key, characterId, keyVersion, body);
  await call(`/api/characters/${characterId}/play-requests`, {
    method: 'POST',
    body: JSON.stringify({ id, kind: body.kind, ...sealed }),
  }, looseObject({}));
}

export async function deletePlayRequests(characterId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await call(`/api/characters/${characterId}/play-requests`, { method: 'DELETE', body: JSON.stringify({ ids }) }, looseObject({}));
}
