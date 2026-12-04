import { describe, expect, it } from 'vitest';
import { generateRawAesKey } from '../aes';
import { generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../hybridKem';
import { generateSigningKeypair, serializeSigningPrivateKeys, serializeSigningPublicKeys } from '../signing';
import { openProposalPart, ProposalCryptoError, sealProposalPart, unwrapProposalKey, wrapProposalKey } from '../characterProposals';

const dm = generateHybridKeypair();
const owner = generateHybridKeypair();
const dmSigner = generateSigningKeypair();
const ownerSigner = generateSigningKeypair();
const ctx = { characterId: '0190f5f4-1c2b-7cde-8f00-0123456789ab', campaignId: '0190f5f4-1c2b-7cde-8f00-00000000c001' };

describe('character proposals', () => {
  it('lets DM roles and the owner open the key', async () => {
    const key = generateRawAesKey();
    const { dmWrappedKey, ownerWrappedKey } = await wrapProposalKey(key, ctx, 2, serializePublicKeys(dm), serializePublicKeys(owner));
    expect(await unwrapProposalKey(dmWrappedKey, ctx, 'dm', 2, serializePrivateKeys(dm))).toEqual(key);
    expect(await unwrapProposalKey(ownerWrappedKey, ctx, 'owner', 2, serializePrivateKeys(owner))).toEqual(key);
    await expect(unwrapProposalKey(dmWrappedKey, ctx, 'owner', 2, serializePrivateKeys(dm))).rejects.toThrow();
    await expect(unwrapProposalKey(dmWrappedKey, ctx, 'dm', 3, serializePrivateKeys(dm))).rejects.toThrow();
  });

  it('binds parts to author, part and revision', async () => {
    const key = generateRawAesKey();
    const sealed = await sealProposalPart(key, ctx, 'dm', 3, { items: [1] }, serializeSigningPrivateKeys(dmSigner));
    expect(await openProposalPart(key, ctx, 'dm', 3, sealed, serializeSigningPublicKeys(dmSigner))).toEqual({ items: [1] });
    await expect(openProposalPart(key, ctx, 'dm', 3, sealed, serializeSigningPublicKeys(ownerSigner))).rejects.toBeInstanceOf(ProposalCryptoError);
    await expect(openProposalPart(key, ctx, 'dm', 2, sealed, serializeSigningPublicKeys(dmSigner))).rejects.toBeInstanceOf(ProposalCryptoError);
    await expect(openProposalPart(key, ctx, 'player', 3, sealed, serializeSigningPublicKeys(dmSigner))).rejects.toBeInstanceOf(ProposalCryptoError);
    await expect(openProposalPart(key, { ...ctx, characterId: '0190f5f4-1c2b-7cde-8f00-0123456789ac' }, 'dm', 3, sealed, serializeSigningPublicKeys(dmSigner))).rejects.toBeInstanceOf(ProposalCryptoError);
  });
});
