/**
 * Cryptographic Recovery Seed (BIP-39 Mnemonic Phrase)
 * Allows users to unlock and restore their Identity Key Vault
 * if their password is lost, without any backend backdoor.
 */

import { generateMnemonic, mnemonicToSeedSync, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { utf8ToBytes } from './encoding';
import { hkdfSha256 } from './kdf';

/**
 * Generates a 12-word cryptographic BIP-39 mnemonic phrase (128-bit entropy)
 */
export function generateRecoveryMnemonic(strength: 128 | 256 = 128): string {
  return generateMnemonic(wordlist, strength);
}

/**
 * Validates a recovery phrase against the BIP-39 dictionary and checksum
 */
export function verifyRecoveryMnemonic(mnemonic: string): boolean {
  const normalized = mnemonic.trim().toLowerCase().replace(/\s+/g, ' ');
  return validateMnemonic(normalized, wordlist);
}

/**
 * Derives a 256-bit symmetric vault encryption key from a BIP-39 mnemonic phrase
 */
export async function deriveVaultKeyFromMnemonic(
  mnemonic: string,
  passphrase: string = '',
  salt: Uint8Array = new Uint8Array(32)
): Promise<Uint8Array> {
  const normalized = mnemonic.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!validateMnemonic(normalized, wordlist)) {
    throw new Error('Invalid recovery seed mnemonic');
  }

  // BIP-39 master seed (64 bytes)
  const masterSeed = mnemonicToSeedSync(normalized, passphrase);

  // Derive 256-bit key via HKDF
  const info = utf8ToBytes('CampaignRealms-RecoverySeed-v1');
  return await hkdfSha256(masterSeed, salt, info, 32);
}
