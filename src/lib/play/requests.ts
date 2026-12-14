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
import { hasOnly, isInt } from '../validate';
import { decryptJson, encryptJson } from '../crypto/aes';
import { utf8ToBytes } from '../crypto/encoding';
import { ABILITIES, type Ability } from '../srd/schema';
import { ROLL_KINDS, type RollKind } from './rollLog';
import { parsePlayState, type CharacterPlayState } from './state';

export type PlayRequestKind = 'change' | 'roll';

/** A roll a DM role asks the player to make, as the sheet computed it */
export type RollAsk =
  | { type: 'd20'; kind: RollKind; label: string; modifier: number; ability?: Ability }
  | { type: 'formula'; kind: RollKind; label: string; formula: string; critical?: boolean; percent?: number };

/** Top-level keys of the play state that changed; null removes a key */
export type PlayPatch = Partial<Record<keyof CharacterPlayState, unknown>>;

export type PlayRequestBody = { kind: 'change'; patch: PlayPatch; at: number } | { kind: 'roll'; roll: RollAsk; at: number };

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
const MAX_LABEL = 200;
const FORMULA = /^[0-9d+\- ]{1,40}$/i;

const aad = (characterId: string, keyVersion: number, kind: PlayRequestKind, id: string) =>
  utf8ToBytes(`campaign-realms/play-request/v1|${characterId}|${keyVersion}|${kind}|${id}`);

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The top-level keys that differ between two play states (null for removed keys) */
export function playPatch(before: CharacterPlayState, after: CharacterPlayState): PlayPatch {
  const patch: PlayPatch = {};
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof CharacterPlayState>;
  for (const key of keys) {
    if (same(before[key], after[key])) continue;
    patch[key] = after[key] === undefined ? null : after[key];
  }
  return patch;
}

/** Applies a patch; null when the result is no valid play state */
export function applyPlayPatch(state: CharacterPlayState, patch: PlayPatch): CharacterPlayState | null {
  const next: Record<string, unknown> = { ...state };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete next[key];
    else next[key] = value;
  }
  return parsePlayState(next);
}

/** Strict parser for an asked roll */
export function parseRollAsk(value: unknown): RollAsk | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (!hasOnly(v, v.type === 'd20' ? ['type', 'kind', 'label', 'modifier', 'ability'] : ['type', 'kind', 'label', 'formula', 'critical', 'percent'])) return null;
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
    return {
      type: 'formula',
      kind,
      label: v.label,
      formula: v.formula,
      ...(v.critical ? { critical: true } : {}),
      ...(v.percent !== undefined ? { percent: v.percent } : {}),
    };
  }
  return null;
}

function parseBody(kind: PlayRequestKind, value: unknown): PlayRequestBody | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (!hasOnly(v, ['kind', kind === 'roll' ? 'roll' : 'patch', 'at'])) return null;
  if (v.kind !== kind || typeof v.at !== 'number' || !Number.isFinite(v.at)) return null;
  if (kind === 'roll') {
    const roll = parseRollAsk(v.roll);
    return roll ? { kind, roll, at: v.at } : null;
  }
  if (!v.patch || typeof v.patch !== 'object' || Array.isArray(v.patch)) return null;
  return { kind, patch: v.patch as PlayPatch, at: v.at };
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
    if (!body || now - body.at > PLAY_REQUEST_MAX_AGE_MS || body.at - now > 5 * 60 * 1000) return null;
    return body;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { headers: { 'content-type': 'application/json' }, ...init });
  const body = (await response.json().catch(() => null)) as ({ success: boolean; error?: string } & T) | null;
  if (!response.ok || !body?.success) throw new Error(body?.error ?? `HTTP ${response.status}`);
  return body;
}

export async function fetchPlayRequests(characterId: string): Promise<StoredPlayRequest[]> {
  const body = await call<{ requests: StoredPlayRequest[] }>(`/api/characters/${characterId}/play-requests`);
  return body.requests;
}

/** Seals and sends a request (DM roles) */
export async function sendPlayRequest(key: Uint8Array, characterId: string, keyVersion: number, body: PlayRequestBody): Promise<void> {
  const id = crypto.randomUUID();
  const sealed = await sealPlayRequest(key, characterId, keyVersion, id, body);
  await call(`/api/characters/${characterId}/play-requests`, {
    method: 'POST',
    body: JSON.stringify({ id, kind: body.kind, keyVersion, ...sealed }),
  });
}

export async function deletePlayRequests(characterId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await call(`/api/characters/${characterId}/play-requests`, { method: 'DELETE', body: JSON.stringify({ ids }) });
}
