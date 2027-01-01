/**
 * What an NPC carries after its DM left or deleted their account: wrapped for
 * nobody who is still here, and for an earlier DM key. The member who has the
 * NPC now takes it over with their own copy of that key.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateRawAesKey } from '../../crypto/aes';
import { deriveDmKeypair, generateCampaignKey } from '../../crypto/campaignKeys';
import { generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../../crypto/hybridKem';
import { unwrapInventoryKey, wrapInventoryKeyFor } from '../../crypto/inventory';
import type { Identity } from '../../crypto/identity';
import { rewrapInventoryForDm } from '../inventoryRewrap';
import type { CampaignKeys } from '../keys';

const CAMPAIGN = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const NPC = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const HEIR = '2d834a32-df03-447e-9e1b-435f9c273ab4';
const ENTRY = '01a25000-0000-7000-8000-000000000001';

const pair = generateHybridKeypair();
const identity = { userId: HEIR, privateKeys: serializePrivateKeys(pair), publicKeys: serializePublicKeys(pair) } as unknown as Identity;
const copies = new Map<string, Uint8Array>();

vi.mock('../keys', () => ({ loadOlderCampaignKeys: async () => copies }));
vi.mock('../../crypto/identity', () => ({ loadIdentityState: async () => ({ state: 'unlocked', identity }) }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  copies.clear();
});

async function play() {
  const [oldKey, newKey, key] = [generateCampaignKey(), generateCampaignKey(), generateRawAesKey()];
  const [before, now] = [await deriveDmKeypair(oldKey, CAMPAIGN, 1), await deriveDmKeypair(newKey, CAMPAIGN, 2)];
  const ctx = { campaignId: CAMPAIGN, holder: NPC };
  const entry = {
    id: ENTRY, characterId: NPC, partyId: null, authorId: HEIR, authorRole: 'dm', status: 'applied', distributionId: null,
    dmKeyVersion: 1, readerKeyVersion: 1, dmWrappedKey: await wrapInventoryKeyFor(key, ctx, 'dm', 1, before.publicKeys), readerWrappedKey: 'AAAA',
    sealed: { iv: 'AAAA', ciphertext: 'AAAA', signature: 'AAAA' }, createdAt: '2026-12-14T10:00:00Z', decidedBy: null, shopId: null, checkState: null,
  };
  let mine: string | null = null;
  let forDms: string | null = null;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (target: string, init?: RequestInit) => {
      const answer = (body: object) => new Response(JSON.stringify({ success: true, ...body }), { status: 200 });
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { shareNpc?: { rows: { wrappedKey: string }[] }; rewrapDm?: { dmKeyVersion: number; rows: { wrappedKey: string }[] } };
        if (body.shareNpc) mine = body.shareNpc.rows[0].wrappedKey;
        if (body.rewrapDm) forDms = body.rewrapDm.rows[0].wrappedKey;
        return answer(body.shareNpc ? { shared: 1 } : { rewrapped: 1 });
      }
      if (target.includes('npcTake')) return answer({ missing: mine ? [] : [{ entryId: ENTRY, characterId: NPC }] });
      if (target.includes('npcMissing')) return answer({ missing: mine ? [] : [{ entryId: ENTRY, userId: HEIR }] });
      if (target.includes('dmStale')) return answer({ stale: mine ? [{ entryId: ENTRY, characterId: NPC, partyId: null, wrappedKey: mine, readerKeyVersion: 1 }] : [] });
      return answer({ entries: [entry], authors: {}, owners: {}, members: {}, textItems: 'dm', itemRequests: false });
    }),
  );
  const keys = { campaignId: CAMPAIGN, keys: { dm: { key: newKey, version: 2 } }, dmKeypair: now, state: { versions: { campaign: 1, dm: 2 }, dmPublicKeys: now.publicKeys } } as unknown as CampaignKeys;
  return { oldKey, key, now, ctx, keys, result: () => ({ mine, forDms }) };
}

describe('the goods of an NPC whose DM is gone', () => {
  it('open again for its new owner and for the current DM key', async () => {
    const { oldKey, key, now, ctx, keys, result } = await play();
    copies.set('dm:1', oldKey);
    expect(await rewrapInventoryForDm(CAMPAIGN, keys, identity)).toBe(1);
    expect(await unwrapInventoryKey(result().mine!, ctx, 'owner', 1, identity.privateKeys)).toEqual(key);
    expect(await unwrapInventoryKey(result().forDms!, ctx, 'dm', 2, now.privateKeys)).toEqual(key);
  });

  it('stay as they are without a copy of the earlier key', async () => {
    const { keys, result } = await play();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await rewrapInventoryForDm(CAMPAIGN, keys, identity)).toBe(0);
    expect(result()).toEqual({ mine: null, forDms: null });
  });
});
