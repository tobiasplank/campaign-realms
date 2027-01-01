import { describe, expect, it } from 'vitest';
import { applyPlayPatch, playPatch } from '../requests';
import { closeRestWindow, emptyPlayState, openRestWindow, parsePlayState, resetRestChoices, setRestChoice } from '../state';

const bless = 'srd:spell:bless';
const bolt = 'srd:spell:guiding-bolt';
/** What the sheet said when the choice was made */
const base = { picks: [bless], sheet: 3 };

describe('rest choices in the play state', () => {
  it('stores, replaces and drops the picks of a slot', () => {
    const state = setRestChoice(emptyPlayState(), 'class.spells', [bless, bolt], base);
    expect(state.restChoices).toEqual({ 'class.spells': [bless, bolt] });
    expect(setRestChoice(state, 'class.spells', [bolt], base).restChoices).toEqual({ 'class.spells': [bolt] });
    expect(setRestChoice(state, 'class.spells', null, base)).not.toHaveProperty('restChoices');
  });

  it('deduplicates picks and refuses malformed ids', () => {
    expect(setRestChoice(emptyPlayState(), 'class.spells', [bless, bless], base).restChoices).toEqual({ 'class.spells': [bless] });
    const state = emptyPlayState();
    expect(setRestChoice(state, 'Class Spells', [bless], base)).toBe(state);
  });

  it('parses stored rest choices strictly', () => {
    const state = setRestChoice(emptyPlayState(), 'subclass.feature.circle-of-the-land-spells.spells', ['arid'], base);
    expect(parsePlayState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(parsePlayState({ ...emptyPlayState(), restChoices: {} })).toBeNull();
    expect(parsePlayState({ ...emptyPlayState(), restChoices: { 'class.spells': [] } })).toBeNull();
    expect(parsePlayState({ ...emptyPlayState(), restChoices: { 'class.spells': [bless, bless] } })).toBeNull();
    expect(parsePlayState({ ...emptyPlayState(), restChoices: { 'class.spells': 'bless' } })).toBeNull();
    const many = Object.fromEntries(Array.from({ length: 21 }, (_, index) => [`slot-${index}`, ['a']]));
    expect(parsePlayState({ ...emptyPlayState(), restChoices: many })).toBeNull();
  });
});

describe('choices that wait after a rest', () => {
  const read = (state: unknown) => parsePlayState(JSON.parse(JSON.stringify(state)));

  it('keep the picks at the rest until the player has answered, also after loading again', () => {
    const rested = openRestWindow(setRestChoice(emptyPlayState(), 'class.spells', [bless], base), 'long');
    const changed = setRestChoice(rested, 'class.spells', [bolt], base);
    expect(read(changed)?.restWindow).toEqual({ rest: 'long', before: { 'class.spells': [bless] }, base: { 'class.spells': base } });
    expect(closeRestWindow(changed)).not.toHaveProperty('restWindow');
    expect(closeRestWindow(changed).restChoices).toEqual({ 'class.spells': [bolt] });
  });

  it('stay those of a Long Rest when a Short Rest follows, and start over with the next Long Rest', () => {
    const long = openRestWindow(emptyPlayState(), 'long');
    expect(openRestWindow(long, 'short')).toBe(long);
    expect(openRestWindow(setRestChoice(long, 'class.spells', [bolt], base), 'long').restWindow).toEqual({ rest: 'long', before: { 'class.spells': [bolt] }, base: { 'class.spells': base } });
    expect(openRestWindow(openRestWindow(emptyPlayState(), 'short'), 'long').restWindow).toEqual({ rest: 'long' });
  });

  it('reach the player when a DM role starts the rest', () => {
    const { patch, merge } = playPatch(emptyPlayState(), openRestWindow(emptyPlayState(), 'long'));
    expect(applyPlayPatch(emptyPlayState(), patch, merge)?.restWindow).toEqual({ rest: 'long' });
  });

  it('are parsed strictly', () => {
    for (const restWindow of [null, 'long', {}, { rest: 'day' }, { rest: 'long', until: 1 }, { rest: 'long', before: {} }]) expect(read({ ...emptyPlayState(), restWindow })).toBeNull();
  });
});

describe('taking back the choices of a rest', () => {
  it('goes back to before this rest and leaves the slots it did not offer alone', () => {
    const earlier = setRestChoice(setRestChoice(emptyPlayState(), 'class.spells', ['srd:spell:a', 'srd:spell:b'], base), 'class.feature.weapon-mastery.weapons', ['srd:item:mace'], base);
    const changed = setRestChoice(earlier, 'class.spells', ['srd:spell:a', 'srd:spell:c'], base);
    expect(resetRestChoices(changed, [['class.spells', ['srd:spell:a', 'srd:spell:b'], base]])).toEqual(earlier);
    expect(resetRestChoices(changed, [['class.spells', null, base]]).restChoices).toEqual({ 'class.feature.weapon-mastery.weapons': ['srd:item:mace'] });
  });
});
