import { describe, expect, it } from 'vitest';
import { DEFAULT_CHARACTER_RULES, parseCharacterRules, parseCharacterRulesInput, toRulesOptions, wizardRulesOptions } from '../rules';

describe('campaign character rules', () => {
  const stored = { abilityMethods: ['point-buy', 'standard-array'], maxStartingLevel: 5, homebrew: false };

  it('reads rules stored before multiclassing with multiclass off', () => {
    expect(parseCharacterRulesInput(stored)).toEqual({ abilityMethods: ['standard-array', 'point-buy'], maxStartingLevel: 5, homebrew: false, multiclass: false });
    expect(DEFAULT_CHARACTER_RULES.multiclass).toBe(false);
  });

  it('accepts a boolean multiclass option and rejects other values', () => {
    expect(parseCharacterRulesInput({ ...stored, multiclass: true })?.multiclass).toBe(true);
    expect(parseCharacterRulesInput({ ...stored, multiclass: 'yes' })).toBeNull();
    expect(parseCharacterRules({ ...stored, multiclass: 1 })).toEqual(DEFAULT_CHARACTER_RULES);
  });

  it('passes the option to the rules engine', () => {
    const rules = parseCharacterRules({ ...stored, multiclass: true });
    expect(toRulesOptions(rules).multiclass).toBe(true);
    expect(wizardRulesOptions(rules).multiclass).toBe(true);
    expect(toRulesOptions(DEFAULT_CHARACTER_RULES).multiclass).toBe(false);
  });
});
