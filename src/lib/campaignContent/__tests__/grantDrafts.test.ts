/** Editing homebrew grants in the content wizard (plan 20261215_plan_homebrew_mechanics_and_reserve.md, M3) */
import { describe, expect, it } from 'vitest';
import { blankGrant, EDITABLE_GRANTS, giftKey, grantPreview, grantProblem, isEditableGrant, traitChoiceProblem, usesKey, withActionKind } from '../grantDrafts';
import { blankSpeciesOption } from '../optionDrafts';
import { GRANT_ACTION_KINDS, validateContentData, type ActionGrant, type Grant } from '../../srd/schema';

const feat = (grants: Grant[]) => ({ repeatable: false, benefits: [{ key: 'gift', level: 1, name: { en: 'Test feat A' }, description: { en: 'Test.' }, grants }] });

describe('grant drafts', () => {
  it('offers only the grants the editor knows', () => {
    expect(isEditableGrant({ type: 'drawback', text: { en: 'x' } })).toBe(true);
    expect(isEditableGrant({ type: 'jack-of-all-trades' })).toBe(false);
  });

  it('turns an action into every other kind without leaving a value the kind does not know', () => {
    const uses: Grant = { type: 'uses', key: 'ember', name: { en: 'Ember' }, amount: 1, recharge: 'long' };
    const breath: ActionGrant = { type: 'action', name: { en: 'Ember Breath' }, cost: 'reaction', does: 'save', use: 'ember', spend: 2, dice: '1d8', higher: [{ level: 5, dice: '2d8' }], damageType: 'fire', save: { ability: 'dex', dc: 'con', half: true }, condition: 'prone' };
    for (const from of GRANT_ACTION_KINDS) {
      for (const to of GRANT_ACTION_KINDS) {
        const changed = [uses, withActionKind(withActionKind(breath, from), to)];
        expect(validateContentData('feat', feat(changed), ['en']), `${from} to ${to}`).toEqual([]);
        expect(grantProblem(changed, 'en')).toBeNull();
      }
    }
    expect(grantProblem([withActionKind({ ...breath, use: undefined, spend: undefined }, 'heal-pool')], 'en')).toBe('actionUse');
    expect(grantProblem([uses, { ...breath, dice: '8' }], 'en')).toBe('actionDice');
  });

  it('makes unique uses keys from names', () => {
    const grants: Grant[] = [{ type: 'uses', key: 'test-gift', name: { en: 'Test gift' }, amount: 1, recharge: 'long' }];
    expect(usesKey(grants, 'Test gift')).toBe('test-gift-2');
    expect(usesKey(grants, 'Test gift', 'test-gift')).toBe('test-gift');
    expect(usesKey([], '')).toBe('uses');
  });

  it('starts every type with a blank that needs only the DM words or picks', () => {
    for (const type of EDITABLE_GRANTS) {
      const grant = blankGrant(type, [], 'en');
      const problem = grantProblem([grant], 'en');
      if (type === 'uses') expect(problem).toBe('usesName');
      else if (type === 'action') expect(problem).toBe('actionName');
      else if (type === 'drawback') expect(problem).toBe('drawbackText');
      else if (type === 'save-dc') expect(problem).toBe('saveDcName');
      else if (type === 'extra-damage') expect(problem).toBe('damageName');
      else if (type === 'gift') expect(problem).toBe('giftName');
      else if (type === 'reroll') expect(problem).toBe('rerollName');
      else if (type === 'save-proficiency' || type === 'resistance' || type === 'ability-bonus') expect(problem).toBe('emptyList');
      else expect(problem).toBeNull();
    }
  });

  it('accepts what it lets through in the content parser', () => {
    const grants: Grant[] = [
      { type: 'uses', key: 'test-gift', name: { en: 'Test gift' }, amount: 'proficiency', recharge: 'long' },
      { type: 'temp-hit-points', amount: { ability: 'con' }, use: 'test-gift' },
      { type: 'roll-mode', mode: 'advantage', on: 'save', against: ['charmed'], at: { from: 3 } },
    ];
    expect(grantProblem(grants, 'en')).toBeNull();
    expect(validateContentData('feat', feat(grants))).toEqual([]);
  });

  it('finds temporary hit points whose uses are gone and reversed level ranges', () => {
    expect(grantProblem([{ type: 'temp-hit-points', amount: 2, use: 'gone' }], 'en')).toBe('useMissing');
    expect(validateContentData('feat', feat([{ type: 'temp-hit-points', amount: 2, use: 'gone' }])).length).toBeGreaterThan(0);
    expect(grantProblem([{ type: 'drawback', text: { en: 'x' }, at: { from: 6, to: 2 } }], 'en')).toBe('scope');
  });

  it('lets re-rolls spend uses of the same list', () => {
    const uses: Grant = { type: 'uses', key: 'test-luck', name: { en: 'Test luck' }, amount: 2, recharge: 'long' };
    const reroll = { ...blankGrant('reroll', [uses], 'en'), name: { en: 'Test re-roll' } } as Grant;
    expect(reroll).toMatchObject({ use: 'test-luck', whose: 'own' });
    expect(grantProblem([uses, reroll], 'en')).toBeNull();
    expect(grantProblem([reroll], 'en')).toBe('useMissing');
    expect(validateContentData('feat', feat([uses, reroll]))).toEqual([]);
  });

  it('gives gifts keys that never follow the name and needs something in them', () => {
    const first = blankGrant('gift', [], 'en');
    expect(first).toMatchObject({ type: 'gift', key: 'gift' });
    expect(giftKey([first])).toBe('gift-2');
    const named = { ...first, name: { en: 'Test purse' } } as Grant;
    expect(grantProblem([named], 'en')).toBe('giftEmpty');
    expect(grantProblem([{ ...named, items: [{ ref: '', quantity: 1 }] } as Grant], 'en')).toBe('giftItem');
    // An invented gift: coins, an SRD item and XP at every level from 2
    const full = { ...named, coins: { 'srd:gp': 10 }, items: [{ ref: 'rope', quantity: 1 }], xp: 50, each: true, at: { from: 2 } } as Grant;
    expect(grantProblem([full], 'en')).toBeNull();
    expect(validateContentData('feat', feat([full]))).toEqual([]);
  });

  it('checks trait options', () => {
    const option = (name: string) => ({ ...blankSpeciesOption(), name });
    expect(traitChoiceProblem(undefined, 'en')).toBeNull();
    expect(traitChoiceProblem({ options: [option('A'), option('B')], rest: false }, 'en')).toBeNull();
    expect(traitChoiceProblem({ options: [option('A')], rest: false }, 'en')).toBe('optionNames');
    expect(traitChoiceProblem({ options: [option('A'), option(' ')], rest: false }, 'en')).toBe('optionNames');
    const unnamed = { ...option('B'), grants: [blankGrant('save-dc', [], 'en')] };
    expect(traitChoiceProblem({ options: [option('A'), unnamed], rest: true }, 'en')).toBe('saveDcName');
  });

  it('checks the dice of extra damage', () => {
    const damage: Grant = { type: 'extra-damage', name: { en: 'Test smite' }, dice: '1d6', damageType: 'radiant' };
    expect(grantProblem([damage], 'en')).toBeNull();
    expect(grantProblem([{ ...damage, dice: '1' }], 'en')).toBe('dice');
    expect(grantProblem([{ ...damage, dice: '2w6' }], 'en')).toBe('dice');
  });
});

describe('preview by level', () => {
  // Invented "Test feat": uses by Proficiency Bonus, hit points per level from level 5, a gift at every level from 3
  const grants: Grant[] = [
    { type: 'uses', key: 'luck', name: { en: 'Test luck' }, amount: 'proficiency', recharge: 'long' },
    { type: 'hit-points', perLevel: 2, at: { from: 5 } },
    { type: 'temp-hit-points', amount: { ability: 'con', minimum: 2 }, rest: 'long' },
    { type: 'gift', key: 'purse', name: { en: 'Test purse' }, each: true, xp: 10, at: { from: 3, to: 4 } },
    { type: 'choice', key: 'pick', choose: 'skill', count: 1 },
  ];

  it('computes amounts and level ranges at the level', () => {
    const at1 = grantPreview(grants, 1);
    expect(at1.map((entry) => entry.active)).toEqual([true, false, true, false]);
    expect(at1[0].amount).toEqual({ value: 2 });
    expect(at1[2].amount).toEqual({ value: 0, ability: 'con', minimum: 2 });
    const at9 = grantPreview(grants, 9);
    expect(at9[0].amount).toEqual({ value: 4 });
    expect(at9[1].amount).toEqual({ value: 18 });
    expect(at9[3].active).toBe(false);
    expect(grantPreview(grants, 4)[3]).toMatchObject({ active: true, giftNow: true });
  });
});
