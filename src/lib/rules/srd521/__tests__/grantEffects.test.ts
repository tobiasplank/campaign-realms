/**
 * Homebrew grants (plan 20261215_plan_homebrew_mechanics_and_reserve.md,
 * phase M2). "Test feat A" is invented for these tests; its numbers are our
 * own, no published feat is rebuilt here.
 */
import { describe, expect, it } from 'vitest';
import { createRulesContent } from '../content.ts';
import { deriveCharacterSheet } from '../derive.ts';
import { amountOf, grantUseKey, rollModeApplies, withExtraSlots } from '../grantEffects.ts';
import { inScope } from '../choices.ts';
import { fighterBuild, loadSrdSources, ref } from './fixtures.ts';
import type { Grant } from '../../../srd/schema.ts';
import { validateContentData } from '../../../srd/schema.ts';
import { emptyPlayState, longRest, playLimits, shortRest, spendUseForTempHp } from '../../../play/state.ts';
import { combinedMode, rollAdjustment } from '../../../play/conditions.ts';

const name = { en: 'Test feat A' };

/** The SRD with the feat the test build picks replaced by a homebrew feat carrying `grants` */
function contentWith(grants: Grant[]) {
  const sources = loadSrdSources().map((source) =>
    source.kind === 'feat' && source.slug === 'alert'
      ? { ...source, name, data: { repeatable: false, benefits: [{ key: 'gift', level: 1, name, description: { en: 'Test benefit.' }, grants }] } }
      : source,
  );
  return createRulesContent(sources);
}

const sheetWith = (grants: Grant[], level = 1) => {
  const build = { ...fighterBuild(), level };
  return deriveCharacterSheet(build, contentWith(grants));
};

describe('amounts', () => {
  const context = { level: 5, proficiencyBonus: 3, scores: { str: 10, dex: 16, con: 12, int: 8, wis: 13, cha: 6 } };
  it('reads fixed values, the Proficiency Bonus, per-level values and ability modifiers', () => {
    expect(amountOf(4, context)).toBe(4);
    expect(amountOf('proficiency', context)).toBe(3);
    expect(amountOf({ perLevel: 2 }, context)).toBe(10);
    expect(amountOf({ ability: 'dex' }, context)).toBe(3);
    // Modifiers count at least the minimum (default 1)
    expect(amountOf({ ability: 'cha' }, context)).toBe(1);
    expect(amountOf({ ability: 'cha', minimum: 0 }, context)).toBe(0);
  });

  it('limits grants to character levels', () => {
    expect(inScope(undefined, 1)).toBe(true);
    expect(inScope({ from: 10 }, 9)).toBe(false);
    expect(inScope({ from: 10 }, 10)).toBe(true);
    expect(inScope({ to: 4 }, 5)).toBe(false);
  });
});

describe('parser', () => {
  const feat = (grants: unknown[]) => ({ repeatable: false, benefits: [{ key: 'gift', level: 1, name, description: name, grants }] });
  const ok = (grants: unknown[]) => validateContentData('feat', feat(grants));

  it('accepts every new grant with a level scope', () => {
    expect(
      ok([
        { type: 'hit-points', amount: 10, at: { from: 10 } },
        { type: 'uses', key: 'gift', name, amount: 'proficiency', recharge: 'long' },
        { type: 'roll-mode', mode: 'advantage', on: 'skill', skills: ['stealth'] },
        { type: 'roll-mode', mode: 'advantage', on: 'save', against: ['frightened'] },
        { type: 'roll-mode', mode: 'disadvantage', on: 'attack', at: { from: 1, to: 4 } },
        { type: 'save-proficiency', abilities: ['wis'] },
        { type: 'sense', sense: 'blindsight', range: 10 },
        { type: 'temp-hit-points', amount: { ability: 'con' }, rest: 'long' },
        { type: 'drawback', text: name },
      ]),
    ).toEqual([]);
  });

  it('reads the SRD hit point grant as before', () => {
    expect(ok([{ type: 'hit-points', perLevel: 1 }])).toEqual([]);
  });

  it.each([
    ['unknown key', { type: 'sense', sense: 'blindsight', range: 10, extra: 1 }],
    ['range off the grid', { type: 'sense', sense: 'blindsight', range: 12 }],
    ['unknown sense', { type: 'sense', sense: 'xray', range: 10 }],
    ['both hit point forms', { type: 'hit-points', perLevel: 1, amount: 3 }],
    ['no hit point form', { type: 'hit-points' }],
    ['bad amount', { type: 'uses', key: 'gift', name, amount: { perLevel: 1, extra: 2 }, recharge: 'long' }],
    ['bad recharge', { type: 'uses', key: 'gift', name, amount: 2, recharge: 'dawn' }],
    ['skill mode without skills', { type: 'roll-mode', mode: 'advantage', on: 'skill' }],
    ['save mode without target', { type: 'roll-mode', mode: 'advantage', on: 'save' }],
    ['skills on attacks', { type: 'roll-mode', mode: 'advantage', on: 'attack', skills: ['stealth'] }],
    ['scope from after to', { type: 'drawback', text: name, at: { from: 5, to: 2 } }],
    ['empty scope', { type: 'drawback', text: name, at: {} }],
    ['scope on a choice', { type: 'choice', key: 'x', choose: 'skill', count: 1, at: { from: 2 } }],
  ])('rejects %s', (_, grant) => {
    expect(ok([grant]).length).toBeGreaterThan(0);
  });
});

describe('sheet', () => {
  it('adds hit points once from a level on', () => {
    const before = sheetWith([{ type: 'hit-points', amount: 10, at: { from: 2 } }], 1);
    const plain = deriveCharacterSheet(fighterBuild(), contentWith([]));
    expect(before.hitPoints.max).toBe(plain.hitPoints.max);
    const after = sheetWith([{ type: 'hit-points', amount: 10, at: { from: 1 } }], 1);
    expect(after.hitPoints.max).toBe(plain.hitPoints.max + 10);
  });

  it('adds saving throw proficiencies, senses and drawbacks', () => {
    const sheet = sheetWith([
      { type: 'save-proficiency', abilities: ['wis'] },
      { type: 'sense', sense: 'tremorsense', range: 15 },
      { type: 'sense', sense: 'darkvision', range: 90 },
      { type: 'drawback', text: { en: 'Test drawback.' } },
    ]);
    expect(sheet.abilities.wis.saveProficient).toBe(true);
    expect(sheet.abilities.wis.save).toBe(sheet.abilities.wis.modifier + sheet.proficiencyBonus);
    expect(sheet.darkvision).toBe(90);
    expect(sheet.traits?.senses).toEqual({ tremorsense: 15 });
    expect(sheet.traits?.drawbacks).toEqual([{ en: 'Test drawback.' }]);
  });

  it('leaves the sheet without traits when no homebrew grant applies', () => {
    expect(deriveCharacterSheet(fighterBuild(), contentWith([])).traits).toBeUndefined();
  });

  it('turns uses into play resources that rests restore', () => {
    const content = contentWith([{ type: 'uses', key: 'gift', name, amount: 'proficiency', recharge: 'long' }]);
    const sheet = deriveCharacterSheet(fighterBuild(), content);
    const limits = playLimits(sheet, content, null);
    const key = grantUseKey(ref('feat', 'alert'), 'gift');
    expect(limits.uses.find((use) => use.key === key)).toEqual({ key, name, max: 2, recharge: 'long' });
    const spent = { ...emptyPlayState(), spentUses: { [key]: 2 } };
    expect(shortRest(spent, limits).spentUses[key]).toBe(2);
    expect(longRest(spent, limits).spentUses[key]).toBeUndefined();
  });

  it('gives temporary hit points after rests without stacking them', () => {
    const content = contentWith([
      { type: 'temp-hit-points', amount: 5, rest: 'long' },
      { type: 'temp-hit-points', amount: 3, rest: 'short' },
    ]);
    const limits = playLimits(deriveCharacterSheet(fighterBuild(), content), content, null);
    expect(longRest(emptyPlayState(), limits).tempHp).toBe(5);
    expect(shortRest(emptyPlayState(), limits).tempHp).toBe(3);
    expect(shortRest({ ...emptyPlayState(), tempHp: 4, tempMax: 4 }, limits).tempHp).toBe(4);
  });
});

describe('roll modes', () => {
  const stealth = { mode: 'advantage' as const, on: 'skill' as const, skills: ['stealth' as const] };
  it('apply to the rolls they name', () => {
    expect(rollModeApplies(stealth, 'skill', 'dex', 'stealth')).toBe(true);
    expect(rollModeApplies(stealth, 'skill', 'dex', 'acrobatics')).toBe(false);
    expect(rollModeApplies({ mode: 'advantage', on: 'save', abilities: ['wis'] }, 'save', 'wis')).toBe(true);
    // Saves against a condition depend on the cause: shown, not applied
    expect(rollModeApplies({ mode: 'advantage', on: 'save', against: ['frightened'] }, 'save', 'wis')).toBe(false);
    expect(rollModeApplies({ mode: 'disadvantage', on: 'attack' }, 'spell-attack')).toBe(true);
    expect(rollModeApplies({ mode: 'advantage', on: 'check' }, 'skill', 'dex', 'stealth')).toBe(true);
  });

  it('combine with conditions: Advantage and Disadvantage cancel', () => {
    const adjustment = rollAdjustment([], 0, 'skill', 'dex', [stealth], 'stealth');
    expect(combinedMode('normal', adjustment)).toBe('advantage');
    const poisoned = rollAdjustment([{ condition: 'poisoned', from: null }], 0, 'skill', 'dex', [stealth], 'stealth');
    expect(combinedMode('normal', poisoned)).toBe('normal');
  });
});

describe('temporary hit points on use', () => {
  it('spend one use and keep the higher temporary hit points', () => {
    const content = contentWith([
      { type: 'uses', key: 'gift', name, amount: 2, recharge: 'long' },
      { type: 'temp-hit-points', amount: 6, use: 'gift' },
    ]);
    const limits = playLimits(deriveCharacterSheet(fighterBuild(), content), content, null);
    const key = grantUseKey(ref('feat', 'alert'), 'gift');
    const once = spendUseForTempHp(emptyPlayState(), limits, key);
    expect(once?.tempHp).toBe(6);
    expect(once?.spentUses[key]).toBe(1);
    expect(spendUseForTempHp({ ...emptyPlayState(), tempHp: 6, tempMax: 6 }, limits, key)).toBeNull();
    expect(spendUseForTempHp({ ...emptyPlayState(), tempHp: 9, tempMax: 9 }, limits, key)).toBeNull();
    expect(spendUseForTempHp({ ...emptyPlayState(), tempHp: 2, tempMax: 5 }, limits, key)?.tempHp).toBe(6);
    const spent = { ...emptyPlayState(), spentUses: { [key]: 2 } };
    expect(spendUseForTempHp(spent, limits, key)).toBeNull();
  });
});

describe('extra damage and spell slots (M5)', () => {
  const smite = { type: 'extra-damage' as const, name: { en: 'Test smite' }, dice: '2d6', damageType: 'radiant' as const, oncePerTurn: true };

  it('parses both grants and rejects bad values', () => {
    const check = (grants: unknown[]) => validateContentData('feat', { repeatable: false, benefits: [{ key: 'gift', level: 1, name, description: name, grants }] });
    expect(check([smite, { type: 'spell-slots', level: 2, count: 1, at: { from: 3 } }])).toEqual([]);
    expect(check([{ ...smite, dice: '1' }])).not.toEqual([]);
    expect(check([{ ...smite, dice: '2d7' }])).not.toEqual([]);
    expect(check([{ ...smite, damageType: 'holy' }])).not.toEqual([]);
    expect(check([{ ...smite, bonus: 3 }])).not.toEqual([]);
    expect(check([{ type: 'spell-slots', level: 10, count: 1 }])).not.toEqual([]);
    expect(check([{ type: 'spell-slots', level: 1, count: 0 }])).not.toEqual([]);
  });

  it('lists extra damage and gives extra slots to characters without slots of their own', () => {
    const sheet = sheetWith([smite, { type: 'spell-slots', level: 2, count: 1 }, { type: 'spell-slots', level: 2, count: 1 }]);
    expect(sheet.traits?.extraDamage).toEqual([{ name: smite.name, dice: '2d6', damageType: 'radiant', oncePerTurn: true }]);
    expect(sheet.traits?.spellSlots).toEqual([0, 2]);
    // The Fighter has no Spellcasting: the slots stand alone in the play limits
    expect(playLimits(sheet, contentWith([]), null).slots.slice(0, 3)).toEqual([0, 2, 0]);
    expect(sheetWith([{ type: 'spell-slots', level: 2, count: 1, at: { from: 5 } }]).traits?.spellSlots ?? []).toEqual([]);
  });

  it('adds extra slots to the class slots', () => {
    expect(withExtraSlots([4, 3, 2], [0, 1])).toEqual([4, 4, 2]);
    expect(withExtraSlots([2], [0, 0, 1])).toEqual([2, 0, 1]);
  });
});

describe('re-rolls (M9)', () => {
  // "Test feat B": 2 re-rolls per Long Rest, invented
  const counter = { type: 'uses' as const, key: 'luck', name: { en: 'Test luck' }, amount: 2, recharge: 'long' as const };
  const reroll = { type: 'reroll' as const, name: { en: 'Test re-roll' }, rolls: ['attack', 'check', 'save'] as const, whose: 'own' as const, use: 'luck', keep: 'choose' as const };
  const check = (grants: unknown[]) => validateContentData('feat', { repeatable: false, benefits: [{ key: 'gift', level: 1, name, description: name, grants }] });

  it('parses re-rolls that spend uses of the same list and rejects the rest', () => {
    expect(check([counter, reroll])).toEqual([]);
    expect(check([counter, { ...reroll, whose: 'against', rolls: ['attack'] }])).toEqual([]);
    expect(check([reroll])).not.toEqual([]);
    expect(check([counter, { ...reroll, whose: 'against' }])).not.toEqual([]);
    expect(check([counter, { ...reroll, rolls: [] }])).not.toEqual([]);
    expect(check([counter, { ...reroll, keep: 'worse' }])).not.toEqual([]);
    expect(check([counter, { ...reroll, extra: 1 }])).not.toEqual([]);
  });

  it('lists the re-roll with the play state key of its uses', () => {
    const sheet = sheetWith([counter, reroll]);
    const key = sheet.traits?.uses[0]?.key;
    expect(sheet.traits?.uses[0]).toMatchObject({ max: 2, recharge: 'long' });
    expect(sheet.traits?.rerolls).toEqual([{ name: reroll.name, rolls: reroll.rolls, whose: 'own', use: key, keep: 'choose' }]);
  });
});
