/**
 * Hands a decrypted value (a name) from one page to the next without putting
 * it into the URL (audit fix WP-03, finding F-A2-1; AGENTS.md [SEC-1]). The
 * value lives in this tab's sessionStorage, bound to the target it is meant
 * for, is read once and expires after a few minutes, so a value from an
 * abandoned click never shows up for another target.
 */

const PREFIX = 'realm-handoff:';
const MAX_AGE_MS = 10 * 60 * 1000;
const MAX_TARGET_LENGTH = 300;

export interface HandoffStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function sessionStore(): HandoffStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    // sessionStorage can be blocked (privacy settings)
    return null;
  }
}

function keyOf(target: string): string | null {
  return target && target.length <= MAX_TARGET_LENGTH ? `${PREFIX}${target}` : null;
}

/** Keeps `value` for the next page that asks for `target` */
export function storeHandoff(target: string, value: string, maxLength: number, now = Date.now(), store = sessionStore()): void {
  const key = keyOf(target);
  const trimmed = value.trim().slice(0, maxLength);
  if (!store || !key || !trimmed) return;
  try {
    store.setItem(key, JSON.stringify({ v: 1, value: trimmed, at: now }));
  } catch {
    // Storage full or blocked: the next page falls back to its own default
  }
}

/** Takes the value for `target` once; null when none, expired or malformed */
export function takeHandoff(target: string, maxLength: number, now = Date.now(), store = sessionStore()): string | null {
  const key = keyOf(target);
  if (!store || !key) return null;
  let raw: string | null = null;
  try {
    raw = store.getItem(key);
    store.removeItem(key);
  } catch {
    return null;
  }
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const record = parsed as Record<string, unknown>;
  if (Object.keys(record).some((name) => name !== 'v' && name !== 'value' && name !== 'at')) return null;
  const { v, value, at } = record;
  if (v !== 1 || typeof value !== 'string' || typeof at !== 'number' || !Number.isFinite(at)) return null;
  if (at > now || now - at > MAX_AGE_MS) return null;
  const trimmed = value.trim().slice(0, maxLength);
  return trimmed || null;
}

/** Target of the label of a fighter brought in with `?fight=` */
export const fightLabelTarget = (fight: string) => `fight-label:${fight}`;

/** Longest suggested name the content wizard takes over */
export const CONTENT_NAME_MAX = 200;

/** Target of the suggested name of a new content entry of `kind` */
export const contentNameTarget = (campaignId: string, kind: string) => `content-name:${campaignId}:${kind}`;
