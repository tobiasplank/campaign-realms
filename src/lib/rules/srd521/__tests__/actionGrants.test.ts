/** Actions features give, whatever they come from (plan 20261222_plan_assistant_gaps.md, section 4); invented entries only */
import { describe, expect, it } from 'vitest';
import { sheetFeatureActions } from '../../../encounters/features';
import { srdRef } from '../../../srd/content';
import { validateContentData, type Grant } from '../../../srd/schema';
import { createRulesContent } from '../content';
import { deriveCharacterSheet } from '../derive';
import { BUILD_VERSION, type CharacterBuild } from '../types';
import { loadSrdSources, srd } from './fixtures';

const build = (patch: Partial<CharacterBuild>): CharacterBuild => ({
  version: BUILD_VERSION,
  level: 1,
  class: srdRef('class', 'monk'),
  background: null,
  species: null,
  abilities: { method: 'manual', base: { str: 8, dex: 16, con: 14, int: 10, wis: 12, cha: 10 }, final: true },
  backgroundBonus: {},
  choices: {},
  hitPoints: { method: 'average', rolls: [] },
  alignment: null,
  purchases: [],
  ...patch,
});
const names = { unarmed: 'Unarmed Strike', featureAttack: '{weapon} ({feature})' };
const actionsOf = (value: CharacterBuild, content = srd) => sheetFeatureActions(deriveCharacterSheet(value, content), content, 'en', names);

const name = { en: 'Ember' };
const uses: Grant = { type: 'uses', key: 'ember', name, amount: 'proficiency', recharge: 'long' };
const problems = (grants: unknown[]) => validateContentData('feat', { repeatable: false, benefits: [{ key: 'ember', level: 1, name, description: name, grants }], grants: [] }, ['en']);

/** A campaign species with one trait that carries the grants */
const withTrait = (grants: Grant[]) =>
  createRulesContent([
    ...loadSrdSources(),
    { kind: 'species', ref: 'campaign:00000000-0000-7000-8000-0000000000e1@1', name: { en: 'Emberfolk' }, description: { en: '' }, data: { creatureType: 'humanoid', sizes: ['medium'], height: { en: '6 feet' }, speed: 30, traits: [{ key: 'ember', level: 1, name, description: name, grants }] } },
  ]);
const emberfolk = (level: number, grants: Grant[]) => actionsOf(build({ level, species: 'campaign:00000000-0000-7000-8000-0000000000e1@1' }), withTrait(grants)).filter((action) => action.key.startsWith('action:'));

describe('action grants', () => {
  it('turn the SRD Breath Weapon into an action with a save that grows with the level', () => {
    const breath = (level: number) => actionsOf(build({ level, species: srdRef('species', 'dragonborn') })).find((action) => action.name === 'Breath Weapon');
    expect(breath(1)).toEqual({ key: 'action:dragonborn.1', name: 'Breath Weapon', kind: 'save', use: 'grant:dragonborn.breath-weapon', option: { name: 'Breath Weapon', toHit: 0, damage: '1d10', save: { ability: 'dex', dc: 12, half: true } } });
    expect(breath(5)?.option).toMatchObject({ damage: '2d10', save: { dc: 13 } });
    expect(breath(17)?.option?.damage).toBe('4d10');
  });

  it('give the Orc a Dash as a Bonus Action that spends a use', () => {
    expect(actionsOf(build({ species: srdRef('species', 'orc') })).find((action) => action.kind === 'acts')).toEqual({ key: 'action:orc.1', name: 'Adrenaline Rush', cost: 'bonus', kind: 'acts', use: 'grant:orc.adrenaline-rush', acts: ['dash'] });
  });

  it('work the same for content of a campaign: attack, healing, damage, pool and reaction', () => {
    const list = emberfolk(5, [
      uses,
      { type: 'action', name: { en: 'Claw' }, cost: 'bonus', does: 'attack', dice: '1d6', bonus: { ability: 'dex' }, attack: { ability: 'dex' } },
      { type: 'action', name: { en: 'Warmth' }, cost: 'action', does: 'heal', use: 'ember', spend: 2, dice: '1d8', bonus: 'proficiency' },
      { type: 'action', name: { en: 'Flare' }, cost: 'reaction', does: 'damage', bonus: { perLevel: 1 } },
      { type: 'action', name: { en: 'Hearth' }, cost: 'action', does: 'heal-pool', use: 'ember' },
      { type: 'action', name: { en: 'Weak claw' }, cost: 'action', does: 'attack', dice: '1d4', bonus: { ability: 'str' }, attack: { ability: 'str', ranged: true } },
    ]);
    expect(list.map(({ cost, kind, spend, option }) => ({ cost, kind, spend, hit: option?.toHit, damage: option?.damage, heal: option?.heal }))).toEqual([
      { cost: 'bonus', kind: 'attack', spend: undefined, hit: 6, damage: '1d6+3', heal: undefined },
      { cost: undefined, kind: 'heal', spend: 2, hit: 0, damage: null, heal: '1d8+3' },
      { cost: 'reaction', kind: 'damage', spend: undefined, hit: 0, damage: '5', heal: undefined },
      { cost: undefined, kind: 'heal-pool', spend: undefined, hit: 0, damage: null, heal: '1' },
      // A modifier below 0 counts, as on every attack
      { cost: undefined, kind: 'attack', spend: undefined, hit: 2, damage: '1d4-1', heal: undefined },
    ]);
  });

  it('spend a class counter where the character has it, and nothing otherwise', () => {
    const stepping: Grant[] = [{ type: 'action', name, cost: 'bonus', does: 'self', counter: 'focus-points' }];
    expect(emberfolk(2, stepping)[0].use).toBe('focus-points');
    expect(emberfolk(1, stepping)[0].use).toBeUndefined();
  });

  it('come once when a feature repeats at later levels, and only in their level range', () => {
    const action: Grant = { type: 'action', name, cost: 'action', does: 'self' };
    expect(emberfolk(5, [action, action])).toHaveLength(1);
    expect(emberfolk(5, [{ ...action, at: { from: 6 } }])).toEqual([]);
  });

  it('are stored strictly', () => {
    const save = { type: 'action', name, cost: 'action', does: 'save', dice: '1d8', save: { ability: 'dex', dc: 'con', half: true } };
    expect(problems([uses, { ...save, use: 'ember', condition: 'prone', damageType: 'fire', higher: [{ level: 5, dice: '2d8' }] }])).toEqual([]);
    for (const wrong of [
      { ...save, use: 'spark' },
      { ...save, spend: 2 },
      { ...save, save: undefined },
      { ...save, save: { ...save.save, bonus: 1 } },
      { ...save, condition: 'exhaustion' },
      { ...save, dice: '1d7' },
      { ...save, higher: [{ level: 1, dice: '2d8' }] },
      { ...save, range: 30 },
      { type: 'action', name, cost: 'free', does: 'self' },
      { type: 'action', name, cost: 'action', does: 'self', dice: '1d8' },
      { type: 'action', name, cost: 'action', does: 'heal' },
      { type: 'action', name, cost: 'action', does: 'heal', dice: '1d8', damageType: 'fire' },
      { type: 'action', name, cost: 'action', does: 'heal-pool' },
      { type: 'action', name, cost: 'action', does: 'attack', dice: '1d8' },
      { type: 'action', name, cost: 'reaction', does: 'acts', acts: ['dash'] },
      { type: 'action', name, cost: 'bonus', does: 'acts', acts: ['help'] },
      { type: 'action', name, cost: 'bonus', does: 'acts', acts: [] },
    ]) expect(problems([uses, wrong]), JSON.stringify(wrong)).not.toEqual([]);
  });
});
