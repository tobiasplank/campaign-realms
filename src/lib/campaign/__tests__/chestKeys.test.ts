/**
 * Keys of a party's storage for members who joined later: who hands them on,
 * and how a reader notices that some are missing.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateRawAesKey } from '../../crypto/aes';
import { generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../../crypto/hybridKem';
import { unwrapInventoryKey, wrapInventoryKeyFor } from '../../crypto/inventory';
import type { Identity } from '../../crypto/identity';
import { lacksChestKeys, shareWithNewMembers } from '../inventoryStore';

const CAMPAIGN = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const PARTY = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const EMPTY_PARTY = '01a24f67-bae7-77a8-bb61-c224b3b185b9';
const OLD = '2d834a32-df03-447e-9e1b-435f9c273ab4';
const NEW = '2d834a32-df03-447e-9e1b-435f9c273ab5';
const ENTRY = '01a25000-0000-7000-8000-000000000001';

afterEach(() => vi.unstubAllGlobals());

const answer = (body: object) => new Response(JSON.stringify({ success: true, ...body }), { status: 200 });

describe('lacksChestKeys', () => {
  const ask = (missing: object[]) => {
    vi.stubGlobal('fetch', vi.fn(async () => answer({ missing })));
    return lacksChestKeys(CAMPAIGN, PARTY, NEW);
  };

  it('tells only the member whose keys are missing', async () => {
    expect(await ask([{ entryId: ENTRY, userId: NEW }])).toBe(true);
    expect(await ask([{ entryId: ENTRY, userId: OLD }])).toBe(false);
    expect(await ask([])).toBe(false);
  });

  it('does not trust a list that may have been cut', async () => {
    expect(await ask(Array.from({ length: 500 }, () => ({ entryId: ENTRY, userId: OLD })))).toBe(true);
  });
});

describe('shareWithNewMembers', () => {
  it('wraps what the member can open for the newcomer, and leaves their own gaps to others', async () => {
    const [older, newer] = [generateHybridKeypair(), generateHybridKeypair()];
    const ctx = { campaignId: CAMPAIGN, holder: `party:${PARTY}` };
    const key = generateRawAesKey();
    const entry = {
      id: ENTRY,
      characterId: null,
      partyId: PARTY,
      authorId: OLD,
      authorRole: 'dm',
      status: 'applied',
      distributionId: null,
      dmKeyVersion: 1,
      readerKeyVersion: 1,
      dmWrappedKey: 'AAAA',
      readerWrappedKey: await wrapInventoryKeyFor(key, ctx, { member: OLD }, 1, serializePublicKeys(older)),
      sealed: { iv: 'AAAA', ciphertext: 'AAAA', signature: 'AAAA' },
      createdAt: '2026-12-14T10:00:00Z',
      decidedBy: null,
      shopId: null,
      checkState: null,
    };
    const sent: { share: { partyId: string; rows: { entryId: string; userId: string; wrappedKey: string }[] } }[] = [];
    const asked: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (target: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          sent.push(JSON.parse(String(init.body)));
          return answer({ shared: 1 });
        }
        asked.push(target);
        if (target.includes('missing=all'))
          return answer({
            missing: [
              { partyId: PARTY, entryId: ENTRY, userId: NEW },
              { partyId: EMPTY_PARTY, entryId: ENTRY, userId: OLD },
            ],
          });
        return answer({ entries: [entry], authors: {}, owners: {}, members: { [PARTY]: [{ id: NEW, publicKeys: serializePublicKeys(newer) }] }, textItems: 'dm', itemRequests: false });
      }),
    );
    const identity = { userId: OLD, privateKeys: serializePrivateKeys(older) } as unknown as Identity;
    expect(await shareWithNewMembers(CAMPAIGN, { kind: 'owner', identity }, OLD)).toBe(1);
    expect(asked.some((target) => target.includes(EMPTY_PARTY))).toBe(false);
    expect(sent).toHaveLength(1);
    expect(sent[0].share).toMatchObject({ partyId: PARTY, rows: [{ entryId: ENTRY, userId: NEW }] });
    expect(await unwrapInventoryKey(sent[0].share.rows[0].wrappedKey, ctx, { member: NEW }, 1, serializePrivateKeys(newer))).toEqual(key);
  });
});
