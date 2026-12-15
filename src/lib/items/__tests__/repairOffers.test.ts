/** Repair offers between characters (plan 20261215_plan_play_streams_and_casting.md, phase R) */
import { describe, expect, it } from 'vitest';
import { openRepairOffer, parseRepairOfferBody, REPAIR_OFFER_MAX_AGE_MS, repairOfferBody, sealRepairOffer, type StoredRepairOffer } from '../repairOffers';

const now = 1_800_000_000_000;
const body = repairOfferBody('srd:spell:mending', 0, 'Lia', now);
const character = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const id = '01a25000-0000-7000-8000-000000000001';
const key = new Uint8Array(32).fill(7);

const stored = async (characterId = character, keyVersion = 1, offerId = id, value = body): Promise<StoredRepairOffer> => ({
  id: offerId,
  keyVersion,
  ...(await sealRepairOffer(key, characterId, keyVersion, offerId, value)),
  senderId: '01a25000-0000-7000-8000-000000000002',
  createdAt: new Date(now).toISOString(),
});

describe('parseRepairOfferBody', () => {
  it('accepts offers of this version', () => {
    expect(parseRepairOfferBody(body)).toEqual(body);
    expect(parseRepairOfferBody({ ...body, spell: 'campaign:01a25000-0000-7000-8000-000000000003@2', level: 3 })).not.toBeNull();
  });

  it('rejects unknown keys, versions, levels and empty names', () => {
    expect(parseRepairOfferBody({ ...body, item: 'x' })).toBeNull();
    expect(parseRepairOfferBody({ ...body, v: 2 })).toBeNull();
    expect(parseRepairOfferBody({ ...body, level: 10 })).toBeNull();
    expect(parseRepairOfferBody({ ...body, caster: '' })).toBeNull();
    expect(parseRepairOfferBody({ ...body, spell: 'x'.repeat(201) })).toBeNull();
    expect(parseRepairOfferBody({ ...body, at: Number.NaN })).toBeNull();
  });

  it('clips long caster names', () => {
    expect(repairOfferBody('srd:spell:mending', 0, 'a'.repeat(200), now).caster).toHaveLength(80);
  });
});

describe('sealed offers', () => {
  it('open for their character, key version and id only', async () => {
    expect(await openRepairOffer(key, character, 1, await stored(), now)).toEqual(body);
    // Moved to another character or offer id by the server: the additional data no longer fits
    expect(await openRepairOffer(key, '01a24f67-bae7-77a8-bb61-c224b3b185b9', 1, await stored(), now)).toBeNull();
    expect(await openRepairOffer(key, character, 1, { ...(await stored()), id: '01a25000-0000-7000-8000-000000000009' }, now)).toBeNull();
    expect(await openRepairOffer(key, character, 2, await stored(), now)).toBeNull();
  });

  it('drops offers that are too old', async () => {
    expect(await openRepairOffer(key, character, 1, await stored(), now + REPAIR_OFFER_MAX_AGE_MS + 1)).toBeNull();
  });
});
