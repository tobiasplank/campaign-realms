/**
 * What an NPC carries after its DM left: wrapped for nobody who is still here, and for an earlier DM key. The member who has the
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
const OTHER = '5f0c1b7e-8a55-4b0e-9a3c-7d2f0e6b4a11';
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

/** `reader`: who has the NPC when its entries are listed; `taken`: when they are sent */
async function play(hands: { reader?: string; taken?: string } = {}) {
  const reader = hands.reader ?? HEIR;
  const taken = hands.taken ?? reader;
  const [oldKey, newKey, key] = [generateCampaignKey(), generateCampaignKey(), generateRawAesKey()];
  const [before, now] = [await deriveDmKeypair(oldKey, CAMPAIGN, 1), await deriveDmKeypair(newKey, CAMPAIGN, 2)];
  const ctx = { campaignId: CAMPAIGN, holder: NPC };
  const entry = {
    id: ENTRY, characterId: NPC, partyId: null, authorId: HEIR, authorRole: 'dm', status: 'applied', distributionId: null,
    dmKeyVersion: 1, readerKeyVersion: 1, dmWrappedKey: await wrapInventoryKeyFor(key, ctx, 'dm', 1, before.publicKeys), readerWrappedKey: 'AAAA',
    sealed: { iv: 'AAAA', ciphertext: 'AAAA', signature: 'AAAA' }, createdAt: '2026-12-14T10:00:00Z', decidedBy: null, shopId: null, checkState: null,
  };
  const asked: string[] = [];
  let mine: string | null = null;
  let forDms: string | null = null;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (target: string, init?: RequestInit) => {
      const answer = (body: object) => new Response(JSON.stringify({ success: true, ...body }), { status: 200 });
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { shareNpc?: { userId: string; rows: { wrappedKey: string }[] }; rewrapDm?: { dmKeyVersion: number; rows: { wrappedKey: string }[] } };
        // As share_npc_inventory: only for who reads the NPC by then
        if (body.shareNpc && body.shareNpc.userId !== taken) return answer({ shared: 0 });
        if (body.shareNpc) mine = body.shareNpc.rows[0].wrappedKey;
        if (body.rewrapDm) forDms = body.rewrapDm.rows[0].wrappedKey;
        return answer(body.shareNpc ? { shared: 1 } : { rewrapped: 1 });
      }
      if (target.includes('npcTake')) return answer({ missing: mine ? [] : [{ entryId: ENTRY, characterId: NPC, dmKeyVersion: 1 }] });
      asked.push(target);
      if (target.includes('npcMissing')) return answer({ missing: mine ? [] : [{ entryId: ENTRY, userId: reader }] });
      if (target.includes('dmStale')) return answer({ stale: mine ? [{ entryId: ENTRY, characterId: NPC, partyId: null, wrappedKey: mine, readerKeyVersion: 1 }] : [] });
      return answer({ entries: [entry], authors: {}, owners: {}, members: {}, textItems: 'dm', itemRequests: false });
    }),
  );
  const keys = { campaignId: CAMPAIGN, keys: { dm: { key: newKey, version: 2 } }, dmKeypair: now, state: { versions: { campaign: 1, dm: 2 }, dmPublicKeys: now.publicKeys } } as unknown as CampaignKeys;
  return { oldKey, key, now, ctx, keys, asked, result: () => ({ mine, forDms }) };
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
    const { keys, result, asked } = await play();
    expect(await rewrapInventoryForDm(CAMPAIGN, keys, identity)).toBe(0);
    expect(result()).toEqual({ mine: null, forDms: null });
    expect(asked.filter((target) => !target.includes('dmStale'))).toEqual([]);
  });

  it.each([
    ['before its entries are listed', { reader: OTHER }],
    ['before they are sent', { taken: OTHER }],
  ])('are not wrapped for the wrong member when the NPC changes hands %s', async (_when, hands) => {
    const { oldKey, keys, result } = await play(hands);
    copies.set('dm:1', oldKey);
    expect(await rewrapInventoryForDm(CAMPAIGN, keys, identity)).toBe(0);
    expect(result()).toEqual({ mine: null, forDms: null });
  });
});
