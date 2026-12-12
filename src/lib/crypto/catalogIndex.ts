/**
 * Encryption of the personal catalog index (plan section 7.6, phase 11b).
 *
 * Every save uses a fresh key, wrapped for the owner's own public keys.
 * Key and ciphertext are bound to the user and the row revision, so the
 * server can't hand one user's index to another or replay an older one
 * under a newer revision unnoticed. The index is a cache; a rollback to an
 * older revision only costs some decryption work on the next visit.
 */
import { decryptAesGcm, encryptAesGcm, generateRawAesKey } from './aes';
import { bytesToUtf8, utf8ToBytes } from './encoding';
import { openKeyHybrid, sealKeyHybrid } from './keyWrap';
import { padPlaintext, unpadPlaintext } from './padding';
import type { HybridPrivateKeys, HybridPublicKeys } from './types';

export interface SealedCatalogIndex {
  revision: number;
  wrappedKey: string;
  iv: string;
  ciphertext: string;
}

const keyAad = (userId: string) => utf8ToBytes(`campaign-realms/catalog-index-key/v1|${userId}`);
const dataAad = (userId: string, revision: number) => utf8ToBytes(`campaign-realms/catalog-index/v1|${userId}|${revision}`);

/** Throws PaddingError when the index exceeds the largest ciphertext tier */
export async function sealCatalogIndex(value: unknown, userId: string, revision: number, owner: HybridPublicKeys): Promise<SealedCatalogIndex> {
  const key = generateRawAesKey();
  const padded = padPlaintext(utf8ToBytes(JSON.stringify(value)));
  const { iv, ciphertext } = await encryptAesGcm(key, padded, dataAad(userId, revision));
  return { revision, wrappedKey: await sealKeyHybrid(key, keyAad(userId), owner), iv, ciphertext };
}

/** Returns the parsed JSON; throws on any mismatch */
export async function openCatalogIndex(sealed: SealedCatalogIndex, userId: string, owner: HybridPrivateKeys): Promise<unknown> {
  const key = await openKeyHybrid(sealed.wrappedKey, keyAad(userId), owner);
  const padded = await decryptAesGcm(key, { iv: sealed.iv, ciphertext: sealed.ciphertext }, dataAad(userId, sealed.revision));
  return JSON.parse(bytesToUtf8(unpadPlaintext(padded)));
}
