import { describe, expect, it } from 'vitest';
import { generateRawAesKey } from '../aes';
import { base64ToBytes, bytesToBase64 } from '../encoding';
import { generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../hybridKem';
import {
  decryptPortrait,
  encryptPortrait,
  HYBRID_WRAPPED_BYTES,
  KeyWrapError,
  SYMMETRIC_WRAPPED_BYTES,
  unwrapKeyForDm,
  unwrapKeyForOwner,
  unwrapKeyWithCampaignKey,
  wrapKeyForDm,
  wrapKeyForOwner,
  wrapKeyWithCampaignKey,
  type KeyWrapContext,
} from '../keyWrap';

const owner = generateHybridKeypair();
const ownerPublic = serializePublicKeys(owner);
const ownerPrivate = serializePrivateKeys(owner);
const other = serializePrivateKeys(generateHybridKeypair());

const ctx: KeyWrapContext = {
  characterId: '0193a1b2-0000-7000-8000-000000000001',
  section: 'sheet',
  keyVersion: 1,
  recipientKind: 'owner',
  recipientId: '0193a1b2-0000-7000-8000-0000000000aa',
};

describe('owner grants', () => {
  it('round-trips a section key', async () => {
    const key = generateRawAesKey();
    const wrapped = await wrapKeyForOwner(key, ctx, ownerPublic);
    expect(base64ToBytes(wrapped).length).toBe(HYBRID_WRAPPED_BYTES);
    expect(await unwrapKeyForOwner(wrapped, ctx, ownerPrivate)).toEqual(key);
  });

  it('fails for another identity', async () => {
    const wrapped = await wrapKeyForOwner(generateRawAesKey(), ctx, ownerPublic);
    await expect(unwrapKeyForOwner(wrapped, ctx, other)).rejects.toBeInstanceOf(KeyWrapError);
  });

  it('is bound to section, key version and character', async () => {
    const wrapped = await wrapKeyForOwner(generateRawAesKey(), ctx, ownerPublic);
    for (const moved of [
      { ...ctx, section: 'story' as const },
      { ...ctx, keyVersion: 2 },
      { ...ctx, characterId: '0193a1b2-0000-7000-8000-000000000002' },
    ]) {
      await expect(unwrapKeyForOwner(wrapped, moved, ownerPrivate)).rejects.toBeInstanceOf(KeyWrapError);
    }
  });

  it('rejects truncated and manipulated grants', async () => {
    const wrapped = base64ToBytes(await wrapKeyForOwner(generateRawAesKey(), ctx, ownerPublic));
    await expect(unwrapKeyForOwner(bytesToBase64(wrapped.slice(1)), ctx, ownerPrivate)).rejects.toBeInstanceOf(KeyWrapError);
    wrapped[wrapped.length - 1] ^= 1;
    await expect(unwrapKeyForOwner(bytesToBase64(wrapped), ctx, ownerPrivate)).rejects.toBeInstanceOf(KeyWrapError);
  });

  it('only wraps 32-byte keys for owner recipients', async () => {
    await expect(wrapKeyForOwner(new Uint8Array(16), ctx, ownerPublic)).rejects.toBeInstanceOf(KeyWrapError);
    await expect(wrapKeyForOwner(generateRawAesKey(), { ...ctx, recipientKind: 'campaign' }, ownerPublic)).rejects.toBeInstanceOf(
      KeyWrapError,
    );
  });
});

describe('campaign grants', () => {
  const campaignCtx: KeyWrapContext = { ...ctx, recipientKind: 'campaign', recipientId: '0193a1b2-0000-7000-8000-0000000000cc' };

  it('round-trips with the campaign key and is bound to the recipient kind', async () => {
    const key = generateRawAesKey();
    const campaignKey = generateRawAesKey();
    const wrapped = await wrapKeyWithCampaignKey(key, campaignCtx, campaignKey);
    expect(base64ToBytes(wrapped).length).toBe(SYMMETRIC_WRAPPED_BYTES);
    expect(await unwrapKeyWithCampaignKey(wrapped, campaignCtx, campaignKey)).toEqual(key);
    await expect(
      unwrapKeyWithCampaignKey(wrapped, { ...campaignCtx, recipientKind: 'campaign_gm' }, campaignKey),
    ).rejects.toBeInstanceOf(KeyWrapError);
    await expect(unwrapKeyWithCampaignKey(wrapped, campaignCtx, generateRawAesKey())).rejects.toBeInstanceOf(KeyWrapError);
  });
});

describe('DM grants', () => {
  const dm = serializePrivateKeys(generateHybridKeypair());
  const dmPair = generateHybridKeypair();
  const dmCtx: KeyWrapContext = { ...ctx, recipientKind: 'campaign_gm', recipientId: '0193a1b2-0000-7000-8000-0000000000cc' };

  it('round-trips with the DM keypair and rejects other recipient kinds', async () => {
    const key = generateRawAesKey();
    const wrapped = await wrapKeyForDm(key, dmCtx, serializePublicKeys(dmPair));
    expect(base64ToBytes(wrapped).length).toBe(HYBRID_WRAPPED_BYTES);
    expect(await unwrapKeyForDm(wrapped, dmCtx, serializePrivateKeys(dmPair))).toEqual(key);
    await expect(unwrapKeyForDm(wrapped, dmCtx, dm)).rejects.toBeInstanceOf(KeyWrapError);
    await expect(unwrapKeyForDm(wrapped, { ...dmCtx, section: 'story' }, serializePrivateKeys(dmPair))).rejects.toBeInstanceOf(KeyWrapError);
    await expect(wrapKeyForDm(key, { ...dmCtx, recipientKind: 'campaign' }, serializePublicKeys(dmPair))).rejects.toBeInstanceOf(KeyWrapError);
    await expect(wrapKeyWithCampaignKey(key, dmCtx, generateRawAesKey())).rejects.toBeInstanceOf(KeyWrapError);
  });
});

describe('portraits', () => {
  it('round-trips and detects tampering', async () => {
    const key = generateRawAesKey();
    const image = new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]);
    const encrypted = await encryptPortrait(image, key);
    expect(await decryptPortrait(encrypted, key)).toEqual(image);
    encrypted[20] ^= 1;
    await expect(decryptPortrait(encrypted, key)).rejects.toBeInstanceOf(KeyWrapError);
  });
});
