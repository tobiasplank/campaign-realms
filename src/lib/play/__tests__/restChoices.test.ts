import { describe, expect, it } from 'vitest';
import { emptyPlayState, parsePlayState, resetRestChoices, setRestChoice } from '../state';

const bless = 'srd:spell:bless';
const bolt = 'srd:spell:guiding-bolt';

describe('rest choices in the play state', () => {
  it('stores, replaces and drops the picks of a slot', () => {
    const state = setRestChoice(emptyPlayState(), 'class.spells', [bless, bolt]);
    expect(state.restChoices).toEqual({ 'class.spells': [bless, bolt] });
    expect(setRestChoice(state, 'class.spells', [bolt]).restChoices).toEqual({ 'class.spells': [bolt] });
    expect(setRestChoice(state, 'class.spells', null)).not.toHaveProperty('restChoices');
    expect(resetRestChoices(state)).not.toHaveProperty('restChoices');
  });

  it('deduplicates picks and refuses malformed ids', () => {
    expect(setRestChoice(emptyPlayState(), 'class.spells', [bless, bless]).restChoices).toEqual({ 'class.spells': [bless] });
    const state = emptyPlayState();
    expect(setRestChoice(state, 'Class Spells', [bless])).toBe(state);
  });

  it('parses stored rest choices strictly', () => {
    const state = setRestChoice(emptyPlayState(), 'subclass.feature.circle-of-the-land-spells.spells', ['arid']);
    expect(parsePlayState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(parsePlayState({ ...emptyPlayState(), restChoices: {} })).toBeNull();
    expect(parsePlayState({ ...emptyPlayState(), restChoices: { 'class.spells': [] } })).toBeNull();
    expect(parsePlayState({ ...emptyPlayState(), restChoices: { 'class.spells': [bless, bless] } })).toBeNull();
    expect(parsePlayState({ ...emptyPlayState(), restChoices: { 'class.spells': 'bless' } })).toBeNull();
    const many = Object.fromEntries(Array.from({ length: 21 }, (_, index) => [`slot-${index}`, ['a']]));
    expect(parsePlayState({ ...emptyPlayState(), restChoices: many })).toBeNull();
  });
});
