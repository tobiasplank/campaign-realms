/**
 * Encryption of private journal entries (alpha A4).
 *
 * The key is derived from the author's own private keys for one campaign,
 * so only the author can read or write entries: no DM key, no wrapped key
 * on the server, and the server can't forge an entry (it doesn't know the
 * key). Every ciphertext is bound to user, campaign, entry, kind and revision, so
 * the server can't swap entries or serve an older revision as the current
 * one unnoticed.
 */
import { decryptAesGcm, encryptAesGcm, importAesKey } from '../crypto/aes';
import { base64ToBytes, bytesToUtf8, utf8ToBytes } from '../crypto/encoding';
import { hkdfSha256 } from '../crypto/kdf';
import { padPlaintext, unpadPlaintext } from '../crypto/padding';
import type { HybridPrivateKeys } from '../crypto/types';

export interface PrivateEntryContext {
  userId: string;
  campaignId: string;
  entryId: string;
  /** 'entry' or 'notes' (the cockpit notes) */
  kind: string;
  revision: number;
}

export interface SealedPrivateEntry {
  iv: string;
  ciphertext: string;
}

const SALT = utf8ToBytes('campaign-realms/journal-private-key/v1');
const aad = (ctx: PrivateEntryContext) => utf8ToBytes(`campaign-realms/journal-private/v1|${ctx.userId}|${ctx.campaignId}|${ctx.entryId}|${ctx.kind}|${ctx.revision}`);

/** The author's key for private entries of one campaign */
export async function derivePrivateJournalKey(privateKeys: HybridPrivateKeys, userId: string, campaignId: string): Promise<CryptoKey> {
  const x25519 = base64ToBytes(privateKeys.x25519PrivateKey);
  const mlkem = base64ToBytes(privateKeys.mlkemSecretKey);
  const ikm = new Uint8Array(x25519.length + mlkem.length);
  ikm.set(x25519);
  ikm.set(mlkem, x25519.length);
  const raw = await hkdfSha256(ikm, SALT, utf8ToBytes(`${userId}|${campaignId}`));
  ikm.fill(0);
  const key = await importAesKey(raw);
  raw.fill(0);
  return key;
}

/** Throws PaddingError when the entry exceeds the largest ciphertext tier */
export async function sealPrivateEntry(key: CryptoKey, ctx: PrivateEntryContext, value: unknown): Promise<SealedPrivateEntry> {
  const { iv, ciphertext } = await encryptAesGcm(key, padPlaintext(utf8ToBytes(JSON.stringify(value))), aad(ctx));
  return { iv, ciphertext };
}

/** Returns parsed, still untrusted JSON; throws on any mismatch */
export async function openPrivateEntry(key: CryptoKey, ctx: PrivateEntryContext, sealed: SealedPrivateEntry): Promise<unknown> {
  const padded = await decryptAesGcm(key, sealed, aad(ctx));
  return JSON.parse(bytesToUtf8(unpadPlaintext(padded)));
}
