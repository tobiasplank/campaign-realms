import { describe, expect, it } from 'vitest';
import { applyPlayPatch, playPatch } from '../requests';
import { closeRestWindow, emptyPlayState, openRestWindow, parsePlayState, resetRestChoices, setRestChoice } from '../state';

const bless = 'srd:spell:bless';
const bolt = 'srd:spell:guiding-bolt';

describe('rest choices in the play state', () => {
  it('stores, replaces and drops the picks of a slot', () => {
    const state = setRestChoice(emptyPlayState(), 'class.spells', [bless, bolt]);
    expect(state.restChoices).toEqual({ 'class.spells': [bless, bolt] });
    expect(setRestChoice(state, 'class.spells', [bolt]).restChoices).toEqual({ 'class.spells': [bolt] });
    expect(setRestChoice(state, 'class.spells', null)).not.toHaveProperty('restChoices');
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

describe('choices that wait after a rest', () => {
  const read = (state: unknown) => parsePlayState(JSON.parse(JSON.stringify(state)));

  it('keep the picks at the rest until the player has answered, also after loading again', () => {
    const rested = openRestWindow(setRestChoice(emptyPlayState(), 'class.spells', [bless]), 'long');
    const changed = setRestChoice(rested, 'class.spells', [bolt]);
    expect(read(changed)?.restWindow).toEqual({ rest: 'long', before: { 'class.spells': [bless] } });
    expect(closeRestWindow(changed)).not.toHaveProperty('restWindow');
    expect(closeRestWindow(changed).restChoices).toEqual({ 'class.spells': [bolt] });
  });

  it('stay those of a Long Rest when a Short Rest follows, and start over with the next Long Rest', () => {
    const long = openRestWindow(emptyPlayState(), 'long');
    expect(openRestWindow(long, 'short')).toBe(long);
    expect(openRestWindow(setRestChoice(long, 'class.spells', [bolt]), 'long').restWindow).toEqual({ rest: 'long', before: { 'class.spells': [bolt] } });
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
    const earlier = setRestChoice(setRestChoice(emptyPlayState(), 'class.spells', ['srd:spell:a', 'srd:spell:b']), 'class.feature.weapon-mastery.weapons', ['srd:item:mace']);
    const changed = setRestChoice(earlier, 'class.spells', ['srd:spell:a', 'srd:spell:c']);
    expect(resetRestChoices(changed, [['class.spells', ['srd:spell:a', 'srd:spell:b']]])).toEqual(earlier);
    expect(resetRestChoices(changed, [['class.spells', null]]).restChoices).toEqual({ 'class.feature.weapon-mastery.weapons': ['srd:item:mace'] });
  });
});
