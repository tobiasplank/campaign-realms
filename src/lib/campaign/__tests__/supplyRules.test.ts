// The rules "use up ammunition" and "use up provisions" in module_settings
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canUseUp, isProvision } from '../../play/equipment';
import type { ItemData } from '../../srd/schema';
import { ALL_SUPPLIES, parseSupplyRules, supplyAttributes, supplyRules, withSupplyRules } from '../supplyRules';

const NOTHING = { ammunition: false, food: false };

describe('supply rules', () => {
  it('count without the key and for anything unexpected', () => {
    for (const settings of [null, undefined, {}, [], 'food', { suppliesOff: 'food' }, { suppliesOff: true }, { suppliesOff: ['water', 7] }]) expect(supplyRules(settings)).toEqual(ALL_SUPPLIES);
    expect(supplyRules({ suppliesOff: ['food'] })).toEqual({ ammunition: true, food: false });
    expect(supplyRules({ suppliesOff: ['ammunition', 'food'] })).toEqual(NOTHING);
  });

  it('switch one by one, keep the other settings and leave nothing behind', () => {
    const settings = { units: 'metric', spellChanges: 'after-rest' };
    const off = withSupplyRules(settings, { ammunition: false, food: true });
    expect(off).toEqual({ ...settings, suppliesOff: ['ammunition'] });
    expect(supplyRules(off)).toEqual({ ammunition: false, food: true });
    expect(withSupplyRules(off, ALL_SUPPLIES)).toEqual(settings);
  });

  it('are taken only whole from forms', () => {
    expect(parseSupplyRules(NOTHING)).toEqual(NOTHING);
    for (const raw of [null, [], {}, { food: true }, { food: true, ammunition: 'no' }, { ...ALL_SUPPLIES, water: true }]) expect(parseSupplyRules(raw)).toBeNull();
  });

  it('stand on the page of the campaign', () => {
    expect(supplyAttributes(undefined)).toEqual({});
    expect(supplyAttributes({ campaignId: 'c', rules: ALL_SUPPLIES })).toEqual({ 'data-supplies-of': 'c', 'data-supplies-off': undefined });
    expect(supplyAttributes({ campaignId: 'c', rules: NOTHING })['data-supplies-off']).toBe('ammunition food');
  });
});

describe('pages that show a character', () => {
  const pages = new URL('../../../pages/', import.meta.url);
  const files = readdirSync(pages, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.astro') && /(^|\/)characters\//.test(file));

  it('say which supplies count and which units hold; the workspace layout does it by itself', () => {
    const silent = files.filter((file) => {
      const source = readFileSync(new URL(file.split('/').map(encodeURIComponent).join('/'), pages), 'utf8');
      return source.includes('<WizardLayout') && !(source.includes('supplies={') && source.includes('units={'));
    });
    expect(files.length).toBeGreaterThan(5);
    expect(silent).toEqual([]);
  });
});

describe('what can still be used up', () => {
  const srd = (slug: string) => ({ ref: `srd:item:${slug}`, data: {} as ItemData });
  const stew = (consume: NonNullable<ItemData['use']>['consume']) => ({ data: { use: { category: 'consumable', consume, nourish: { food: 1 } } } as ItemData });

  it('leaves out what only stills hunger or thirst', () => {
    expect(isProvision(srd('rations'))).toBe(true);
    expect(canUseUp(srd('rations'), ALL_SUPPLIES)).toBe(true);
    expect(canUseUp(srd('rations'), NOTHING)).toBe(false);
    expect(canUseUp(stew({ verb: 'eat' }), NOTHING)).toBe(false);
  });

  it('keeps potions, and food that heals', () => {
    expect(canUseUp(srd('potion-of-healing'), NOTHING)).toBe(true);
    expect(canUseUp(srd('antitoxin'), NOTHING)).toBe(true);
    expect(canUseUp(stew({ verb: 'eat', heal: '1d4' }), NOTHING)).toBe(true);
    expect(canUseUp(srd('ink'), ALL_SUPPLIES)).toBe(false);
  });
});
