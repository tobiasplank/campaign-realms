/**
 * Keeps an unlocked identity across page loads of one browser tab, so the
 * vault password isn't asked on every navigation.
 *
 * - A non-extractable AES key lives in IndexedDB: scripts can use it, but
 *   its bytes can't be read or sent anywhere.
 * - The private keys, encrypted with that key, live in sessionStorage. They
 *   vanish when the tab is closed and on logout (`clearIdentitySession`).
 *
 * Without IndexedDB or sessionStorage (private mode, blocked storage) the
 * identity stays in memory for the current page only.
 */
import { decryptJson, encryptJson } from './aes';
import { cryptoMemoryStore } from './memoryStore';
import type { AesEncryptedPayload, HybridPrivateKeys, HybridPublicKeys } from './types';

const STORAGE_KEY = 'campaign-realms.identity';
const DB_NAME = 'campaign-realms';
const DB_STORE = 'session-keys';
const DB_KEY = 'identity';

interface StoredIdentity {
  userId: string;
  payload: AesEncryptedPayload;
  publicKeys: HybridPublicKeys;
}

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

export async function saveIdentitySession(userId: string, privateKeys: HybridPrivateKeys, publicKeys: HybridPublicKeys): Promise<void> {
  try {
    const key = await sessionKey(true);
    if (!key) return;
    const stored: StoredIdentity = { userId, payload: await encryptJson(key, privateKeys), publicKeys };
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Storage unavailable: the identity lasts for this page only.
  }
}

/** Puts a stored identity of this user back into the memory store; false when there is none */
export async function restoreIdentitySession(userId: string): Promise<boolean> {
  if (cryptoMemoryStore.isUnlocked()) return true;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const stored = JSON.parse(raw) as StoredIdentity;
    if (stored.userId !== userId) {
      sessionStorage.removeItem(STORAGE_KEY);
      return false;
    }
    const key = await sessionKey(false);
    if (!key) return false;
    const privateKeys = await decryptJson<HybridPrivateKeys>(key, stored.payload);
    cryptoMemoryStore.setIdentity(userId, privateKeys, stored.publicKeys);
    return true;
  } catch {
    return false;
  }
}

/** Forgets the stored identity (logout, "lock") */
export async function clearIdentitySession(): Promise<void> {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // nothing stored
  }
  try {
    await withStore('readwrite', (store) => store.delete(DB_KEY));
  } catch {
    // nothing stored
  }
}
