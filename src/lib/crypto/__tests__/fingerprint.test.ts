import { describe, expect, it } from 'vitest';
import { fingerprintGroups, hasFullKeys, keyFingerprint } from '../fingerprint';
import { keyTrust, type TrustStorage } from '../keyTrust';
import { bytesToBase64 } from '../encoding';

const key = (fill: number, length = 32) => bytesToBase64(new Uint8Array(length).fill(fill));
const keys = (fill: number) => ({ x25519PublicKey: key(fill), mlkemPublicKey: key(fill + 1, 1184), ed25519PublicKey: key(fill + 2), mldsaPublicKey: key(fill + 3, 1952) });
const USER = '01900000-0000-7000-8000-000000000001';

function memoryStorage(): TrustStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

describe('key fingerprints', () => {
  it('gives 60 digits in 12 groups and is stable', async () => {
    const digits = await keyFingerprint(USER, keys(1));
    expect(digits).toMatch(/^\d{60}$/);
    expect(fingerprintGroups(digits)).toHaveLength(12);
    expect(await keyFingerprint(USER, keys(1))).toBe(digits);
  });

  it('changes with any key and with the user id', async () => {
    const base = await keyFingerprint(USER, keys(1));
    for (const field of ['x25519PublicKey', 'mlkemPublicKey', 'ed25519PublicKey', 'mldsaPublicKey'] as const) {
      expect(await keyFingerprint(USER, { ...keys(1), [field]: key(99, 32) })).not.toBe(base);
    }
    expect(await keyFingerprint(USER.replace(/1$/, '2'), keys(1))).not.toBe(base);
  });

  it('needs all four keys', () => {
    expect(hasFullKeys(keys(1))).toBe(true);
    expect(hasFullKeys({ x25519PublicKey: key(1), mlkemPublicKey: key(2) })).toBe(false);
  });
});

describe('key trust', () => {
  it('pins on first sight and reports a change', () => {
    const storage = memoryStorage();
    const trust = keyTrust('viewer', storage);
    expect(trust.observe(USER, keys(1))).toBe('unverified');
    expect(trust.observe(USER, keys(1))).toBe('unverified');
    expect(trust.observe(USER, keys(5))).toBe('changed');
    // A new instance reads the same pins
    expect(keyTrust('viewer', storage).observe(USER, keys(5))).toBe('changed');
    // Pins are per viewer
    expect(keyTrust('other', storage).observe(USER, keys(5))).toBe('unverified');
  });

  it('compares only the keys both sides know and adds signing keys seen later', () => {
    const trust = keyTrust('viewer', memoryStorage());
    const { x25519PublicKey, mlkemPublicKey } = keys(1);
    expect(trust.observe(USER, { x25519PublicKey, mlkemPublicKey })).toBe('unverified');
    expect(trust.observe(USER, keys(1))).toBe('unverified');
    expect(trust.observe(USER, { ...keys(1), ed25519PublicKey: key(77) })).toBe('changed');
  });

  it('marks verified keys and accepts changes', () => {
    const trust = keyTrust('viewer', memoryStorage());
    trust.observe(USER, keys(1));
    trust.markVerified(USER, keys(1));
    expect(trust.observe(USER, keys(1))).toBe('verified');
    expect(trust.observe(USER, keys(2))).toBe('changed');
    trust.acceptChange(USER, keys(2));
    expect(trust.observe(USER, keys(2))).toBe('unverified');
  });

  it('screens recipients and treats the viewer as trusted', () => {
    const trust = keyTrust('viewer', memoryStorage());
    trust.observe(USER, keys(1));
    const { trusted, changed } = trust.screen([
      { userId: USER, publicKeys: keys(3) },
      { userId: 'viewer', publicKeys: keys(4) },
      { userId: 'new-user', publicKeys: keys(6) },
    ]);
    expect(changed).toEqual([USER]);
    expect(trusted.map((entry) => entry.userId)).toEqual(['viewer', 'new-user']);
  });
});
