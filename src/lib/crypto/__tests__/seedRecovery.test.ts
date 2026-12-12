import { describe, expect, it } from 'vitest';
import { generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../hybridKem';
import { generateSigningKeypair, serializeSigningPrivateKeys, serializeSigningPublicKeys } from '../signing';
import { planSeedRecovery, signingKeysMatch } from '../vault';

const hybrid = generateHybridKeypair();
const signing = generateSigningKeypair();
const encryptionPrivate = serializePrivateKeys(hybrid);
const encryptionPublic = serializePublicKeys(hybrid);
const fullPrivate = { ...encryptionPrivate, ...serializeSigningPrivateKeys(signing) };
const fullPublic = { ...encryptionPublic, ...serializeSigningPublicKeys(signing) };

describe('seed recovery plan', () => {
  it('uses a complete seed vault as it is', () => {
    expect(planSeedRecovery(fullPrivate, fullPublic)).toEqual({ kind: 'complete' });
    expect(signingKeysMatch(fullPrivate, fullPublic)).toBe(true);
  });

  it('adds signing keys when neither the seed vault nor the account has them', () => {
    const plan = planSeedRecovery(encryptionPrivate, encryptionPublic);
    expect(plan.kind).toBe('upgrade');
    if (plan.kind !== 'upgrade') return;
    expect(signingKeysMatch(plan.privateKeys, { ...encryptionPublic, ...plan.signingPublicKeys })).toBe(true);
    expect(plan.privateKeys.x25519PrivateKey).toBe(encryptionPrivate.x25519PrivateKey);
  });

  it('refuses an old seed vault when the account already signs with other keys', () => {
    expect(planSeedRecovery(encryptionPrivate, fullPublic)).toEqual({ kind: 'outdated' });
  });

  it('refuses signing keys that belong to someone else', () => {
    const other = serializeSigningPrivateKeys(generateSigningKeypair());
    expect(planSeedRecovery({ ...encryptionPrivate, ...other }, fullPublic)).toEqual({ kind: 'mismatch' });
  });

  it('stores the missing public half of signing keys the vault already holds', () => {
    const plan = planSeedRecovery(fullPrivate, encryptionPublic);
    expect(plan.kind).toBe('upgrade');
    if (plan.kind === 'upgrade') expect(plan.signingPublicKeys).toEqual(serializeSigningPublicKeys(signing));
  });
});
