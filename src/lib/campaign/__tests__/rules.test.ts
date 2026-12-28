import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHARACTER_RULES,
  fitPlayerAdvancement,
  hasJoined,
  parseCharacterRules,
  parseCharacterRulesInput,
  playerAdvancementsFor,
  toCheckOptions,
  toRulesOptions,
  wizardRulesOptions,
} from '../rules';

describe('campaign character rules', () => {
  const stored = { abilityMethods: ['point-buy', 'standard-array'], maxStartingLevel: 5, homebrew: false };

  it('reads rules stored before multiclassing with multiclass off', () => {
    expect(parseCharacterRulesInput(stored)).toEqual({
      abilityMethods: ['standard-array', 'point-buy'],
      maxStartingLevel: 5,
      homebrew: false,
      multiclass: false,
      advancement: 'milestone',
      playerAdvancement: 'none',
      freeTextItems: 'everyone',
      itemRequests: true,
    });
    expect(DEFAULT_CHARACTER_RULES.multiclass).toBe(false);
  });

  it('lets everyone write text items unless the rules keep them to DM roles', () => {
    expect(parseCharacterRulesInput({ ...stored, freeTextItems: 'dm' })?.freeTextItems).toBe('dm');
    expect(parseCharacterRulesInput({ ...stored, freeTextItems: 'players' })).toBeNull();
    expect(parseCharacterRulesInput({ ...stored, itemRequests: false })?.itemRequests).toBe(false);
    expect(parseCharacterRulesInput({ ...stored, itemRequests: 'no' })).toBeNull();
  });

  it('rejects rule sets with unknown keys instead of dropping them', () => {
    expect(parseCharacterRulesInput({ ...stored, abilityMethod: ['manual'] })).toBeNull();
    expect(parseCharacterRulesInput({ ...stored, maxStartingLevel: 5.5 })).toBeNull();
  });

  it('accepts a boolean multiclass option and rejects other values', () => {
    expect(parseCharacterRulesInput({ ...stored, multiclass: true })?.multiclass).toBe(true);
    expect(parseCharacterRulesInput({ ...stored, multiclass: 'yes' })).toBeNull();
    expect(parseCharacterRules({ ...stored, multiclass: 1 })).toEqual(DEFAULT_CHARACTER_RULES);
  });

  it('reads the kind of advancement and the freedoms of players', () => {
    expect(parseCharacterRulesInput({ ...stored, advancement: 'xp', playerAdvancement: 'trusted' })).toMatchObject({ advancement: 'xp', playerAdvancement: 'trusted' });
    expect(parseCharacterRulesInput({ ...stored, advancement: 'milestone', playerAdvancement: 'propose' })).toMatchObject({ advancement: 'milestone', playerAdvancement: 'propose' });
    expect(parseCharacterRulesInput({ ...stored, advancement: 'free' })).toMatchObject({ advancement: 'free', playerAdvancement: 'none' });
    // Trusted XP only with XP; no freedoms with free advancement
    expect(parseCharacterRulesInput({ ...stored, advancement: 'milestone', playerAdvancement: 'trusted' })).toBeNull();
    expect(parseCharacterRulesInput({ ...stored, playerAdvancement: 'trusted' })).toBeNull();
    expect(parseCharacterRulesInput({ ...stored, advancement: 'free', playerAdvancement: 'propose' })).toBeNull();
    expect(parseCharacterRulesInput({ ...stored, advancement: 'fast' })).toBeNull();
    expect(DEFAULT_CHARACTER_RULES).toMatchObject({ advancement: 'milestone', playerAdvancement: 'none' });
  });

  it('fits the freedoms of players to the kind of advancement', () => {
    expect(playerAdvancementsFor('xp')).toEqual(['none', 'propose', 'trusted']);
    expect(playerAdvancementsFor('milestone')).toEqual(['none', 'propose']);
    expect(playerAdvancementsFor('free')).toEqual([]);
    expect(fitPlayerAdvancement('milestone', 'trusted')).toBe('none');
    expect(fitPlayerAdvancement('xp', 'trusted')).toBe('trusted');
    expect(fitPlayerAdvancement('free', 'propose')).toBe('none');
  });

  it('passes the option to the rules engine', () => {
    const rules = parseCharacterRules({ ...stored, multiclass: true });
    expect(toRulesOptions(rules).multiclass).toBe(true);
    expect(wizardRulesOptions(rules).multiclass).toBe(true);
    expect(toRulesOptions(DEFAULT_CHARACTER_RULES).multiclass).toBe(false);
  });
  it('counts characters as joined after an approval, and those of DM roles always', () => {
    const kinds = [null, 'pending', 'approved', 'changed', 'unread'] as const;
    expect(kinds.map((kind) => hasJoined(false, kind))).toEqual([false, false, true, true, true]);
    expect(hasJoined(true, 'pending')).toBe(true);
    expect(hasJoined(true, null)).toBe(true);
  });

  it('holds a character to the starting level only until its first approval', () => {
    const rules = parseCharacterRules({ ...stored, maxStartingLevel: 1 });
    expect(toCheckOptions(rules, false)).toEqual(toRulesOptions(rules));
    expect(toCheckOptions(rules, true).maxStartingLevel).toBeUndefined();
    expect(toCheckOptions(rules, true).abilityMethods).toEqual(rules.abilityMethods);
  });
});
