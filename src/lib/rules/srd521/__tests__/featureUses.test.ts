/** Limited uses of SRD 5.2.1 class features, subclass features and species traits (plan 20261222_plan_assistant_gaps.md, step 1) */
import { describe, expect, it } from 'vitest';
import { playLimits } from '../../../play/state';
import { srdRef } from '../../../srd/content';
import { deriveCharacterSheet } from '../derive';
import { BUILD_VERSION, type CharacterBuild } from '../types';
import { srd } from './fixtures';

const scores = { str: 10, dex: 10, con: 10, int: 10, wis: 16, cha: 14 };
const build = (cls: string, level: number, patch: Partial<CharacterBuild> = {}): CharacterBuild => ({
  version: BUILD_VERSION,
  level,
  class: srdRef('class', cls),
  background: null,
  species: null,
  abilities: { method: 'manual', base: scores, final: true },
  backgroundBonus: {},
  choices: {},
  hitPoints: { method: 'average', rolls: [] },
  alignment: null,
  purchases: [],
  ...patch,
});
const usesOf = (value: CharacterBuild) => new Map(playLimits(deriveCharacterSheet(value, srd), srd, null).uses.map((use) => [use.key, `${use.max} ${use.recharge}`]));

describe('limited uses of SRD features', () => {
  it.each([
    ['paladin', 1, 'lay-on-hands', '5 long'],
    ['paladin', 7, 'lay-on-hands', '35 long'],
    ['paladin', 20, 'lay-on-hands', '100 long'],
    ['fighter', 2, 'action-surge', '1 short'],
    ['fighter', 17, 'action-surge', '2 short'],
    ['fighter', 9, 'indomitable', '1 long'],
    ['fighter', 13, 'indomitable', '2 long'],
    ['fighter', 17, 'indomitable', '3 long'],
    ['sorcerer', 1, 'innate-sorcery', '2 long'],
    ['sorcerer', 5, 'sorcerous-restoration', '1 long'],
    ['barbarian', 15, 'persistent-rage', '1 long'],
    ['cleric', 10, 'divine-intervention', '1 long'],
    ['druid', 5, 'wild-resurgence', '1 long'],
    ['monk', 2, 'uncanny-metabolism', '1 long'],
    ['rogue', 20, 'stroke-of-luck', '1 short'],
    ['warlock', 2, 'magical-cunning', '1 long'],
    ['warlock', 17, 'mystic-arcanum-9', '1 long'],
    ['wizard', 1, 'arcane-recovery', '1 long'],
    // Charisma 14: twice; from Bard level 5 on also after a Short Rest (Font of Inspiration)
    ['bard', 4, 'grant:bard.bardic-inspiration', '2 long'],
    ['bard', 5, 'grant:bard.bardic-inspiration', '2 short'],
    // Wisdom 16: three times
    ['ranger', 10, 'grant:ranger.tireless', '3 long'],
    ['ranger', 14, 'grant:ranger.natures-veil', '3 long'],
  ])('%s %i: %s is %s', (cls, level, key, expected) => {
    expect(usesOf(build(cls, level)).get(key)).toBe(expected);
  });

  it('gives no use before the feature comes', () => {
    expect(usesOf(build('fighter', 1)).has('action-surge')).toBe(false);
    expect(usesOf(build('warlock', 12)).has('mystic-arcanum-7')).toBe(false);
  });

  it('counts the class level of a multiclass character, not the character level', () => {
    const uses = usesOf(build('bard', 7, { multiclass: [{ class: srdRef('class', 'paladin'), level: 3 }] }));
    expect(uses.get('lay-on-hands')).toBe('15 long');
    expect(uses.get('grant:bard.bardic-inspiration')).toBe('2 long');
  });

  it('counts traits of the species by the Proficiency Bonus and their level', () => {
    const orc = usesOf(build('fighter', 5, { species: srdRef('species', 'orc') }));
    expect(orc.get('grant:orc.adrenaline-rush')).toBe('3 short');
    expect(orc.get('grant:orc.relentless-endurance')).toBe('1 long');
    expect(usesOf(build('fighter', 4, { species: srdRef('species', 'goliath') })).has('grant:goliath.large-form')).toBe(false);
  });
});
