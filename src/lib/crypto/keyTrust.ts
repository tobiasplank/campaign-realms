/**
 * Pinned public keys of other users (phase 12, trust on first use).
 *
 * The first time this browser sees a user's keys it remembers them. If the
 * server later hands out different keys, the user counts as "changed": the
 * DM client hands them no campaign or content keys until someone compares
 * the fingerprint and accepts the new keys. Comparing the fingerprint once
 * also marks the user as verified.
 *
 * The pins live in localStorage, per signed-in user and device; the server
 * never sees or changes them. A new device starts with empty pins.
 */
import { bool, obj, parseWire, str } from '../api/wire';
import type { PublicIdentityKeys } from './fingerprint';

const STORAGE_PREFIX = 'realm-key-trust:';

export type TrustStatus = 'verified' | 'unverified' | 'changed';

interface TrustRecord {
  keys: PublicIdentityKeys;
  /** Set once the fingerprint of `keys` was compared */
  verified: boolean;
  firstSeen: string;
}

type TrustStore = Record<string, TrustRecord>;

const parseTrustRecord = obj(
  { keys: obj({ x25519PublicKey: str, mlkemPublicKey: str }, { ed25519PublicKey: str, mldsaPublicKey: str }), verified: bool, firstSeen: str },
);

/** Pins from storage; damaged entries are dropped, so they count as never seen (not as "same keys") */
export function parseTrustStore(value: unknown): TrustStore {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const store: TrustStore = {};
  for (const [userId, record] of Object.entries(value)) {
    const parsed = parseWire(parseTrustRecord, record);
    if (parsed) store[userId] = parsed;
  }
  return store;
}

export interface TrustStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const defaultStorage = (): TrustStorage | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

function read(viewerId: string, storage: TrustStorage | null): TrustStore {
  if (!storage) return {};
  try {
    const value: unknown = JSON.parse(storage.getItem(STORAGE_PREFIX + viewerId) ?? '{}');
    return parseTrustStore(value);
  } catch {
    return {};
  }
}

function write(viewerId: string, store: TrustStore, storage: TrustStorage | null): void {
  try {
    storage?.setItem(STORAGE_PREFIX + viewerId, JSON.stringify(store));
  } catch {
    // Storage full or blocked: pins stay for this page only.
  }
}

const FIELDS = ['x25519PublicKey', 'mlkemPublicKey', 'ed25519PublicKey', 'mldsaPublicKey'] as const;

/** True if every key both sides know is the same */
function sameKeys(pinned: PublicIdentityKeys, seen: PublicIdentityKeys): boolean {
  return FIELDS.every((field) => !pinned[field] || !seen[field] || pinned[field] === seen[field]);
}

/** Pinned keys with the fields the new sighting adds (signing keys seen later) */
function merged(pinned: PublicIdentityKeys, seen: PublicIdentityKeys): PublicIdentityKeys {
  const keys = { ...pinned };
  for (const field of FIELDS) if (!keys[field] && seen[field]) keys[field] = seen[field];
  return keys;
}

export interface KeyTrust {
  /** Status of the keys the server reports now; pins them on first sight */
  observe(userId: string, keys: PublicIdentityKeys): TrustStatus;
  /** Pins `keys` as compared (accepts a change as well) */
  markVerified(userId: string, keys: PublicIdentityKeys): void;
  /** Pins new keys without comparing them */
  acceptChange(userId: string, keys: PublicIdentityKeys): void;
  /** Splits recipients into trusted ones and users whose keys changed */
  screen<T extends { userId: string; publicKeys: PublicIdentityKeys }>(recipients: readonly T[]): { trusted: T[]; changed: string[] };
}

export function keyTrust(viewerId: string, storage: TrustStorage | null = defaultStorage()): KeyTrust {
  const pin = (userId: string, keys: PublicIdentityKeys, verified: boolean) => {
    const store = read(viewerId, storage);
    store[userId] = { keys: { ...keys }, verified, firstSeen: store[userId]?.firstSeen ?? new Date().toISOString() };
    write(viewerId, store, storage);
  };
  const observe = (userId: string, keys: PublicIdentityKeys): TrustStatus => {
    if (userId === viewerId) return 'verified';
    const store = read(viewerId, storage);
    const pinned = store[userId];
    if (!pinned) {
      pin(userId, keys, false);
      return 'unverified';
    }
    if (!sameKeys(pinned.keys, keys)) return 'changed';
    const keysNow = merged(pinned.keys, keys);
    if (FIELDS.some((field) => keysNow[field] !== pinned.keys[field])) {
      store[userId] = { ...pinned, keys: keysNow };
      write(viewerId, store, storage);
    }
    return pinned.verified ? 'verified' : 'unverified';
  };
  return {
    observe,
    markVerified: (userId, keys) => pin(userId, keys, true),
    acceptChange: (userId, keys) => pin(userId, keys, false),
    screen(recipients) {
      const trusted: (typeof recipients)[number][] = [];
      const changed = new Set<string>();
      for (const recipient of recipients) {
        if (observe(recipient.userId, recipient.publicKeys) === 'changed') changed.add(recipient.userId);
        else trusted.push(recipient);
      }
      return { trusted, changed: [...changed] };
    },
  };
}
