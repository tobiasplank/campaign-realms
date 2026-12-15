/** Repair offers between characters (plan 20261215_plan_play_streams_and_casting.md, phase R) */
import { describe, expect, it } from 'vitest';
import {
  openRepairAnswer,
  openRepairOffer,
  parseRepairAnswerBody,
  parseRepairOfferBody,
  REPAIR_OFFER_MAX_AGE_MS,
  repairAnswerBody,
  repairOfferBody,
  repairOfferStep,
  sealRepairAnswer,
  sealRepairOffer,
  type StoredRepairOffer,
} from '../repairOffers';

const now = 1_800_000_000_000;
const caster = '01a24f67-bae7-77a8-bb61-c224b3b185b1';
const character = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const id = '01a25000-0000-7000-8000-000000000001';
const key = new Uint8Array(32).fill(7);
const offer = repairOfferBody({ spell: 'srd:spell:mending', level: 0, from: caster, caster: 'Lia', target: 'Bram' }, now);
const leveled = { ...offer, spell: 'campaign:01a25000-0000-7000-8000-000000000003@2', level: 2 };
const accepted = repairAnswerBody({ item: 'Mace', line: { ref: 'srd:item:mace', condition: 'worn' } }, now);
const declined = repairAnswerBody(null, now);

async function stored(patch: Partial<StoredRepairOffer> = {}, body = offer): Promise<StoredRepairOffer> {
  const base = { id, characterId: character, keyVersion: 1 };
  return {
    ...base,
    ...(await sealRepairOffer(key, character, 1, id, body)),
    senderId: '01a25000-0000-7000-8000-000000000002',
    answer: null,
    release: null,
    createdAt: new Date(now).toISOString(),
    ...patch,
  };
}

describe('parsers', () => {
  it('accept offers and answers of this version', () => {
    expect(parseRepairOfferBody(offer)).toEqual(offer);
    expect(parseRepairOfferBody(leveled)).toEqual(leveled);
    // The chosen way to cast travels along; offers from before it carry none and still parse
    const chosen = { ...leveled, cast: { kind: 'slot', level: 3 } };
    expect(parseRepairOfferBody(chosen)).toEqual(chosen);
    expect(parseRepairOfferBody({ ...leveled, cast: { kind: 'slot', level: 3, left: 2 } })).toBeNull();
    expect(parseRepairOfferBody({ ...leveled, cast: null })).toBeNull();
    expect(parseRepairAnswerBody(accepted)).toEqual(accepted);
    expect(parseRepairAnswerBody(declined)).toEqual(declined);
  });

  it('reject unknown keys, versions, levels, ids and empty names', () => {
    expect(parseRepairOfferBody({ ...offer, item: 'x' })).toBeNull();
    expect(parseRepairOfferBody({ ...offer, v: 2 })).toBeNull();
    expect(parseRepairOfferBody({ ...offer, level: 10 })).toBeNull();
    expect(parseRepairOfferBody({ ...offer, from: 'me' })).toBeNull();
    expect(parseRepairOfferBody({ ...offer, caster: '' })).toBeNull();
    expect(parseRepairOfferBody({ ...offer, target: '' })).toBeNull();
    expect(parseRepairOfferBody({ ...offer, spell: 'x'.repeat(201) })).toBeNull();
    expect(parseRepairOfferBody({ ...offer, at: Number.NaN })).toBeNull();
  });

  it('reject answers that mix acceptance and item', () => {
    expect(parseRepairAnswerBody({ ...declined, item: 'Mace' })).toBeNull();
    expect(parseRepairAnswerBody({ ...accepted, line: undefined })).toBeNull();
    expect(parseRepairAnswerBody({ ...accepted, line: { ref: 'srd:item:mace', condition: 'worn', extra: 1 } })).toBeNull();
    expect(parseRepairAnswerBody({ ...accepted, accepted: 'yes' })).toBeNull();
  });

  it('keep the chosen way in the body', () => {
    expect(repairOfferBody({ spell: 'srd:spell:mending', level: 1, from: caster, caster: 'Lia', target: 'Bram', cast: { kind: 'slot', level: 2 } }, now).cast).toEqual({ kind: 'slot', level: 2 });
    expect('cast' in offer).toBe(false);
  });

  it('clip long names', () => {
    expect(repairOfferBody({ spell: 'srd:spell:mending', level: 0, from: caster, caster: 'a'.repeat(200), target: 'b' }, now).caster).toHaveLength(80);
  });
});

describe('sealed offers and answers', () => {
  it('open for their character, key version and id only', async () => {
    expect(await openRepairOffer(key, 1, await stored())).toEqual(offer);
    // Moved to another character or offer id by the server: the additional data no longer fits
    expect(await openRepairOffer(key, 1, await stored({ characterId: '01a24f67-bae7-77a8-bb61-c224b3b185b9' }))).toBeNull();
    expect(await openRepairOffer(key, 1, await stored({ id: '01a25000-0000-7000-8000-000000000009' }))).toBeNull();
    expect(await openRepairOffer(key, 2, await stored())).toBeNull();
  });

  it('bind the answer to its offer', async () => {
    const base = await stored();
    const answer = await sealRepairAnswer(key, base, accepted);
    expect(await openRepairAnswer(key, 1, { ...base, answer })).toEqual(accepted);
    expect(await openRepairAnswer(key, 1, { ...base, id: '01a25000-0000-7000-8000-000000000009', answer })).toBeNull();
    expect(await openRepairAnswer(key, 1, base)).toBeNull();
  });
});

describe('repairOfferStep', () => {
  it('asks the owner and lets the caster wait until an answer comes', () => {
    expect(repairOfferStep('owner', offer, null, null, now)).toBe('ask');
    expect(repairOfferStep('caster', offer, null, null, now)).toBe('wait');
    expect(repairOfferStep('owner', offer, null, null, now + REPAIR_OFFER_MAX_AGE_MS + 1)).toBe('expired');
  });

  it('tells the caster of declined offers and repaired cantrips, which cost nothing', () => {
    expect(repairOfferStep('caster', offer, accepted, null, now)).toBe('heard');
    expect(repairOfferStep('owner', offer, accepted, null, now)).toBe('wait');
    expect(repairOfferStep('caster', leveled, declined, null, now)).toBe('heard');
  });

  it('spends the slot of leveled spells before the owner books the repair', () => {
    expect(repairOfferStep('caster', leveled, accepted, null, now)).toBe('spend');
    expect(repairOfferStep('owner', leveled, accepted, null, now)).toBe('wait');
    expect(repairOfferStep('owner', leveled, accepted, 'go', now)).toBe('book');
    expect(repairOfferStep('caster', leveled, accepted, 'go', now)).toBe('wait');
    expect(repairOfferStep('owner', leveled, accepted, 'no_slot', now)).toBe('no-slot');
  });

  it('books released repairs even after the time limit, drops unreleased ones', () => {
    const late = now + REPAIR_OFFER_MAX_AGE_MS + 1;
    expect(repairOfferStep('owner', leveled, accepted, 'go', late)).toBe('book');
    expect(repairOfferStep('caster', leveled, accepted, null, late)).toBe('expired');
  });
});
