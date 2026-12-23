/** A due rotation the server refuses must not lock the Dungeon Master out (finding A2-P-12) */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { campaignKeyCheck, deriveDmKeypair, generateCampaignKey, wrapCampaignKey } from '../../crypto/campaignKeys';
import { generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../../crypto/hybridKem';
import type { Identity } from '../../crypto/identity';
import { ensureCampaignKeys, forgetCampaignKeys } from '../keys';

vi.mock('../inventoryStore', () => ({ rewrapInventoryForDm: async () => 0 }));

const CAMPAIGN = '0193a1b2-0000-7000-8000-000000000001';
const USER = '0193a1b2-0000-7000-8000-0000000000aa';
const pair = generateHybridKeypair();
const identity = { userId: USER, publicKeys: serializePublicKeys(pair), privateKeys: serializePrivateKeys(pair) } as unknown as Identity;

async function keyState() {
  const [campaignKey, dmKey] = [generateCampaignKey(), generateCampaignKey()];
  const campaign = { campaignId: CAMPAIGN, keyKind: 'campaign' as const, keyVersion: 1 };
  const dm = { campaignId: CAMPAIGN, keyKind: 'dm' as const, keyVersion: 1 };
  return {
    campaignId: CAMPAIGN,
    isDm: true,
    rotation: { campaign: true, dm: false },
    grants: [],
    contentGrants: [],
    versions: { campaign: 1, dm: 1 },
    checks: { campaign: await campaignKeyCheck(campaignKey, campaign), dm: await campaignKeyCheck(dmKey, dm) },
    dmPublicKeys: (await deriveDmKeypair(dmKey, CAMPAIGN, 1)).publicKeys,
    own: { campaign: await wrapCampaignKey(campaignKey, campaign, USER, identity.publicKeys), dm: await wrapCampaignKey(dmKey, dm, USER, identity.publicKeys) },
    recipients: [],
  };
}

afterEach(() => {
  forgetCampaignKeys();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a due key rotation', () => {
  it('keeps the campaign open with the current keys when the server refuses it', async () => {
    const state = await keyState();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const posts: unknown[] = [];
    vi.stubGlobal('fetch', async (_input: unknown, init?: RequestInit) => {
      if (init?.method !== 'POST') return Response.json({ success: true, state });
      posts.push(init.body);
      return Response.json({ success: false, error: 'refused' }, { status: 400 });
    });
    const keys = await ensureCampaignKeys(CAMPAIGN, identity);
    expect(posts).toHaveLength(1);
    expect(keys.keys.campaign?.version).toBe(1);
    expect(keys.keys.dm?.version).toBe(1);
    expect(keys.rotated).toEqual([]);
    expect(log).toHaveBeenCalledWith('[campaign-keys] Rotation failed:', 400);
  });
});
