/** Older keys of a page: after a key change the version before belongs to them as well */
import { afterEach, expect, it, vi } from 'vitest';
import { campaignKeyCheck, generateCampaignKey, wrapCampaignKey } from '../../crypto/campaignKeys';
import { generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../../crypto/hybridKem';
import type { Identity } from '../../crypto/identity';
import { ensureCampaignKeys, forgetCampaignKeys, loadOlderCampaignKeys } from '../keys';

vi.mock('../inventoryRewrap', () => ({ rewrapInventoryForDm: async () => 0 }));

const CAMPAIGN = '0193a1b2-0000-7000-8000-000000000001';
const USER = '0193a1b2-0000-7000-8000-0000000000aa';
const pair = generateHybridKeypair();
const identity = { userId: USER, publicKeys: serializePublicKeys(pair), privateKeys: serializePrivateKeys(pair) } as unknown as Identity;

afterEach(() => {
  forgetCampaignKeys();
  vi.unstubAllGlobals();
});

it('reads the older keys again once the current one changed, and only then', async () => {
  const keys = [generateCampaignKey(), generateCampaignKey(), generateCampaignKey()];
  const ctx = (keyVersion: number) => ({ campaignId: CAMPAIGN, keyKind: 'campaign' as const, keyVersion });
  const wrapped = await Promise.all(keys.map((key, index) => wrapCampaignKey(key, ctx(index + 1), USER, identity.publicKeys)));
  const checks = await Promise.all(keys.map((key, index) => campaignKeyCheck(key, ctx(index + 1))));
  let current = 2;
  let asked = 0;
  vi.stubGlobal('fetch', async (input: string) => {
    if (input.includes('older=1')) {
      asked++;
      return Response.json({ success: true, older: wrapped.slice(0, current - 1).map((wrappedKey, index) => ({ keyKind: 'campaign', keyVersion: index + 1, wrappedKey })) });
    }
    const state = {
      campaignId: CAMPAIGN,
      isDm: false,
      rotation: { campaign: false, dm: false },
      grants: [],
      contentGrants: [],
      versions: { campaign: current, dm: 1 },
      checks: { campaign: checks[current - 1], dm: null },
      dmPublicKeys: null,
      own: { campaign: wrapped[current - 1], dm: null },
      recipients: [],
    };
    return Response.json({ success: true, state });
  });
  const versions = async () => {
    await ensureCampaignKeys(CAMPAIGN, identity);
    return [...(await loadOlderCampaignKeys(CAMPAIGN, identity)).keys()];
  };
  expect(await versions()).toEqual(['campaign:1']);
  expect(await versions()).toEqual(['campaign:1']);
  expect(asked).toBe(1);
  current = 3;
  expect(await versions()).toEqual(['campaign:1', 'campaign:2']);
  expect(asked).toBe(2);
});
