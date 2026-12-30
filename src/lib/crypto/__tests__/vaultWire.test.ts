/** Strict parsing of /api/crypto/vault bodies and answers (audit WP-04, F-A2-3) */
import { describe, expect, it } from 'vitest';
import { reencryptRecoveryVault } from '../vault';
import { generateRecoveryMnemonic } from '../recoverySeed';
import { isVaultEnvelope, parseHybridPrivateKeys, parseVaultEnvelope, parseVaultPublicKeys, parseVaultResponse, parseVaultUpload, VAULT_ENVELOPE_MAX_LENGTH } from '../vaultWire';

const b64 = (bytes: number) => Buffer.from(new Uint8Array(bytes).fill(7)).toString('base64');
const envelope = JSON.stringify({ ciphertext: b64(8000), iv: b64(12) });
const salt = b64(32);
const publicKeys = { x25519PublicKey: b64(32), mlkemPublicKey: b64(1184), keyVersion: 1 };
const signing = { ed25519PublicKey: b64(32), mldsaPublicKey: b64(1952) };
const passwordVault = { vaultType: 'password_argon2id', encryptedPrivateKey: envelope, kdfSalt: salt, iterations: 3 };
const seedVault = { vaultType: 'recovery_seed', encryptedPrivateKey: envelope, kdfSalt: salt, iterations: 1 };

describe('vault envelope', () => {
  it('accepts the AES-GCM envelope the browser writes', () => {
    expect(isVaultEnvelope(envelope)).toBe(true);
    expect(isVaultEnvelope(JSON.stringify({ iv: b64(12), ciphertext: b64(10) }))).toBe(true);
  });

  it('rejects other shapes, sizes and text', () => {
    expect(isVaultEnvelope('plain text')).toBe(false);
    expect(isVaultEnvelope(JSON.stringify({ ciphertext: b64(10), iv: b64(12), note: 'x' }))).toBe(false);
    expect(isVaultEnvelope(JSON.stringify({ ciphertext: 'not base64!', iv: b64(12) }))).toBe(false);
    expect(isVaultEnvelope(JSON.stringify({ ciphertext: b64(10), iv: b64(16) }))).toBe(false);
    expect(isVaultEnvelope(JSON.stringify({ ciphertext: b64(VAULT_ENVELOPE_MAX_LENGTH), iv: b64(12) }))).toBe(false);
  });
});

describe('parseVaultUpload', () => {
  it('accepts a new identity with both vaults', () => {
    const upload = parseVaultUpload({ publicKeys: { ...publicKeys, ...signing }, vaults: [passwordVault, seedVault] });
    expect(upload?.vaults.map((vault) => vault.vaultType)).toEqual(['password_argon2id', 'recovery_seed']);
    expect(upload?.publicKeys?.ed25519PublicKey).toBe(signing.ed25519PublicKey);
  });

  it('accepts the seed vault the browser really writes', async () => {
    const vault = await reencryptRecoveryVault(generateRecoveryMnemonic(128), { x25519PrivateKey: b64(32), mlkemSecretKey: b64(2400) });
    expect(parseVaultUpload({ vaults: [{ vaultType: 'recovery_seed', ...vault }] })).not.toBeNull();
  });

  it('accepts a single vault without public keys (new seed, new password)', () => {
    expect(parseVaultUpload({ vaults: [seedVault] })).toEqual({ publicKeys: null, vaults: [seedVault], usedPasswords: null });
  });

  it('rejects empty, unknown and duplicate parts', () => {
    expect(parseVaultUpload({})).toBeNull();
    expect(parseVaultUpload({ vaults: [] })).toBeNull();
    expect(parseVaultUpload({ vaults: [seedVault], extra: 1 })).toBeNull();
    expect(parseVaultUpload({ vaults: [seedVault, seedVault] })).toBeNull();
    expect(parseVaultUpload({ vaults: [passwordVault, seedVault, passwordVault] })).toBeNull();
    expect(parseVaultUpload({ vaults: [{ ...seedVault, note: 'x' }] })).toBeNull();
  });

  it('rejects other vault types, salts and KDF passes', () => {
    expect(parseVaultUpload({ vaults: [{ ...seedVault, vaultType: 'blinded_escrow' }] })).toBeNull();
    expect(parseVaultUpload({ vaults: [{ ...seedVault, kdfSalt: b64(16) }] })).toBeNull();
    expect(parseVaultUpload({ vaults: [{ ...seedVault, iterations: 3 }] })).toBeNull();
    expect(parseVaultUpload({ vaults: [{ ...passwordVault, iterations: 11 }] })).toBeNull();
    expect(parseVaultUpload({ vaults: [{ ...passwordVault, iterations: 0 }] })).toBeNull();
    expect(parseVaultUpload({ vaults: [{ ...passwordVault, iterations: 2.5 }] })).toBeNull();
    expect(parseVaultUpload({ vaults: [{ ...passwordVault, encryptedPrivateKey: 'x'.repeat(20000) }] })).toBeNull();
  });
});

describe('parseVaultPublicKeys', () => {
  it('accepts encryption keys with both or no signing keys', () => {
    expect(parseVaultPublicKeys(publicKeys)).toEqual(publicKeys);
    expect(parseVaultPublicKeys({ ...publicKeys, ...signing })).toEqual({ ...publicKeys, ...signing });
  });

  it('rejects wrong lengths, half signing keys, versions and unknown keys', () => {
    expect(parseVaultPublicKeys({ ...publicKeys, x25519PublicKey: b64(31) })).toBeNull();
    expect(parseVaultPublicKeys({ ...publicKeys, mlkemPublicKey: b64(800) })).toBeNull();
    expect(parseVaultPublicKeys({ ...publicKeys, ed25519PublicKey: signing.ed25519PublicKey })).toBeNull();
    expect(parseVaultPublicKeys({ ...publicKeys, keyVersion: 0 })).toBeNull();
    expect(parseVaultPublicKeys({ x25519PublicKey: publicKeys.x25519PublicKey, mlkemPublicKey: publicKeys.mlkemPublicKey })).toBeNull();
    expect(parseVaultPublicKeys({ ...publicKeys, privateKey: 'x' })).toBeNull();
  });
});

describe('parseVaultResponse', () => {
  const row = { vault_type: 'recovery_seed', encrypted_private_key: envelope, kdf_salt: salt, kdf_iterations: 1 };

  it('reads keys and vaults and skips rows of unknown types', () => {
    const parsed = parseVaultResponse({ success: true, publicKeys, vaults: [row, { ...row, vault_type: 'passkey_prf' }] });
    expect(parsed?.vaults).toEqual([row]);
    expect(parsed?.publicKeys).toEqual(publicKeys);
  });

  it('reads an account without keys and rejects broken answers', () => {
    expect(parseVaultResponse({ success: true, publicKeys: null, vaults: [] })).toEqual({ publicKeys: null, vaults: [], usedPasswords: null });
    expect(parseVaultResponse({ success: true, publicKeys: { x25519PublicKey: 'x' }, vaults: [] })).toBeNull();
    expect(parseVaultResponse({ success: true, publicKeys })).toBeNull();
    expect(parseVaultResponse(null)).toBeNull();
  });
});

describe('decrypted vault contents (WP-21, F-A5-16)', () => {
  const keys = { x25519PrivateKey: b64(32), mlkemSecretKey: b64(2400) };
  const signingKeys = { ed25519PrivateKey: b64(32), mldsaSecretKey: b64(4032) };

  it('reads the stored envelope', () => {
    expect(parseVaultEnvelope(envelope)).toEqual(JSON.parse(envelope));
    expect(parseVaultEnvelope('{"ciphertext":"x"}')).toBeNull();
    expect(parseVaultEnvelope(42)).toBeNull();
  });

  it('accepts encryption keys with or without both signing keys', () => {
    expect(parseHybridPrivateKeys(keys)).toEqual(keys);
    expect(parseHybridPrivateKeys({ ...keys, ...signingKeys })).toEqual({ ...keys, ...signingKeys });
  });

  it('rejects missing, half and unknown keys', () => {
    expect(parseHybridPrivateKeys({ x25519PrivateKey: keys.x25519PrivateKey })).toBeNull();
    expect(parseHybridPrivateKeys({ ...keys, ed25519PrivateKey: signingKeys.ed25519PrivateKey })).toBeNull();
    expect(parseHybridPrivateKeys({ ...keys, extra: 'x' })).toBeNull();
    expect(parseHybridPrivateKeys({ ...keys, mlkemSecretKey: 'not base64!' })).toBeNull();
  });
});
