import { describe, expect, it } from 'vitest';
import { decapsulateHybrid, generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../../crypto/hybridKem';
import { base64ToBytes } from '../../crypto/encoding';
import { createSeedSecret, decoyAccount, digestsEqual, sha256Hex } from '../seedReset';

describe('seed reset challenge', () => {
  it('only the private KEM keys recover the secret', async () => {
    const keypair = generateHybridKeypair();
    const { secretHash, encapsulation } = await createSeedSecret(serializePublicKeys(keypair));
    const secret = await decapsulateHybrid(serializePrivateKeys(keypair), encapsulation);
    expect(digestsEqual(sha256Hex(secret), secretHash)).toBe(true);
    const other = await decapsulateHybrid(serializePrivateKeys(generateHybridKeypair()), encapsulation);
    expect(digestsEqual(sha256Hex(other), secretHash)).toBe(false);
  });

  it('decoys are stable per identifier and look like real vaults', async () => {
    const a = await decoyAccount('secret', 'Nobody@Example.test ');
    const b = await decoyAccount('secret', 'nobody@example.test');
    const c = await decoyAccount('secret', 'someone-else');
    expect(a).toEqual(b);
    expect(a.userId).not.toBe(c.userId);
    expect(a.userId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(base64ToBytes(a.vault.kdfSalt)).toHaveLength(32);
    const payload = JSON.parse(a.vault.encryptedPrivateKey);
    expect(Object.keys(payload)).toEqual(['ciphertext', 'iv']);
    expect(a.vault.encryptedPrivateKey.length).toBeGreaterThan(11000);
    await expect(createSeedSecret(a.publicKeys)).resolves.toBeTruthy();
  });

  it('compares digests safely', () => {
    expect(digestsEqual('ab', 'ab')).toBe(true);
    expect(digestsEqual('ab', 'abcd')).toBe(false);
    expect(digestsEqual('', '')).toBe(false);
  });
});
