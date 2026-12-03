import { describe, expect, it } from 'vitest';
import { base64ToBytes } from '../encoding';
import { generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../hybridKem';
import {
  HYBRID_WRAPPED_BYTES,
  KeyWrapError,
  unwrapKeyForDm,
  unwrapKeyWithCampaignKey,
  wrapKeyForDm,
  wrapKeyWithCampaignKey,
  type KeyWrapContext,
} from '../keyWrap';
import { campaignKeyCheck, deriveDmKeypair, generateCampaignKey, unwrapCampaignKey, wrapCampaignKey, type CampaignKeyContext } from '../campaignKeys';

const member = generateHybridKeypair();
const memberPublic = serializePublicKeys(member);
const memberPrivate = serializePrivateKeys(member);
const memberId = '0193a1b2-0000-7000-8000-0000000000aa';
const ctx: CampaignKeyContext = { campaignId: '0193a1b2-0000-7000-8000-000000000001', keyKind: 'campaign', keyVersion: 1 };

describe('campaign keys', () => {
  it('round-trips a key and checks it', async () => {
    const key = generateCampaignKey();
    const check = await campaignKeyCheck(key, ctx);
    const wrapped = await wrapCampaignKey(key, ctx, memberId, memberPublic);
    expect(base64ToBytes(wrapped).length).toBe(HYBRID_WRAPPED_BYTES);
    expect(base64ToBytes(check).length).toBe(32);
    expect(await unwrapCampaignKey(wrapped, ctx, memberId, memberPrivate, check)).toEqual(key);
  });

  it('binds the copy to member, kind and version', async () => {
    const key = generateCampaignKey();
    const check = await campaignKeyCheck(key, ctx);
    const wrapped = await wrapCampaignKey(key, ctx, memberId, memberPublic);
    await expect(unwrapCampaignKey(wrapped, ctx, '0193a1b2-0000-7000-8000-0000000000bb', memberPrivate, check)).rejects.toBeInstanceOf(KeyWrapError);
    await expect(unwrapCampaignKey(wrapped, { ...ctx, keyKind: 'dm' }, memberId, memberPrivate, check)).rejects.toBeInstanceOf(KeyWrapError);
    await expect(unwrapCampaignKey(wrapped, { ...ctx, keyVersion: 2 }, memberId, memberPrivate, check)).rejects.toBeInstanceOf(KeyWrapError);
  });

  it('rejects a key that does not match the key check', async () => {
    const check = await campaignKeyCheck(generateCampaignKey(), ctx);
    const wrapped = await wrapCampaignKey(generateCampaignKey(), ctx, memberId, memberPublic);
    await expect(unwrapCampaignKey(wrapped, ctx, memberId, memberPrivate, check)).rejects.toBeInstanceOf(KeyWrapError);
  });

  it('derives different checks per version', async () => {
    const key = generateCampaignKey();
    expect(await campaignKeyCheck(key, ctx)).not.toBe(await campaignKeyCheck(key, { ...ctx, keyVersion: 2 }));
  });

  it('derives the same DM keypair from the same DM key and version only', async () => {
    const dmKey = generateCampaignKey();
    const first = await deriveDmKeypair(dmKey, ctx.campaignId, 1);
    const again = await deriveDmKeypair(dmKey, ctx.campaignId, 1);
    expect(again).toEqual(first);
    expect(base64ToBytes(first.publicKeys.mlkemPublicKey).length).toBe(1184);
    expect(first.publicKeys.x25519PublicKey).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    expect(first.publicKeys.mlkemPublicKey).toHaveLength(1580);
    expect((await deriveDmKeypair(dmKey, ctx.campaignId, 2)).publicKeys).not.toEqual(first.publicKeys);
    expect((await deriveDmKeypair(generateCampaignKey(), ctx.campaignId, 1)).publicKeys).not.toEqual(first.publicKeys);
  });

  it('re-wraps character grants for a rotated key', async () => {
    const sectionKey = crypto.getRandomValues(new Uint8Array(32));
    const grant: KeyWrapContext = {
      characterId: '0193a1b2-0000-7000-8000-0000000000c1',
      section: 'sheet',
      keyVersion: 2,
      recipientKind: 'campaign_gm',
      recipientId: ctx.campaignId,
    };
    const oldDm = await deriveDmKeypair(generateCampaignKey(), ctx.campaignId, 1);
    const newDm = await deriveDmKeypair(generateCampaignKey(), ctx.campaignId, 2);
    const opened = await unwrapKeyForDm(await wrapKeyForDm(sectionKey, grant, oldDm.publicKeys), grant, oldDm.privateKeys);
    const moved = await wrapKeyForDm(opened, grant, newDm.publicKeys);
    expect(await unwrapKeyForDm(moved, grant, newDm.privateKeys)).toEqual(sectionKey);
    await expect(unwrapKeyForDm(moved, grant, oldDm.privateKeys)).rejects.toBeInstanceOf(KeyWrapError);

    const card: KeyWrapContext = { ...grant, section: 'card', recipientKind: 'campaign' };
    const oldKey = generateCampaignKey();
    const newKey = generateCampaignKey();
    const openedCard = await unwrapKeyWithCampaignKey(await wrapKeyWithCampaignKey(sectionKey, card, oldKey), card, oldKey);
    const movedCard = await wrapKeyWithCampaignKey(openedCard, card, newKey);
    expect(await unwrapKeyWithCampaignKey(movedCard, card, newKey)).toEqual(sectionKey);
    await expect(unwrapKeyWithCampaignKey(movedCard, card, oldKey)).rejects.toBeInstanceOf(KeyWrapError);
  });
});
