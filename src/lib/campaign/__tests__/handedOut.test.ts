import { describe, expect, it } from 'vitest';
import { handedOutAfter } from '../handedOut';
import type { OpenedEntry } from '../inventoryStore';

const entry = (over: Partial<OpenedEntry['entry']>, change: Partial<OpenedEntry['change']>): OpenedEntry => {
  const base = { characterId: 'bram', authorRole: 'dm', status: 'applied', distributionId: 'd1', createdAt: '2026-12-30T20:01:00Z' };
  return { entry: { ...base, ...over }, change: { coins: { 'standard:gp': 8 }, items: [], ...change } } as unknown as OpenedEntry;
};
const since = '2026-12-30T20:00:00Z';

describe('handedOutAfter', () => {
  it('sums up the shares of each character', () => {
    const given = handedOutAfter([entry({}, {}), entry({}, { coins: { 'standard:gp': 2 }, items: [{ ref: 'srd:dagger', quantity: 1 }] }), entry({ characterId: 'ada' }, {})], ['bram'], since);
    expect([...given]).toEqual([['bram', { coins: { 'standard:gp': 10 }, items: [{ ref: 'srd:dagger', quantity: 1 }] }]]);
  });

  it('leaves out what came before, was traded, not applied or not handed out by a DM role', () => {
    const others = [entry({ createdAt: '2026-12-30T19:59:00Z' }, {}), entry({}, { kind: 'shop' }), entry({ status: 'pending' }, {}), entry({ authorRole: 'owner' }, {}), entry({ distributionId: null }, {})];
    expect(handedOutAfter(others, ['bram'], since).size).toBe(0);
  });

  it('leaves out later distributions, in any order of the entries', () => {
    const later = entry({ distributionId: 'd2', createdAt: '2026-12-30T20:30:00Z' }, { coins: { 'standard:gp': 50 } });
    expect(handedOutAfter([later, entry({}, {})], ['bram'], since).get('bram')?.coins).toEqual({ 'standard:gp': 8 });
    // The distribution is the same for every character of the member
    expect(handedOutAfter([{ ...later, entry: { ...later.entry, characterId: 'ada' } }, entry({}, {})], ['bram', 'ada'], since).has('ada')).toBe(false);
  });

  it('says nothing when it was all taken back', () => {
    expect(handedOutAfter([entry({}, {}), entry({}, { coins: { 'standard:gp': -8 } })], ['bram'], since).size).toBe(0);
  });
});
