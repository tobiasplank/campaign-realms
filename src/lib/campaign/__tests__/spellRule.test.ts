// The rule "change spells only after a rest" in module_settings
import { describe, expect, it } from 'vitest';
import { spellsOnlyAfterRest, withSpellsAfterRest } from '../spellRule';

describe('spells only after a rest', () => {
  it('is off without the key and for anything unexpected', () => {
    for (const settings of [null, undefined, {}, [], 'after-rest', { spellChanges: true }, { spellChanges: 'never' }]) expect(spellsOnlyAfterRest(settings)).toBe(false);
    expect(spellsOnlyAfterRest({ spellChanges: 'after-rest' })).toBe(true);
  });

  it('switches on and off and keeps the other settings', () => {
    const settings = { units: 'metric', journal: { authors: 'all' } };
    const on = withSpellsAfterRest(settings, true);
    expect(on).toEqual({ ...settings, spellChanges: 'after-rest' });
    expect(spellsOnlyAfterRest(on)).toBe(true);
    expect(withSpellsAfterRest(on, false)).toEqual(settings);
    expect(withSpellsAfterRest(null, true)).toEqual({ spellChanges: 'after-rest' });
  });
});
