/**
 * Gift grants (plan 20261215_plan_homebrew_mechanics_and_reserve.md, phase
 * M6). "Test feat A" and its gifts are invented; the numbers are our own.
 */
import { describe, expect, it } from 'vitest';
import { createRulesContent } from '../content.ts';
import { resolveBuild } from '../choices.ts';
import { giftLevels, owedGift, owedGifts } from '../gifts.ts';
import { fighterBuild, loadSrdSources } from './fixtures.ts';
import { validateContentData, type Grant } from '../../../srd/schema.ts';

const name = { en: 'Test feat A' };
const purse = { gift: { type: 'gift' as const, key: 'purse', name: { en: 'Test purse' }, each: true, coins: { 'srd:gp': 10 } } };
const relic = { type: 'gift' as const, key: 'relic', name: { en: 'Test relic' }, items: [{ ref: 'dagger', quantity: 1 }], xp: 100, at: { from: 3 } };

/** The SRD with the feat the test build picks (Alert) replaced by a homebrew feat carrying `grants` */
function contentWith(grants: Grant[]) {
  const sources = loadSrdSources().map((source) =>
    source.kind === 'feat' && source.slug === 'alert'
      ? { ...source, name, data: { repeatable: false, benefits: [{ key: 'gift', level: 1, name, description: { en: 'Test benefit.' }, grants }] } }
      : source,
  );
  return createRulesContent(sources);
}

const owedAt = (grants: Grant[], level: number) => owedGifts(resolveBuild({ ...fighterBuild(), level }, contentWith(grants)));

describe('parser', () => {
  const check = (grants: unknown[]) => validateContentData('feat', { repeatable: false, benefits: [{ key: 'gift', level: 1, name, description: name, grants }] });

  it('accepts coins, items and experience points with a level scope', () => {
    expect(check([purse.gift, relic, { type: 'gift', key: 'xp', name, xp: 50, at: { from: 2, to: 4 }, each: true }])).toEqual([]);
  });

  it('rejects empty gifts, bad coins and items, duplicate keys and unknown keys', () => {
    expect(check([{ type: 'gift', key: 'none', name }])).not.toEqual([]);
    expect(check([{ ...purse.gift, coins: {} }])).not.toEqual([]);
    expect(check([{ ...purse.gift, coins: { gp: 10 } }])).not.toEqual([]);
    expect(check([{ ...purse.gift, coins: { 'srd:gp': 0 } }])).not.toEqual([]);
    expect(check([{ ...purse.gift, coins: { 'srd:gp': 1_000_000 } }])).not.toEqual([]);
    expect(check([{ ...relic, items: [{ ref: 'dagger', quantity: 0 }] }])).not.toEqual([]);
    expect(check([{ ...relic, items: [{ ref: 'dagger', quantity: 1, condition: 'good' }] }])).not.toEqual([]);
    expect(check([{ ...relic, xp: -5 }])).not.toEqual([]);
    expect(check([purse.gift, { ...purse.gift }])).not.toEqual([]);
    expect(check([{ ...purse.gift, every: 2 }])).not.toEqual([]);
  });
});

describe('owed gifts', () => {
  it('owes a gift once at the first level of its scope, or at every level with each', () => {
    expect(giftLevels(relic, 2)).toEqual([]);
    expect(giftLevels(relic, 7)).toEqual([3]);
    expect(giftLevels(purse.gift, 3)).toEqual([1, 2, 3]);
    expect(giftLevels({ ...purse.gift, at: { from: 2, to: 4 } }, 9)).toEqual([2, 3, 4]);
  });

  it('lists every gift the build owes up to its level, with a key per place in the build', () => {
    const owed = owedAt([purse.gift, relic], 3);
    expect(owed.map((gift) => [gift.key.split('.').slice(-1)[0], gift.level])).toEqual([
      ['purse', 1],
      ['purse', 2],
      ['purse', 3],
      ['relic', 3],
    ]);
    // The feat comes from the Human's Versatile trait: the key names that place
    expect(owed[0].key).toMatch(/^species\.trait\.versatile\.feat\..+\.gift\.purse$/);
    // Items come as the ledger names them
    expect(owed.find((gift) => gift.level === 3 && gift.items.length > 0)).toMatchObject({ items: [{ ref: 'srd:item:dagger', quantity: 1 }], xp: 100, coins: {} });
    // Gifts never act on the sheet's grants
    expect(resolveBuild({ ...fighterBuild(), level: 3 }, contentWith([purse.gift])).grants.some(({ grant }) => grant.type === 'gift')).toBe(false);
  });

  it('finds a booked gift only when the build owes it', () => {
    const resolved = resolveBuild({ ...fighterBuild(), level: 2 }, contentWith([purse.gift, relic]));
    const key = owedGifts(resolved)[0].key;
    expect(owedGift(resolved, key, 2)?.coins).toEqual({ 'srd:gp': 10 });
    expect(owedGift(resolved, key, 3)).toBeUndefined();
    expect(owedGift(resolved, key.replace('purse', 'relic'), 3)).toBeUndefined();
  });
});
