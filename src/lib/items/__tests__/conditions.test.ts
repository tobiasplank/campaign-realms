import { describe, expect, it } from 'vitest';
import {
  conditionLevel,
  STANDARD_STAGES,
  activeStages,
  recordedStages,
  armorContribution,
  defaultConditionSettings,
  defaultStage,
  isCraftedStage,
  itemTier,
  ordinaryStages,
  parseConditionSettings,
  stageBonus,
  stageOf,
  stageValue,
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
    expect(activeStages(standard).map((entry) => entry.id)).toEqual(['flawless', 'masterwork', 'excellent', 'good', 'worn', 'badly-worn', 'broken']);
  });

  it('reject bad stages', () => {
    const own = (stages: unknown[]) => parseConditionSettings({ ...standard, mode: 'custom', stages });
    expect(own([{ id: 'new', name: 'New', value: 100, armor: 0, weapon: 0, unusable: false }])).toBeNull();
    expect(own([{ id: 'a', value: 100, armor: 0, weapon: 0, unusable: false }, { id: 'b', name: 'B', value: 50, armor: 0, weapon: 0, unusable: false }])).toBeNull();
    expect(own([{ id: 'a', name: 'A', value: 501, armor: 0, weapon: 0, unusable: false }, { id: 'b', name: 'B', value: 50, armor: 0, weapon: 0, unusable: false }])).toBeNull();
    const ok = own([{ id: 'a', name: 'A', value: 100, armor: 0, weapon: 0, unusable: false }, { id: 'b', name: 'B', value: 50, armor: 50, weapon: 50, unusable: false }]);
    expect(ok && defaultStage(activeStages(ok))?.id).toBe('b');
  });

  it('keep stored settings without quality stages or bonuses', () => {
    const old = { v: 1, mode: 'custom', weaponPenalty: true, wear: 'manual', stages: [
      { id: 'a', name: 'A', value: 100, armor: 0, weapon: 0, unusable: false },
      { id: 'b', name: 'B', value: 50, armor: 50, weapon: 50, unusable: false },
    ] };
    const parsed = parseConditionSettings(old);
    expect(parsed).toEqual(old);
    expect(stageBonus(activeStages(parsed)[0], 'damage', 'legendary')).toBe(0);
  });

  it('parse bonus tables by rarity and reject bad ones', () => {
    const bonusStage = (bonus: unknown) => parseConditionSettings({ ...standard, quality: [{ id: 'fine', name: 'Fine', value: 120, armor: 0, weapon: 0, unusable: false, bonus }] });
    expect(bonusStage({ damage: { mundane: 0, rare: 2 }, armor: { legendary: 1 } })?.quality?.[0].bonus).toEqual({ damage: { rare: 2 }, armor: { legendary: 1 } });
    expect(bonusStage({ damage: { rare: 4 } })).toBeNull();
    expect(bonusStage({ damage: { rare: -1 } })).toBeNull();
    expect(bonusStage({ damage: { rare: 1.5 } })).toBeNull();
    expect(bonusStage({ damage: { mythic: 1 } })).toBeNull();
    expect(bonusStage({ attack: { rare: 1 } })).toBeNull();
  });

  it('parse own quality stages above the standard wear stages', () => {
    const quality = (stages: unknown[]) => parseConditionSettings({ ...standard, quality: stages });
    const fine = { id: 'fine', name: 'Fine', value: 120, armor: 0, weapon: 0, unusable: false };
    const parsed = quality([fine]);
    // The quality list replaces the three standard quality stages
    expect(activeStages(parsed).map((entry) => entry.id)).toEqual(['fine', 'good', 'worn', 'badly-worn', 'broken']);
    expect(defaultStage(activeStages(parsed))?.id).toBe('good');
    // Standard ids keep their name from the dictionary
    expect(quality([{ id: 'masterwork', value: 150, armor: 0, weapon: 0, unusable: false }])).not.toBeNull();
    expect(quality([{ ...fine, name: undefined }])).toBeNull();
    expect(quality([])).toBeNull();
    expect(quality([fine, fine])).toBeNull();
    expect(quality([{ ...fine, name: ' ' }])).toBeNull();
    expect(quality([{ ...fine, unusable: true }])).toBeNull();
    expect(quality([{ ...fine, id: 'worn' }])).toBeNull();
    expect(quality(Array.from({ length: 6 }, (_, index) => ({ ...fine, id: `fine-${index}` })))).toBeNull();
  });

  it('give crafted quality a bonus after the rarity', () => {
    expect(stageBonus(stage('excellent'), 'damage', 'mundane')).toBe(0);
    expect(stageBonus(stage('excellent'), 'damage', 'uncommon')).toBe(1);
    expect(stageBonus(stage('excellent'), 'armor', 'legendary')).toBe(0);
    expect(stageBonus(stage('masterwork'), 'damage', 'mundane')).toBe(1);
    expect(stageBonus(stage('masterwork'), 'armor', 'rare')).toBe(1);
    expect(stageBonus(stage('flawless'), 'damage', 'very-rare')).toBe(3);
    expect(stageBonus(stage('flawless'), 'armor', 'mundane')).toBe(1);
    expect(stageBonus(stage('good'), 'damage', 'artifact')).toBe(0);
    expect(stageBonus(null, 'damage', 'rare')).toBe(0);
    expect(itemTier(srd.get('item', ref('item', 'sun-blade')))).toBe('rare');
    expect(itemTier(srd.get('item', ref('item', 'dagger')))).toBe('mundane');
    // Crafted stages are worth more than the full price; repairs by spell and loot stay below them
    expect(STANDARD_STAGES.filter(isCraftedStage).map((entry) => entry.id)).toEqual(['flawless', 'masterwork']);
    expect(ordinaryStages(STANDARD_STAGES)[0].id).toBe('excellent');
  });

  it('computes worth, armor and damage after the stage', () => {
    expect(defaultStage(STANDARD_STAGES)?.id).toBe('good');
    expect(stageOf(STANDARD_STAGES, 'unknown')?.id).toBe('good');
    expect(stageValue(5000, stage('worn'))).toBe(3750);
    // Chain mail: 6 over 10, badly worn loses 25 % (4.5, rounded down)
    expect(armorContribution(6, stage('badly-worn'))).toBe(4);
    expect(armorContribution(2, stage('broken'))).toBe(0);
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

describe('sheet with crafted quality', () => {
  const build = fighterBuild();
  const base = deriveCharacterSheet(build, srd);

  it('raises weapon damage after the rarity, never the attack', () => {
    const changes = [
      change('01a25000-0000-7000-8000-000000000004', [
        { ref: ref('item', 'dagger'), quantity: 1, condition: 'excellent' },
        { ref: ref('item', 'javelin-of-lightning'), quantity: 1, condition: 'excellent' },
        { ref: ref('item', 'handaxe'), quantity: 1, condition: 'flawless' },
      ]),
    ];
    const sheet = deriveCharacterSheet(build, srd, campaignSheetContext(base.equipment, { changes, book, conditions: standard }));
    const attacks = weaponAttacks(sheet, srd);
    const plain = weaponAttacks(deriveCharacterSheet(build, srd, campaignSheetContext(base.equipment, { changes, book, conditions: defaultConditionSettings() })), srd);
    const of = (list: typeof attacks, slug: string) => list.find((attack) => attack.ref === ref('item', slug))!;
    expect(of(attacks, 'dagger').conditionBonus).toBeUndefined();
    expect(of(attacks, 'dagger').damage).toBe(of(plain, 'dagger').damage);
    expect(of(attacks, 'javelin-of-lightning')).toMatchObject({ conditionBonus: 1, attackBonus: of(plain, 'javelin-of-lightning').attackBonus });
    expect(of(attacks, 'javelin-of-lightning').damage).toBe('1d6+4');
    expect(of(attacks, 'handaxe')).toMatchObject({ conditionBonus: 1, damage: '1d6+4' });
  });

  it('raises the Armor Class of flawless armor', () => {
    const chain = ref('item', 'chain-mail');
    const changes = [
      change('01a25000-0000-7000-8000-000000000005', [{ ref: chain, quantity: -1, condition: 'good' }]),
      change('01a25000-0000-7000-8000-000000000006', [{ ref: chain, quantity: 1, condition: 'flawless' }]),
    ];
    const sheet = deriveCharacterSheet(build, srd, campaignSheetContext(base.equipment, { changes, book, conditions: standard }));
    // 16 + Defense 1 + flawless 1
    expect(sheet.armorClass).toMatchObject({ value: 18, armorCondition: 'flawless', conditionBonus: 1 });
    expect(sheet.armorClass.conditionLoss).toBeUndefined();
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

describe('recordedStages', () => {
  it('knows the own quality stages after conditions were turned off', () => {
    const settings: ConditionSettings = { ...defaultConditionSettings(), mode: 'off', quality: [{ ...stage('good'), id: 'own', name: 'Royal', value: 300 }] };
    expect(activeStages(settings)).toEqual([]);
    expect(recordedStages(settings).find((stage) => stage.id === 'own')?.name).toBe('Royal');
    expect(recordedStages(null).some((stage) => stage.id === 'broken')).toBe(true);
  });
});
