/**
 * Keeps an unlocked identity across page loads and tabs of one browser, so
 * the vault password is asked once after login (/login/unlock) instead of on
 * every navigation or new tab.
 *
 * - A non-extractable AES key lives in IndexedDB: scripts can use it, but its
 *   bytes can't be read or sent anywhere.
 * - The private keys, encrypted with that key, live next to it in IndexedDB
 *   with the time of unlocking and of the last activity.
 * - The session ends after SESSION_MAX_AGE_MS, after SESSION_IDLE_MS without
 *   activity, on logout and on "lock"; every open tab of the browser locks at
 *   once (BroadcastChannel).
 *
 * Where the member does not stay signed in (staySignedIn.ts), the browser may
 * belong to somebody else: the stored keys are then sealed a second time, with
 * a secret only the open tabs hold. When the last one closes, nothing opens
 * them any more. A new tab asks the others for it.
 *
 * Without IndexedDB (private mode, blocked storage) the identity stays in
 * memory for the current page only; the unlock step says so (`keepsIdentity`).
 */
import { decryptJson, encryptJson } from './aes';
import { base64ToBytes, bytesToBase64, toBufferSource } from './encoding';
import { parseHybridPrivateKeys } from './vaultWire';
import { bool, int, num, obj, parseWire, str } from '../api/wire';
import { endMenuUse } from '../campaign/menuUseStore';
import { announceAccountChange } from './accountChange';
import { announceSessionEnd, pageAccount as shownAccount, staysSignedIn } from './sessionEnd';
import { cryptoMemoryStore } from './memoryStore';
import { notifyIdentityUnlocked } from '../realtime/events';
import type { AesEncryptedPayload, HybridPrivateKeys, HybridPublicKeys } from './types';

const DB_NAME = 'campaign-realms';
const DB_STORE = 'session-keys';
const DB_KEY = 'identity';
const RECORD_KEY = 'identity-record';
/** Former per-tab storage (sessionStorage), read once and moved */
const LEGACY_STORAGE_KEY = 'campaign-realms.identity';
const CHANNEL_NAME = 'campaign-realms.identity';
const TAB_SECRET_KEY = 'campaign-realms.tab-secret';
/** How long a new tab waits for the others */
const ASK_TABS_MS = 400;

export const SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;
export const SESSION_IDLE_MS = 2 * 60 * 60 * 1000;
const TOUCH_INTERVAL_MS = 60 * 1000;

export interface StoredIdentity {
  userId: string;
  payload: AesEncryptedPayload;
  publicKeys: HybridPublicKeys;
  unlockedAt: number;
  lastActiveAt: number;
  /** Sealed with the secret of the open tabs as well */
  tied?: boolean;
}

/** Whether a stored session may still be used at `now` */
export function isSessionUsable(stored: Pick<StoredIdentity, 'unlockedAt' | 'lastActiveAt'>, now: number): boolean {
  return now - stored.unlockedAt < SESSION_MAX_AGE_MS && now - stored.lastActiveAt < SESSION_IDLE_MS && stored.unlockedAt <= now;
}

type ChannelMessage = { type: 'locked' } | { type: 'ended' } | { type: 'unlocked'; userId: string } | { type: 'ask' } | { type: 'secret'; secret: string };

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(DB_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = run(db.transaction(DB_STORE, mode).objectStore(DB_STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

async function sessionKey(create: boolean): Promise<CryptoKey | null> {
  const existing = await withStore<CryptoKey | undefined>('readonly', (store) => store.get(DB_KEY));
  if (existing || !create) return existing ?? null;
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await withStore('readwrite', (store) => store.put(key, DB_KEY));
  return key;
}

const storedPublicKeys = obj({ x25519PublicKey: str, mlkemPublicKey: str }, { ed25519PublicKey: str, mldsaPublicKey: str, keyVersion: int });
const storedPayload = obj({ ciphertext: str, iv: str });
const parseStoredIdentity = obj({ userId: str, payload: storedPayload, publicKeys: storedPublicKeys, unlockedAt: num, lastActiveAt: num }, { tied: bool });
const parseLegacyIdentity = obj({ userId: str, payload: storedPayload, publicKeys: storedPublicKeys });

/** The stored session; a damaged record reads as none, so the vault asks again */
const readRecord = async (): Promise<StoredIdentity | null> => parseWire(parseStoredIdentity, await withStore<unknown>('readonly', (store) => store.get(RECORD_KEY)));
const writeRecord = (record: StoredIdentity) => withStore('readwrite', (store) => store.put(record, RECORD_KEY));

function readLegacyRecord(): Omit<StoredIdentity, 'unlockedAt' | 'lastActiveAt'> | null {
  try {
    const raw = sessionStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(LEGACY_STORAGE_KEY);
    const value: unknown = JSON.parse(raw);
    return parseWire(parseLegacyIdentity, value);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// The secret of the open tabs
// ---------------------------------------------------------------------------

function readTabSecret(): string | null {
  try {
    return sessionStorage.getItem(TAB_SECRET_KEY);
  } catch {
    return null;
  }
}

const tabKey = (secret: string) => crypto.subtle.importKey('raw', toBufferSource(base64ToBytes(secret)), 'AES-GCM', false, ['encrypt', 'decrypt']);

/** Seals the keys once more, unless the member stays signed in */
async function sealForTabs(payload: AesEncryptedPayload, stays: boolean): Promise<Pick<StoredIdentity, 'payload' | 'tied'>> {
  if (stays) return { payload };
  const secret = readTabSecret() ?? bytesToBase64(crypto.getRandomValues(new Uint8Array(32)));
  const sealed = await encryptJson(await tabKey(secret), payload);
  sessionStorage.setItem(TAB_SECRET_KEY, secret);
  return { payload: sealed, tied: true };
}

async function openWith(secret: string, sealed: AesEncryptedPayload): Promise<AesEncryptedPayload | null> {
  try {
    return parseWire(storedPayload, await decryptJson(await tabKey(secret), sealed));
  } catch {
    return null;
  }
}

/** Asks the other tabs for their secret; null when none has the right one */
function askTabs(sealed: AesEncryptedPayload): Promise<AesEncryptedPayload | null> {
  if (typeof BroadcastChannel === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const asking = new BroadcastChannel(CHANNEL_NAME);
    const finish = (payload: AesEncryptedPayload | null) => {
      clearTimeout(timer);
      asking.close();
      resolve(payload);
    };
    const timer = setTimeout(() => finish(null), ASK_TABS_MS);
    asking.onmessage = (event: MessageEvent<ChannelMessage>) => {
      const message = event.data;
      if (message?.type !== 'secret' || typeof message.secret !== 'string') return;
      void openWith(message.secret, sealed).then((payload) => {
        if (!payload) return;
        try {
          sessionStorage.setItem(TAB_SECRET_KEY, message.secret);
        } catch {
          // The next page asks again
        }
        finish(payload);
      });
    };
    asking.postMessage({ type: 'ask' } satisfies ChannelMessage);
  });
}

/** What the stored key opens; null when the tabs that could open it are gone */
async function openForTab({ payload, tied }: StoredIdentity): Promise<AesEncryptedPayload | null> {
  if (!tied) return payload;
  const secret = readTabSecret();
  return (secret && (await openWith(secret, payload))) || askTabs(payload);
}

// ---------------------------------------------------------------------------
// Activity and other tabs
// ---------------------------------------------------------------------------

let channel: BroadcastChannel | null = null;
/** The account this page was opened for */
let pageAccount: string | null = null;
let activityInstalled = false;
let lastTouch = 0;

function broadcast(message: ChannelMessage): void {
  try {
    ensureChannel()?.postMessage(message);
  } catch {
    // no BroadcastChannel: other tabs notice on their next page load
  }
}

function ensureChannel(): BroadcastChannel | null {
  if (channel || typeof BroadcastChannel === 'undefined') return channel;
  channel = new BroadcastChannel(CHANNEL_NAME);
  channel.onmessage = (event: MessageEvent<ChannelMessage>) => {
    const message = event.data;
    if (message?.type === 'ask') {
      const secret = readTabSecret();
      if (secret) broadcast({ type: 'secret', secret });
      return;
    }
    if (message?.type === 'unlocked' && pageAccount !== null && message.userId !== pageAccount) {
      // All tabs share one sign-in, which is the other account's now
      announceAccountChange(true);
      return;
    }
    if (message?.type === 'ended') {
      // They share the sign-in too; a reload could be held back by typed text. Pages seen signed out stay
      if (shownAccount() !== null || cryptoMemoryStore.isUnlocked()) announceSessionEnd();
      return;
    }
    if (message?.type === 'locked' && cryptoMemoryStore.isUnlocked()) {
      // Islands keep the identity in their state; a reload makes them ask again
      cryptoMemoryStore.lock();
      window.location.reload();
    } else if (message?.type === 'unlocked' && !cryptoMemoryStore.isUnlocked()) {
      void restoreIdentitySession(message.userId).then((restored) => {
        if (restored) notifyIdentityUnlocked();
      });
    }
  };
  return channel;
}

/** Marks the session as in use, at most once per minute */
async function touch(): Promise<void> {
  const now = Date.now();
  if (now - lastTouch < TOUCH_INTERVAL_MS) return;
  lastTouch = now;
  try {
    const record = await readRecord();
    if (record && isSessionUsable(record, now)) await writeRecord({ ...record, lastActiveAt: now });
  } catch {
    // storage unavailable
  }
}

function installActivityTracking(): void {
  if (activityInstalled || typeof window === 'undefined') return;
  activityInstalled = true;
  const onActivity = () => void touch();
  window.addEventListener('pointerdown', onActivity, { passive: true });
  window.addEventListener('keydown', onActivity, { passive: true });
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function saveIdentitySession(userId: string, privateKeys: HybridPrivateKeys, publicKeys: HybridPublicKeys): Promise<void> {
  try {
    const key = await sessionKey(true);
    if (!key) return;
    const now = Date.now();
    await writeRecord({ userId, ...(await sealForTabs(await encryptJson(key, privateKeys), staysSignedIn())), publicKeys, unlockedAt: now, lastActiveAt: now });
    lastTouch = now;
    installActivityTracking();
    broadcast({ type: 'unlocked', userId });
  } catch {
    // Storage unavailable: the identity lasts for this page only.
  }
}

/** Whether the unlocked identity outlives this page: false when the browser blocks its storage */
export async function keepsIdentity(userId: string): Promise<boolean> {
  try {
    return (await readRecord())?.userId === userId && (await sessionKey(false)) !== null;
  } catch {
    return false;
  }
}

/** Puts a stored identity of this user back into the memory store; false when there is none */
export async function restoreIdentitySession(userId: string): Promise<boolean> {
  pageAccount = userId;
  ensureChannel();
  if (cryptoMemoryStore.isUnlocked()) return cryptoMemoryStore.getUserId() === userId;
  try {
    const legacy = readLegacyRecord();
    let record = await readRecord();
    const now = Date.now();
    if (!record && legacy) record = { ...legacy, unlockedAt: now, lastActiveAt: now };
    if (!record) return false;
    if (record.userId !== userId || !isSessionUsable(record, now)) {
      // Another account in this browser, or expired: never reuse it
      await clearIdentitySession(false);
      return false;
    }
    const key = await sessionKey(false);
    if (!key) return false;
    const payload = await openForTab(record);
    // Left as it is: an open tab that did not answer in time may still use it
    if (!payload) return false;
    const privateKeys = parseHybridPrivateKeys(await decryptJson(key, payload));
    if (!privateKeys) {
      await clearIdentitySession(false);
      return false;
    }
    cryptoMemoryStore.setIdentity(userId, privateKeys, record.publicKeys);
    await writeRecord({ ...record, lastActiveAt: now });
    lastTouch = now;
    installActivityTracking();
    return true;
  } catch {
    return false;
  }
}

/**
 * Forgets the stored identity (logout, "lock", expiry). With `everywhere`,
 * all other open tabs of this browser lock as well.
 */
export async function clearIdentitySession(everywhere = true): Promise<void> {
  try {
    sessionStorage.removeItem(LEGACY_STORAGE_KEY);
    sessionStorage.removeItem(TAB_SECRET_KEY);
  } catch {
    // nothing stored
  }
  try {
    await withStore('readwrite', (store) => store.delete(RECORD_KEY));
    await withStore('readwrite', (store) => store.delete(DB_KEY));
  } catch {
    // nothing stored
  }
  if (everywhere) broadcast({ type: 'locked' });
}

/** Forgets the stored identity and menu counts because the sign-in has ended; every other tab of this browser leaves for the login as well (sessionEnd.ts) */
export async function endIdentitySession(): Promise<void> {
  endMenuUse();
  await clearIdentitySession(false);
  broadcast({ type: 'ended' });
}
