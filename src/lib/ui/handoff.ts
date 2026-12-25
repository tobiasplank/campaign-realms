/**
 * Hands a decrypted value (a name) from one page to the next without putting
 * it into the URL (audit fix WP-03, finding F-A2-1; AGENTS.md [SEC-1]). The
 * value lives in this tab's sessionStorage, bound to the target it is meant
 * for, is read once and expires after a few minutes, so a value from an
 * abandoned click never shows up for another target.
 */
import { hasOnly, isObject, isText } from '../validate';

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
export function takeHandoff(target: string, maxLength: number, now = Date.now(), store = sessionStore(), maxAge = MAX_AGE_MS): string | null {
  const key = keyOf(target);
  if (!store || !key) return null;
  let raw: string | null;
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
  if (!isObject(parsed)) return null;
  const record = parsed;
  if (Object.keys(record).some((name) => name !== 'v' && name !== 'value' && name !== 'at')) return null;
  const { v, value, at } = record;
  if (v !== 1 || typeof value !== 'string' || typeof at !== 'number' || !Number.isFinite(at)) return null;
  if (at > now || now - at > maxAge) return null;
  const trimmed = value.trim().slice(0, maxLength);
  return trimmed || null;
}

/**
 * Takes the value for `target` and keeps it with this page of the tab's
 * history, so it is still there when the page loads again; every other page
 * finds nothing. For values that are no secret of the campaign, such as the
 * slug of an SRD entry.
 */
export function takePageHandoff(target: string, maxLength: number, history: Pick<History, 'state' | 'replaceState'> = window.history, now = Date.now(), store = sessionStore()): string | null {
  const taken = takeHandoff(target, maxLength, now, store);
  const state = isObject(history.state) ? history.state : {};
  if (taken) {
    history.replaceState({ ...state, handoff: { target, value: taken } }, '');
    return taken;
  }
  const kept = state.handoff;
  return isObject(kept) && kept.target === target && isText(kept.value, maxLength) ? kept.value : null;
}

/** Target of the label of a fighter brought in with `?fight=` */
export const fightLabelTarget = (fight: string) => `fight-label:${fight}`;

/** Longest suggested name the content wizard takes over */
export const CONTENT_NAME_MAX = 200;

/** Target of the suggested name of a new content entry of `kind` */
export const contentNameTarget = (campaignId: string, kind: string) => `content-name:${campaignId}:${kind}`;

/** Target of the SRD entry (slug) a new content entry of `kind` starts from, when it was chosen for encrypted content */
export const contentTemplateTarget = (campaignId: string, kind: string) => `content-template:${campaignId}:${kind}`;

const contentDetailsTarget = (campaignId: string, kind: string) => `content-details:${campaignId}:${kind}`;
/** Longest suggested description, and room for its envelope with escaped characters */
export const CONTENT_DESCRIPTION_MAX = 2000;
const CONTENT_DETAILS_MAX = CONTENT_DESCRIPTION_MAX * 6 + 100;

/** What a new content entry starts with besides its name */
export interface ContentDetails {
  description?: string;
  /** Only DM roles see it at first */
  secret?: true;
}

export function storeContentDetails(campaignId: string, kind: string, details: ContentDetails, now = Date.now(), store = sessionStore()): void {
  storeHandoff(contentDetailsTarget(campaignId, kind), JSON.stringify(details), CONTENT_DETAILS_MAX, now, store);
}

export function takeContentDetails(campaignId: string, kind: string, now = Date.now(), store = sessionStore()): ContentDetails {
  const stored = takeHandoff(contentDetailsTarget(campaignId, kind), CONTENT_DETAILS_MAX, now, store);
  if (!stored) return {};
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch {
    return {};
  }
  if (!isObject(value) || !hasOnly(value, ['description', 'secret'])) return {};
  return { ...(isText(value.description, CONTENT_DESCRIPTION_MAX) ? { description: value.description } : {}), ...(value.secret === true ? { secret: true } : {}) };
}
