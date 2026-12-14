import { describe, expect, it } from 'vitest';
import {
  conditionLevel,
  STANDARD_STAGES,
  activeStages,
  armorContribution,
  defaultConditionSettings,
  defaultStage,
  parseConditionSettings,
  stageOf,
  stageValue,
  weaponDamage,
  weaponUnusable,
  type ConditionSettings,
} from '../conditions';
import { campaignSheetContext, defaultConditionOf, sheetContextOf } from '../carried';
import { applyInventoryChanges, parseItem, type InventoryChange } from '../../campaign/inventory';
import { defaultCurrencyBook } from '../../campaign/currency';
import { deriveCharacterSheet } from '../../rules/srd521/derive';
import { weaponAttacks } from '../../play/attacks';
import { fighterBuild, ref, srd } from '../../rules/srd521/__tests__/fixtures';

const book = defaultCurrencyBook();
const standard: ConditionSettings = { ...defaultConditionSettings(), mode: 'standard' };
const stage = (id: string) => STANDARD_STAGES.find((entry) => entry.id === id)!;
const change = (id: string, items: InventoryChange['items']): InventoryChange => ({ v: 2, id, characterId: '01a24f67-bae7-77a8-bb61-c224b3b185b8', coins: {}, items, reason: '' });

describe('condition settings', () => {
  it('are off by default and parse round trip', () => {
    expect(activeStages(defaultConditionSettings())).toEqual([]);
    expect(parseConditionSettings(standard)).toEqual(standard);
    expect(activeStages(standard).map((entry) => entry.id)).toEqual(['excellent', 'good', 'worn', 'badly-worn', 'broken']);
  });

  it('reject bad stages', () => {
    const own = (stages: unknown[]) => parseConditionSettings({ ...standard, mode: 'custom', stages });
    expect(own([{ id: 'new', name: 'New', value: 100, armor: 0, weapon: 0, unusable: false }])).toBeNull();
    expect(own([{ id: 'a', value: 100, armor: 0, weapon: 0, unusable: false }, { id: 'b', name: 'B', value: 50, armor: 0, weapon: 0, unusable: false }])).toBeNull();
    expect(own([{ id: 'a', name: 'A', value: 101, armor: 0, weapon: 0, unusable: false }, { id: 'b', name: 'B', value: 50, armor: 0, weapon: 0, unusable: false }])).toBeNull();
    const ok = own([{ id: 'a', name: 'A', value: 100, armor: 0, weapon: 0, unusable: false }, { id: 'b', name: 'B', value: 50, armor: 50, weapon: 50, unusable: false }]);
    expect(ok && defaultStage(activeStages(ok))?.id).toBe('b');
  });

  it('computes worth, armor and damage after the stage', () => {
    expect(defaultStage(STANDARD_STAGES)?.id).toBe('good');
    expect(stageOf(STANDARD_STAGES, 'unknown')?.id).toBe('good');
    expect(stageValue(5000, stage('worn'))).toBe(3750);
    // Chain mail: 6 over 10, badly worn loses 25 % (4.5, rounded down)
    expect(armorContribution(6, stage('badly-worn'))).toBe(4);
    expect(armorContribution(2, stage('broken'))).toBe(0);
    expect(weaponDamage(7, stage('worn'), true)).toBe(6);
    expect(weaponDamage(1, stage('badly-worn'), true)).toBe(1);
    expect(weaponDamage(7, stage('worn'), false)).toBe(7);
    expect(weaponUnusable(stage('broken'), true)).toBe(true);
    expect(weaponUnusable(stage('broken'), false)).toBe(false);
  });
});

describe('inventory lines with conditions', () => {
  it('parses a condition and keeps lines apart by it', () => {
    expect(parseItem({ ref: ref('item', 'dagger'), quantity: 1, condition: 'worn' })).toEqual({ ref: ref('item', 'dagger'), quantity: 1, condition: 'worn' });
    expect(parseItem({ ref: ref('item', 'dagger'), quantity: 1, condition: 'Worn!' })).toBeNull();
    const base = { items: [{ item: ref('item', 'dagger'), quantity: 2 }], coins: 0 };
    const changes = [change('01a25000-0000-7000-8000-000000000001', [{ ref: ref('item', 'dagger'), quantity: 1, condition: 'worn' }])];
    expect(applyInventoryChanges(base, changes, book, 'good').items).toEqual([
      { ref: ref('item', 'dagger'), quantity: 2, condition: 'good' },
      { ref: ref('item', 'dagger'), quantity: 1, condition: 'worn' },
    ]);
    // Conditions off: lines merge
    expect(applyInventoryChanges(base, changes, book).items).toEqual([{ ref: ref('item', 'dagger'), quantity: 3 }]);
  });
});

describe('sheet with carried items and conditions', () => {
  const build = fighterBuild();
  const base = deriveCharacterSheet(build, srd);

  it('lowers the Armor Class of worn armor', () => {
    const chain = ref('item', 'chain-mail');
    // The starting chain mail is taken and given back badly worn
    const changes = [
      change('01a25000-0000-7000-8000-000000000001', [{ ref: chain, quantity: -1, condition: 'good' }]),
      change('01a25000-0000-7000-8000-000000000002', [{ ref: chain, quantity: 1, condition: 'badly-worn' }]),
    ];
    const context = campaignSheetContext(base.equipment, { changes, book, conditions: standard });
    const sheet = deriveCharacterSheet(build, srd, context);
    // 10 + 4 (of 6) + Defense 1
    expect(sheet.armorClass).toMatchObject({ value: 15, armor: chain, armorCondition: 'badly-worn', conditionLoss: 2 });
    expect(sheetContextOf(sheet)).toEqual(context);
    // Off: the rules value
    const off = deriveCharacterSheet(build, srd, campaignSheetContext(base.equipment, { changes, book, conditions: defaultConditionSettings() }));
    expect(off.armorClass.value).toBe(17);
    expect(defaultConditionOf(defaultConditionSettings())).toBeNull();
  });

  it('reduces weapon damage and drops broken weapons', () => {
    const changes = [
      change('01a25000-0000-7000-8000-000000000003', [
        { ref: ref('item', 'dagger'), quantity: 1, condition: 'worn' },
        { ref: ref('item', 'mace'), quantity: 1, condition: 'broken' },
      ]),
    ];
    const sheet = deriveCharacterSheet(build, srd, campaignSheetContext(base.equipment, { changes, book, conditions: standard }));
    const attacks = weaponAttacks(sheet, srd);
    expect(attacks.find((attack) => attack.ref === ref('item', 'dagger'))).toMatchObject({ condition: 'worn', damagePercent: 90, unusable: false });
    expect(attacks.find((attack) => attack.ref === ref('item', 'mace'))).toMatchObject({ condition: 'broken', unusable: true });
    const withoutPenalty = deriveCharacterSheet(build, srd, campaignSheetContext(base.equipment, { changes, book, conditions: { ...standard, weaponPenalty: false } }));
    expect(weaponAttacks(withoutPenalty, srd).find((attack) => attack.ref === ref('item', 'mace'))).toMatchObject({ damagePercent: 100, unusable: false });
  });
});

describe('condition ring', () => {
  it('is gold above the default stage, full at it, shrinks below and is empty when unusable', () => {
    expect(conditionLevel(STANDARD_STAGES, 'excellent')).toEqual({ kind: 'above', fraction: 1 });
    expect(conditionLevel(STANDARD_STAGES, 'good')).toEqual({ kind: 'full', fraction: 1 });
    expect(conditionLevel(STANDARD_STAGES, undefined)).toEqual({ kind: 'full', fraction: 1 });
    expect(conditionLevel(STANDARD_STAGES, 'worn')).toEqual({ kind: 'worn', fraction: 0.67 });
    expect(conditionLevel(STANDARD_STAGES, 'badly-worn')).toEqual({ kind: 'worn', fraction: 0.33 });
    expect(conditionLevel(STANDARD_STAGES, 'broken')).toEqual({ kind: 'unusable', fraction: 0 });
    expect(conditionLevel([], 'good')).toBeNull();
  });

  it('shrinks with every use toward the next stage', () => {
    expect(conditionLevel(STANDARD_STAGES, 'good', { left: 30, total: 30 })).toEqual({ kind: 'full', fraction: 1 });
    expect(conditionLevel(STANDARD_STAGES, 'good', { left: 15, total: 30 })).toEqual({ kind: 'worn', fraction: 0.83 });
    expect(conditionLevel(STANDARD_STAGES, 'worn', { left: 0, total: 30 })).toEqual({ kind: 'worn', fraction: 0.33 });
    expect(conditionLevel(STANDARD_STAGES, 'excellent', { left: 1, total: 30 })).toEqual({ kind: 'above', fraction: 1 });
  });
});
