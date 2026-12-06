import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deriveCharacterSheet } from '../../rules/srd521/derive';
import { srd } from '../../rules/srd521/__tests__/fixtures';
import { parsePremade, type PremadeRow } from '../../premade/premade';
import { UNARMED_STRIKE, weaponAttacks } from '../attacks';
import { parseDice, rollD20, rollFormula, type Rng } from '../dice';
import {
  addTracker,
  applyDamage,
  applyDeathSave,
  currentHp,
  emptyPlayState,
  heal,
  isDead,
  isDying,
  longRest,
  normalizePlayState,
  parsePlayState,
  playLimits,
  setSpentSlots,
  setSpentUses,
  setTempHp,
  setTrackerUsed,
  shortRest,
  spendHitDie,
  type PlayLimits,
} from '../state';

/** Returns the given values in order (per call, regardless of sides) */
const sequence = (...values: number[]): Rng => {
  let index = 0;
  return () => values[index++ % values.length];
};

const premades = JSON.parse(readFileSync(new URL('../../../data/premade/characters.json', import.meta.url), 'utf8')) as PremadeRow[];
const sheetOf = (slug: string) => deriveCharacterSheet(parsePremade(premades.find((row) => row.slug === slug)!)!.build, srd);

const limits: PlayLimits = {
  maxHp: 20,
  conModifier: 2,
  slots: [3, 1, 0, 0, 0, 0, 0, 0, 0],
  pact: { count: 2, level: 1 },
  hitDice: [{ die: 8, count: 3 }],
  uses: [
    { key: 'rages', name: { en: 'Rages' }, max: 3, recharge: 'short-one' },
    { key: 'focus-points', name: { en: 'Focus Points' }, max: 4, recharge: 'short' },
    { key: 'sorcery-points', name: { en: 'Sorcery Points' }, max: 5, recharge: 'long' },
  ],
};

describe('dice', () => {
  it('parses formulas and rejects others', () => {
    expect(parseDice('2d6+3')).toEqual({ terms: [{ count: 2, sides: 6 }], modifier: 3 });
    expect(parseDice('d20-1')).toEqual({ terms: [{ count: 1, sides: 20 }], modifier: -1 });
    expect(parseDice('1d8 + 1d6 + 2')).toEqual({ terms: [{ count: 1, sides: 8 }, { count: 1, sides: 6 }], modifier: 2 });
    expect(parseDice('2W6')).toEqual({ terms: [{ count: 2, sides: 6 }], modifier: 0 });
    for (const bad of ['', '3', 'd7', '2d6*2', '-1d6', '101d6', 'abc', '1d20++1']) expect(parseDice(bad), bad).toBeNull();
  });

  it('rolls formulas and doubles dice on critical hits', () => {
    const formula = parseDice('1d8+3')!;
    expect(rollFormula(formula, sequence(5)).total).toBe(8);
    const critical = rollFormula(formula, sequence(5, 2), true);
    expect(critical.dice.map((die) => die.value)).toEqual([5, 2]);
    expect(critical.total).toBe(10);
    expect(critical.formula).toBe('2d8+3');
  });

  it('keeps the higher or lower d20 with advantage or disadvantage', () => {
    expect(rollD20(2, 'advantage', sequence(4, 15))).toMatchObject({ rolls: [4, 15], natural: 15, total: 17 });
    expect(rollD20(2, 'disadvantage', sequence(4, 15))).toMatchObject({ natural: 4, total: 6 });
    expect(rollD20(-1, 'normal', sequence(20))).toMatchObject({ rolls: [20], natural: 20, total: 19 });
  });
});

describe('hit points', () => {
  it('takes damage from temporary hit points first', () => {
    let state = setTempHp(emptyPlayState(), 5);
    state = applyDamage(state, limits, 8);
    expect(state.tempHp).toBe(0);
    expect(currentHp(state, limits)).toBe(17);
  });

  it('makes a higher temporary hit point value the new maximum', () => {
    let state = setTempHp(emptyPlayState(), 10);
    expect(state.tempMax).toBe(10);
    state = applyDamage(state, limits, 5);
    expect([state.tempHp, state.tempMax]).toEqual([5, 10]);
    state = setTempHp(state, 6);
    expect([state.tempHp, state.tempMax]).toEqual([6, 6]);
    state = setTempHp(state, 3);
    expect([state.tempHp, state.tempMax]).toEqual([3, 6]);
    state = applyDamage(state, limits, 3);
    expect([state.tempHp, state.tempMax]).toEqual([0, 0]);
  });

  it('compares typed temporary hit points with the value before editing', () => {
    const before = setTempHp(emptyPlayState(), 15);
    // Typing 12 over 15 passes through 1
    const typed = setTempHp(setTempHp(before, 1, before), 12, before);
    expect([typed.tempHp, typed.tempMax]).toEqual([12, 15]);
    const raised = setTempHp(setTempHp(before, 2, before), 20, before);
    expect([raised.tempHp, raised.tempMax]).toEqual([20, 20]);
  });

  it('reads play states stored before tempMax existed', () => {
    const { tempMax: _unused, ...old } = setTempHp(emptyPlayState(), 3);
    expect(parsePlayState(JSON.parse(JSON.stringify(old)))?.tempMax).toBe(3);
    expect(parsePlayState({ ...setTempHp(emptyPlayState(), 3), tempMax: 2 })).toBeNull();
  });

  it('drops to 0, fails death saves on damage and dies from massive damage', () => {
    let state = applyDamage(emptyPlayState(), limits, 25);
    expect(isDying(state, limits)).toBe(true);
    expect(isDead(state)).toBe(false);
    state = applyDamage(state, limits, 3);
    expect(state.deathSaves.failures).toBe(1);
    state = applyDamage(state, limits, 3, true);
    expect(state.deathSaves.failures).toBe(3);
    expect(isDead(applyDamage(emptyPlayState(), limits, 40))).toBe(true);
  });

  it('heals up to the maximum and ends dying', () => {
    let state = applyDamage(emptyPlayState(), limits, 20);
    state = applyDeathSave(state, limits, 5);
    expect(state.deathSaves.failures).toBe(1);
    state = heal(state, limits, 50);
    expect(currentHp(state, limits)).toBe(20);
    expect(state.deathSaves).toEqual({ successes: 0, failures: 0 });
  });

  it('applies death save results', () => {
    const dying = applyDamage(emptyPlayState(), limits, 20);
    expect(applyDeathSave(dying, limits, 1).deathSaves.failures).toBe(2);
    expect(applyDeathSave(dying, limits, 10).deathSaves.successes).toBe(1);
    expect(currentHp(applyDeathSave(dying, limits, 20), limits)).toBe(1);
  });
});

describe('rests', () => {
  it('spends hit dice for at least 1 hit point', () => {
    const hurt = applyDamage(emptyPlayState(), limits, 15);
    const result = spendHitDie(hurt, limits, 8, 4)!;
    expect(result.healed).toBe(6);
    expect(currentHp(result.state, limits)).toBe(11);
    expect(spendHitDie(hurt, { ...limits, conModifier: -3 }, 8, 1)!.healed).toBe(1);
    let state = hurt;
    for (let index = 0; index < 3; index++) state = spendHitDie(state, limits, 8, 1)!.state;
    expect(spendHitDie(state, limits, 8, 1)).toBeNull();
    expect(spendHitDie(state, limits, 10, 1)).toBeNull();
  });

  it('short rest restores pact slots, short uses all and short-one uses one', () => {
    let state = { ...emptyPlayState(), spentPact: 2, spentSlots: [2, 1, 0, 0, 0, 0, 0, 0, 0] };
    state = setSpentUses(state, limits, 'rages', 3);
    state = setSpentUses(state, limits, 'focus-points', 4);
    state = setSpentUses(state, limits, 'sorcery-points', 5);
    state = addTracker(state, { id: 't-a', name: 'Action Surge', max: 1, recharge: 'short' });
    state = addTracker(state, { id: 't-b', name: 'Arcane Recovery', max: 1, recharge: 'long' });
    state = setTrackerUsed(setTrackerUsed(state, 't-a', 1), 't-b', 1);
    const rested = shortRest(state, limits);
    expect(rested.spentPact).toBe(0);
    expect(rested.spentSlots[0]).toBe(2);
    expect(rested.spentUses).toEqual({ rages: 2, 'sorcery-points': 5 });
    expect(rested.trackers.map((tracker) => tracker.used)).toEqual([0, 1]);
  });

  it('long rest restores everything and ends temporary hit points', () => {
    let state = setTempHp(applyDamage(emptyPlayState(), limits, 12), 4);
    state = setSpentSlots(state, limits, 1, 3);
    state = setSpentUses(state, limits, 'sorcery-points', 5);
    state = spendHitDie(state, limits, 8, 2)!.state;
    state = addTracker(state, { id: 't-c', name: 'Potion', max: 2, recharge: 'none' });
    state = setTrackerUsed(state, 't-c', 2);
    const rested = longRest(state, limits);
    expect(currentHp(rested, limits)).toBe(20);
    expect(rested.tempHp).toBe(0);
    expect(rested.spentSlots.every((spent) => spent === 0)).toBe(true);
    expect(rested.spentUses).toEqual({});
    expect(rested.spentHitDice).toEqual({});
    expect(rested.trackers[0].used).toBe(2);
  });
});

describe('play state', () => {
  it('clamps to the limits of a changed sheet', () => {
    const state = { ...emptyPlayState(), damage: 30, spentSlots: [3, 1, 2, 0, 0, 0, 0, 0, 0], spentUses: { rages: 9, gone: 1 }, spentHitDice: { '8': 9, '12': 1 } };
    const normalized = normalizePlayState(state, limits);
    expect(normalized.damage).toBe(20);
    expect(normalized.spentSlots.slice(0, 3)).toEqual([3, 1, 0]);
    expect(normalized.spentUses).toEqual({ rages: 3 });
    expect(normalized.spentHitDice).toEqual({ '8': 3 });
  });

  it('parses its own output and rejects tampered values', () => {
    const state = addTracker(setSpentSlots(emptyPlayState(), limits, 1, 2), { id: 't-x', name: 'Luck', max: 3, recharge: 'long' });
    expect(parsePlayState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(parsePlayState({ ...state, extra: 1 })).toBeNull();
    expect(parsePlayState({ ...state, damage: -1 })).toBeNull();
    expect(parsePlayState({ ...state, spentSlots: [1] })).toBeNull();
    expect(parsePlayState({ ...state, trackers: [{ ...state.trackers[0], used: 4 }] })).toBeNull();
    expect(parsePlayState({ ...state, spentHitDice: { '7': 1 } })).toBeNull();
  });

  it('caps the number of trackers and ignores empty names', () => {
    let state = emptyPlayState();
    for (let index = 0; index < 25; index++) state = addTracker(state, { id: `t-${index}`, name: `Tracker ${index}`, max: 2, recharge: 'long' });
    expect(state.trackers).toHaveLength(20);
    expect(addTracker(emptyPlayState(), { id: 't-y', name: '  ', max: 1, recharge: 'long' }).trackers).toHaveLength(0);
  });
});

describe('limits and attacks from SRD characters', () => {
  it('lists class uses with recharge and spell slots', () => {
    const barbarian = playLimits(sheetOf('goliath-barbarian'), srd);
    expect(barbarian.uses).toEqual([expect.objectContaining({ key: 'rages', max: 2, recharge: 'short-one' })]);
    expect(barbarian.slots.every((count) => count === 0)).toBe(true);
    const wizard = playLimits(sheetOf('elf-wizard'), srd);
    expect(wizard.slots[0]).toBe(2);
    expect(wizard.uses).toEqual([]);
    const fighter = playLimits(sheetOf('human-fighter'), srd);
    expect(fighter.uses.map((use) => use.key)).toEqual(['second-wind']);
  });

  it('derives weapon attacks with proficiency and the right ability', () => {
    const sheet = sheetOf('goliath-barbarian');
    const attacks = weaponAttacks(sheet, srd);
    const str = sheet.abilities.str.modifier;
    const greataxe = attacks.find((attack) => attack.ref.endsWith('greataxe'));
    expect(greataxe).toMatchObject({ attackBonus: str + sheet.proficiencyBonus, damage: `1d12+${str}`, damageType: 'slashing', proficient: true });
    expect(attacks.at(-1)).toMatchObject({ ref: UNARMED_STRIKE, damage: String(1 + str) });
  });
});
