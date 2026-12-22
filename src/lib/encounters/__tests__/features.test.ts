import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deriveCharacterSheet } from '../../rules/srd521/derive';
import { srd } from '../../rules/srd521/__tests__/fixtures';
import { parsePremade, type PremadeRow } from '../../premade/premade';
import { weaponAttacks } from '../../play/attacks';
import { srdRef } from '../../srd/content';
import { poolHealing, sheetFeatureActions } from '../features';
import { sheetAttackOptions } from '../npcCombat';

const premades = JSON.parse(readFileSync(new URL('../../../data/premade/characters.json', import.meta.url), 'utf8')) as PremadeRow[];
const sheetOf = (slug: string) => deriveCharacterSheet(parsePremade(premades.find((row) => row.slug === slug)!)!.build, srd);
const names = { unarmed: 'Unarmed Strike', featureAttack: '{weapon} ({feature})' };

describe('class features in a fight (S2)', () => {
  it('gives Second Wind as a Bonus Action that heals 1d10 plus the Fighter level and spends its use', () => {
    const sheet = sheetOf('human-fighter');
    const level = sheet.classes[0].level;
    expect(sheetFeatureActions(sheet, srd, 'en', names)).toEqual([
      { key: 'second-wind', name: 'Second Wind', cost: 'bonus', kind: 'heal-self', use: 'second-wind', option: { name: 'Second Wind', toHit: 0, damage: null, effect: true, heal: `1d10+${level}`, cost: 'bonus' } },
    ]);
  });

  it('gives Rage with its counter and Cunning Action as Bonus Action standard actions', () => {
    expect(sheetFeatureActions(sheetOf('goliath-barbarian'), srd, 'de', names).map((entry) => [entry.key, entry.name, entry.cost, entry.use])).toEqual([['rage', 'Kampfrausch', 'bonus', 'rages']]);
    const rogue = sheetOf('halfling-rogue');
    const withCunning = { ...rogue, features: [...rogue.features, { source: 'class' as const, ref: rogue.classes[0].ref, key: 'cunning-action', level: 2 }] };
    const cunning = sheetFeatureActions(withCunning, srd, 'en', names).find((entry) => entry.key === 'cunning-action');
    expect(cunning).toMatchObject({ cost: 'bonus', kind: 'acts' });
    expect(cunning?.option).toBeUndefined();
  });

  it('gives Martial Arts as a Bonus Action Unarmed Strike with the sheet values', () => {
    const fighter = sheetOf('human-fighter');
    const monk = { ...fighter, features: [{ source: 'class' as const, ref: srdRef('class', 'monk'), key: 'martial-arts', level: 1 }] };
    const strike = weaponAttacks(monk, srd).at(-1)!;
    expect(sheetFeatureActions(monk, srd, 'en', names)).toEqual([
      { key: 'martial-arts', name: 'Martial Arts', cost: 'bonus', kind: 'attack', option: { name: 'Unarmed Strike (Martial Arts)', toHit: strike.attackBonus, damage: strike.damage, cost: 'bonus' } },
    ]);
  });

  it('spends the pool of Lay On Hands by the points taken', () => {
    const fighter = sheetOf('human-fighter');
    const feature = { source: 'class' as const, ref: srdRef('class', 'paladin'), key: 'lay-on-hands', level: 1 };
    const [action] = sheetFeatureActions({ ...fighter, features: [feature], counters: { 'lay-on-hands': 5 } }, srd, 'en', names);
    expect(action).toMatchObject({ kind: 'heal-pool', cost: 'bonus', use: 'lay-on-hands' });
    expect(poolHealing(action.option!, 4)).toMatchObject({ heal: '4', effect: true });
    // A class variant from before the counter existed acts uncounted
    expect(sheetFeatureActions({ ...fighter, features: [feature], counters: {} }, srd, 'en', names)[0].use).toBeUndefined();
  });

  it('spends the own uses of features that follow an ability', () => {
    const fighter = sheetOf('human-fighter');
    const bard = { ...fighter, features: [{ source: 'class' as const, ref: srdRef('class', 'bard'), key: 'bardic-inspiration', level: 1 }] };
    const key = 'grant:bard.bardic-inspiration';
    const uses = [{ key, name: { en: 'Bardic Inspiration' }, max: 2, recharge: 'long' as const }];
    expect(sheetFeatureActions({ ...bard, traits: { ...fighter.traits!, uses } }, srd, 'en', names)[0]).toMatchObject({ kind: 'target', use: key });
  });

  it('leaves features of species and feats and unknown features out', () => {
    const sheet = sheetOf('human-fighter');
    expect(sheetFeatureActions({ ...sheet, features: [{ source: 'feat', ref: srdRef('feat', 'alert'), key: 'rage', level: 1 }, { source: 'class', ref: sheet.classes[0].ref, key: 'fighting-style', level: 1 }] }, srd, 'en', names)).toEqual([]);
  });
});

describe('the extra attack of Light weapons (S2, SRD 5.2.1 "Light")', () => {
  const daggers = (twoWeapons: boolean) => {
    const sheet = sheetOf('halfling-rogue');
    return { ...sheet, carried: [{ item: srdRef('item', 'dagger'), quantity: 2 }], feats: twoWeapons ? [...sheet.feats, srdRef('feat', 'two-weapon-fighting')] : sheet.feats };
  };

  it('offers it as a Bonus Action without a positive ability modifier', () => {
    const sheet = daggers(false);
    const dex = Math.max(sheet.abilities.str.modifier, sheet.abilities.dex.modifier);
    expect(dex).toBeGreaterThan(0);
    const options = sheetAttackOptions(sheet, srd, 'en', 'Unarmed Strike', '{weapon}, second weapon');
    expect(options.find((item) => item.name === 'Dagger')).toMatchObject({ damage: `1d4+${dex}` });
    expect(options.find((item) => item.name === 'Dagger, second weapon')).toMatchObject({ damage: '1d4', cost: 'bonus' });
  });

  it('adds the modifier with Two-Weapon Fighting and needs two Light weapons', () => {
    const sheet = daggers(true);
    const dex = Math.max(sheet.abilities.str.modifier, sheet.abilities.dex.modifier);
    expect(sheetAttackOptions(sheet, srd, 'en', 'Unarmed Strike', '{weapon}, second weapon').find((item) => item.cost === 'bonus')).toMatchObject({ damage: `1d4+${dex}` });
    const one = { ...sheet, carried: [{ item: srdRef('item', 'dagger'), quantity: 1 }] };
    expect(sheetAttackOptions(one, srd, 'en', 'Unarmed Strike', '{weapon}, second weapon').some((item) => item.cost === 'bonus')).toBe(false);
    // Without the template (NPC stat values) no extra option
    expect(sheetAttackOptions(sheet, srd, 'en', 'Unarmed Strike').some((item) => item.cost === 'bonus')).toBe(false);
  });
});
