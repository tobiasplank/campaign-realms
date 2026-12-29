import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deriveCharacterSheet } from '../../rules/srd521/derive';
import { srd } from '../../rules/srd521/__tests__/fixtures';
import { parsePremade, type PremadeRow } from '../../premade/premade';
import { attacksPerAction, UNARMED_STRIKE, weaponAttacks } from '../attacks';
import { localDice, parseDice, rollD20, rollFormula, type Rng } from '../dice';
import {
  applyDamage,
  applyDeathSave,
  correctDeath,
  currentHp,
  deadOfExhaustion,
  emptyPlayState,
  heal,
  isDead,
  isDying,
  longRest,
  limitsOf,
  normalizePlayState,
  openedPlayState,
  parsePlayState,
  withoutOwnXp,
  playLimits,
  setCurrentHp,
  setExhaustion,
  setSpentSlots,
  setSpentUses,
  setTempHp,
  shortRest,
  spendHitDice,
  type CharacterPlayState,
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
  freeCasts: [],
};

describe('a sheet that changes while it is used', () => {
  const on = (sheet: number, change: Partial<PlayLimits> = {}): PlayLimits => ({ ...limits, maxHp: 19, sheet, ...change });
  const lower = on(6, { maxHp: 8, slots: [2, 0, 0, 0, 0, 0, 0, 0, 0], pact: { count: 1, level: 1 }, uses: [{ ...limits.uses[0], max: 2 }] });
  const played = normalizePlayState({ ...emptyPlayState(), damage: 15, spentSlots: [3, 1, 0, 0, 0, 0, 0, 0, 0], spentPact: 2, spentUses: { rages: 3 } }, on(5));
  const hp = (state: CharacterPlayState, sheet: PlayLimits) => [currentHp(state, limitsOf(state, sheet)), limitsOf(state, sheet).maxHp];

  it('keeps the current hit points as far as the new maximum allows', () => {
    expect(hp(normalizePlayState(played, lower), lower)).toEqual([4, 8]);
    expect(hp(normalizePlayState({ ...played, damage: 1 }, lower), lower)).toEqual([8, 8]);
    expect(isDying(normalizePlayState({ ...played, damage: 19 }, lower), lower)).toBe(true);
  });

  it('adds what a higher maximum gives', () => {
    expect(hp(normalizePlayState(played, on(6, { maxHp: 25 })), on(6, { maxHp: 25 }))).toEqual([10, 25]);
  });

  it('never leaves more spent than there is, and changes nothing twice', () => {
    const fitted = normalizePlayState(played, lower);
    expect(fitted).toMatchObject({ spentSlots: [2, 0, 0, 0, 0, 0, 0, 0, 0], spentPact: 1, spentUses: { rages: 2 } });
    expect(normalizePlayState(fitted, lower)).toEqual(fitted);
    // Stored and opened again
    expect(openedPlayState(parsePlayState(JSON.parse(JSON.stringify(fitted)))!, lower)).toEqual(fitted);
  });

  it('shows what another device fitted before the sheet arrives here, and leaves it then', () => {
    const fitted = normalizePlayState(played, lower);
    const here = normalizePlayState(fitted, on(5));
    expect(hp(here, on(5))).toEqual([4, 8]);
    expect(here).toEqual(fitted);
    expect(hp(normalizePlayState(here, lower), lower)).toEqual([4, 8]);
  });

  it('changes nothing where nobody knows what the damage was counted on', () => {
    const { trackers: _on, ...unknown } = played;
    expect(normalizePlayState(unknown, lower).damage).toBe(8);
    expect(normalizePlayState({ ...unknown, damage: 3 }, lower).damage).toBe(3);
    // Pages that don't know the revision (DM roles, NPCs) leave the number alone
    expect(normalizePlayState(played, { ...limits, maxHp: 19 }).trackers).toEqual({ maxHp: 19, sheet: 5 });
  });

  it('keeps the damage when an item changes the maximum of the same sheet', () => {
    expect(hp(normalizePlayState(played, on(5, { maxHp: 17 })), on(5, { maxHp: 17 }))).toEqual([2, 17]);
  });

  it('never takes a number from another sheet for a newer one when the page opens', () => {
    const copy = on(1);
    expect(openedPlayState(played, copy)).toMatchObject({ damage: 15, trackers: { maxHp: 19, sheet: 1 } });
    expect(hp(openedPlayState(played, on(1, { maxHp: 8 })), on(1, { maxHp: 8 }))).toEqual([4, 8]);
  });
});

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

  it('keeps the optional Experience Points of a character outside a campaign', () => {
    expect(parsePlayState(emptyPlayState())).not.toHaveProperty('xp');
    expect(parsePlayState({ ...emptyPlayState(), xp: 2450 })?.xp).toBe(2450);
    expect(parsePlayState({ ...emptyPlayState(), xp: -1 })).toBeNull();
    expect(parsePlayState({ ...emptyPlayState(), xp: 1.5 })).toBeNull();
    const state = { ...emptyPlayState(), xp: 900 };
    expect(withoutOwnXp(state)).not.toHaveProperty('xp');
    expect(withoutOwnXp(emptyPlayState())).toEqual(emptyPlayState());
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

  it('sets the current hit points directly within 0 and the maximum', () => {
    expect(currentHp(setCurrentHp(emptyPlayState(), limits, 12), limits)).toBe(12);
    expect(currentHp(setCurrentHp(emptyPlayState(), limits, 99), limits)).toBe(20);
    const dying = applyDeathSave(applyDamage(emptyPlayState(), limits, 20), limits, 5);
    expect(dying.deathSaves.failures).toBe(1);
    const revived = setCurrentHp(dying, limits, 4);
    expect(isDying(revived, limits)).toBe(false);
    expect(revived.deathSaves).toEqual({ successes: 0, failures: 0 });
    expect(isDying(setCurrentHp(emptyPlayState(), limits, 0), limits)).toBe(true);
    const dead = applyDamage(emptyPlayState(), limits, 40);
    expect(setCurrentHp(dead, limits, 10)).toBe(dead);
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
  it('spends hit dice for at least 1 hit point each', () => {
    const hurt = applyDamage(emptyPlayState(), limits, 15);
    const result = spendHitDice(hurt, limits, 8, [4])!;
    expect(result.healed).toBe(6);
    expect(currentHp(result.state, limits)).toBe(11);
    expect(spendHitDice(hurt, { ...limits, conModifier: -3 }, 8, [1, 2])!.healed).toBe(2);
    const two = spendHitDice(hurt, limits, 8, [1, 3])!;
    expect(two.healed).toBe(8);
    expect(two.state.spentHitDice).toEqual({ '8': 2 });
    expect(spendHitDice(two.state, limits, 8, [1, 1])).toBeNull();
    expect(spendHitDice(two.state, limits, 8, [])).toBeNull();
    const all = spendHitDice(two.state, limits, 8, [1])!.state;
    expect(spendHitDice(all, limits, 8, [1])).toBeNull();
    expect(spendHitDice(all, limits, 10, [1])).toBeNull();
  });

  it('short rest restores pact slots, short uses all and short-one uses one', () => {
    let state = { ...emptyPlayState(), spentPact: 2, spentSlots: [2, 1, 0, 0, 0, 0, 0, 0, 0] };
    state = setSpentUses(state, limits, 'rages', 3);
    state = setSpentUses(state, limits, 'focus-points', 4);
    state = setSpentUses(state, limits, 'sorcery-points', 5);
    const rested = shortRest(state, limits);
    expect(rested.spentPact).toBe(0);
    expect(rested.spentSlots[0]).toBe(2);
    expect(rested.spentUses).toEqual({ rages: 2, 'sorcery-points': 5 });
  });

  it('long rest restores everything and ends temporary hit points', () => {
    let state = setTempHp(applyDamage(emptyPlayState(), limits, 12), 4);
    state = setSpentSlots(state, limits, 1, 3);
    state = setSpentUses(state, limits, 'sorcery-points', 5);
    state = spendHitDice(state, limits, 8, [2])!.state;
    const rested = longRest(state, limits);
    expect(currentHp(rested, limits)).toBe(20);
    expect(rested.tempHp).toBe(0);
    expect(rested.spentSlots.every((spent) => spent === 0)).toBe(true);
    expect(rested.spentUses).toEqual({});
    expect(rested.spentHitDice).toEqual({});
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
    const state = { ...setSpentSlots(emptyPlayState(), limits, 1, 2), inspiration: true };
    expect(parsePlayState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(parsePlayState({ ...state, extra: 1 })).toBeNull();
    expect(parsePlayState({ ...state, damage: -1 })).toBeNull();
    expect(parsePlayState({ ...state, spentSlots: [1] })).toBeNull();
    expect(parsePlayState({ ...state, spentHitDice: { '7': 1 } })).toBeNull();
  });

  it('drops the removed own trackers of older states', () => {
    const state = emptyPlayState();
    const legacy = { ...state, trackers: [{ id: 't-x', name: 'Luck', max: 3, used: 1, recharge: 'long' }] };
    expect(parsePlayState(legacy)).toEqual(state);
    // Only the two numbers as they are written today count; anything else is no number
    for (const trackers of [[], {}, { maxHp: 19 }, { maxHp: 19, sheet: -1 }, { maxHp: '19', sheet: 5 }, { maxHp: 19, sheet: 5, max: 3 }]) expect(parsePlayState({ ...state, trackers })).toEqual(state);
    expect(parsePlayState({ ...state, trackers: { maxHp: 19, sheet: 5 } })).toEqual({ ...state, trackers: { maxHp: 19, sheet: 5 } });
  });
});

describe('limits and attacks from SRD characters', () => {
  it('lists class uses with recharge and spell slots', () => {
    const barbarian = playLimits(sheetOf('goliath-barbarian'), srd, null);
    expect(barbarian.uses).toEqual([expect.objectContaining({ key: 'rages', max: 2, recharge: 'short-one' }), expect.objectContaining({ key: 'grant:goliath.giant-ancestry', max: 2, recharge: 'long' })]);
    expect(barbarian.slots.every((count) => count === 0)).toBe(true);
    const wizard = playLimits(sheetOf('elf-wizard'), srd, null);
    expect(wizard.slots[0]).toBe(2);
    // Magic Initiate: Find Familiar once per Long Rest without a spell slot
    expect(wizard.uses).toEqual([expect.objectContaining({ key: 'arcane-recovery', max: 1 }), expect.objectContaining({ key: 'free-find-familiar', max: 1, recharge: 'long' })]);
    const fighter = playLimits(sheetOf('human-fighter'), srd, null);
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

  it('marks the mastery only of weapons the character chose for Weapon Mastery', () => {
    const sheet = sheetOf('goliath-barbarian');
    const attacks = weaponAttacks(sheet, srd);
    for (const attack of attacks) {
      const weapon = attack.ref === UNARMED_STRIKE ? undefined : srd.get('item', attack.ref)?.data.weapon;
      expect(attack.mastery).toBe(sheet.weaponMasteries.includes(attack.ref) ? weapon?.mastery : undefined);
    }
    expect(attacks.some((attack) => attack.mastery)).toBe(true);
    const without = weaponAttacks({ ...sheet, weaponMasteries: [] }, srd);
    expect(without.every((attack) => attack.mastery === undefined)).toBe(true);
  });

  it('counts the attacks of the Attack action from Extra Attack (SRD 5.2.1)', () => {
    const feature = (key: string, source: 'class' | 'subclass' | 'species' | 'feat' = 'class') => ({ source, ref: 'srd:fighter', key, level: 5 });
    expect(attacksPerAction(sheetOf('human-fighter'))).toBe(1);
    expect(attacksPerAction({ features: [feature('extra-attack')] })).toBe(2);
    expect(attacksPerAction({ features: [feature('extra-attack'), feature('two-extra-attacks')] })).toBe(3);
    expect(attacksPerAction({ features: [feature('extra-attack'), feature('two-extra-attacks'), feature('three-extra-attacks')] })).toBe(4);
    // A Fighter 5 / Paladin 5 still attacks twice: Extra Attack doesn't add up
    expect(attacksPerAction({ features: [feature('extra-attack'), { ...feature('extra-attack'), ref: 'srd:paladin' }] })).toBe(2);
    expect(attacksPerAction({ features: [feature('extra-attack', 'feat')] })).toBe(1);
  });
});

describe('dice notation in the reader\'s language', () => {
  it('writes the language\'s die letter', () => {
    expect(localDice('2d6+1d4+3', { dieSymbol: 'W' })).toBe('2W6+1W4+3');
    expect(localDice('d20', { dieSymbol: 'd' })).toBe('d20');
  });
});

describe('correcting a death (S0, B1)', () => {
  const dead = () => {
    let state = applyDamage(emptyPlayState(), limits, 20);
    for (let i = 0; i < 3; i++) state = applyDeathSave(state, limits, 5);
    return state;
  };

  it('keeps the dead dead under healing and hit point edits, as the SRD says', () => {
    const state = dead();
    expect(isDead(state)).toBe(true);
    expect(heal(state, limits, 10)).toBe(state);
    expect(setCurrentHp(state, limits, 10)).toBe(state);
  });

  it('brings the character back with the chosen hit points and clear death saves', () => {
    const state = correctDeath(dead(), limits, 7);
    expect(isDead(state)).toBe(false);
    expect(isDying(state, limits)).toBe(false);
    expect(currentHp(state, limits)).toBe(7);
    expect(state.deathSaves).toEqual({ successes: 0, failures: 0 });
  });

  it('sets at least 1 and at most the maximum', () => {
    expect(currentHp(correctDeath(dead(), limits, 0), limits)).toBe(1);
    expect(currentHp(correctDeath(dead(), limits, 99), limits)).toBe(20);
  });

  it('lowers Exhaustion 6 only on request', () => {
    const exhausted = setExhaustion(emptyPlayState(), 6);
    expect(deadOfExhaustion(exhausted)).toBe(true);
    expect(isDead(correctDeath(exhausted, limits, 20))).toBe(true);
    const back = correctDeath(exhausted, limits, 20, true);
    expect(back.exhaustion).toBe(5);
    expect(isDead(back)).toBe(false);
  });

  it('keeps everything else, such as spent slots and conditions', () => {
    const state = { ...dead(), spentSlots: [1, 0, 0, 0, 0, 0, 0, 0, 0], conditions: ['prone' as const] };
    const back = correctDeath(state, limits, 5);
    expect(back.spentSlots).toEqual(state.spentSlots);
    expect(back.conditions).toEqual(['prone']);
  });
});
