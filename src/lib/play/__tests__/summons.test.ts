import { describe, expect, it } from 'vitest';
import { companionPlay, dismissSummon, emptyPlayState, keepCompanions, longRest, parsePlayState, renameSummoned, setCompanionPlay, summonCreature, type PlayLimits } from '../state';
import { addSummon, parseSummons, summonAllows, summonSpellOf } from '../summons';

const bat = 'srd:monster:bat';
const cat = 'srd:monster:cat';
const skeleton = 'srd:monster:skeleton';
const limits: PlayLimits = { maxHp: 10, conModifier: 0, slots: [2, 0, 0, 0, 0, 0, 0, 0, 0], pact: null, hitDice: [], uses: [], freeCasts: [] };

describe('summon spells', () => {
  it('knows Find Familiar and Animate Dead by their SRD reference', () => {
    expect(summonSpellOf('srd:spell:find-familiar')).toBe('find-familiar');
    expect(summonSpellOf('srd:spell:animate-dead')).toBe('animate-dead');
    expect(summonSpellOf('srd:spell:bless')).toBeNull();
    expect(summonSpellOf('campaign:abc@1')).toBeNull();
  });

  it('allows Beasts of Challenge Rating 0 as familiars and only Skeletons and Zombies for Animate Dead', () => {
    expect(summonAllows('find-familiar', { slug: 'cat', challengeRating: 0, creatureType: 'beast' })).toBe(true);
    expect(summonAllows('find-familiar', { slug: 'wolf', challengeRating: 0.25, creatureType: 'beast' })).toBe(false);
    expect(summonAllows('find-familiar', { slug: 'imp', challengeRating: 0, creatureType: 'fiend' })).toBe(false);
    expect(summonAllows('animate-dead', { slug: 'zombie', challengeRating: 0.25, creatureType: 'undead' })).toBe(true);
    expect(summonAllows('animate-dead', { slug: 'ghoul', challengeRating: 1, creatureType: 'undead' })).toBe(false);
  });
});

describe('summon list', () => {
  it('replaces the familiar instead of adding a second one, keeping its id', () => {
    const one = addSummon([], 'find-familiar', bat, 'Flit', 'f1');
    const two = addSummon(one, 'find-familiar', cat, 'Whisker', 'f2');
    expect(two).toEqual([{ id: 'f1', creature: cat, name: 'Whisker', spell: 'find-familiar' }]);
  });

  it('adds several undead and refuses creatures the spell does not allow', () => {
    let list = addSummon([], 'animate-dead', skeleton, 'Rattle', 'a1');
    list = addSummon(list, 'animate-dead', skeleton, 'Clatter', 'a2');
    expect(list).toHaveLength(2);
    expect(addSummon(list, 'animate-dead', bat, 'Nope', 'a3')).toHaveLength(2);
  });

  it('parses strictly', () => {
    expect(parseSummons([{ id: 'f1', creature: bat, name: 'Flit', spell: 'find-familiar' }])).toHaveLength(1);
    expect(parseSummons([])).toBeNull();
    expect(parseSummons([{ id: 'f1', creature: bat, name: 'Flit', spell: 'find-steed' }])).toBeNull();
    expect(parseSummons([{ id: 'f1', creature: bat, name: 'Flit', spell: 'find-familiar', extra: 1 }])).toBeNull();
    expect(
      parseSummons([
        { id: 'f1', creature: bat, name: 'Flit', spell: 'find-familiar' },
        { id: 'f2', creature: cat, name: 'Tom', spell: 'find-familiar' },
      ]),
    ).toBeNull();
  });
});

describe('summons in the play state', () => {
  it('stores, renames and dismisses a summon with its play state', () => {
    let state = summonCreature(emptyPlayState(), 'find-familiar', bat, 'Flit', 'f1');
    state = setCompanionPlay(state, 'f1', { damage: 1, tempHp: 0, tempMax: 0, notes: 'Scout' });
    state = renameSummoned(state, 'f1', 'Flicker');
    expect(state.summons?.[0].name).toBe('Flicker');
    const parsed = parsePlayState(JSON.parse(JSON.stringify(state)));
    expect(parsed?.summons).toEqual(state.summons);
    expect(parsed?.companions?.f1.damage).toBe(1);
    const gone = dismissSummon(state, 'f1');
    expect(gone.summons).toBeUndefined();
    expect(gone.companions).toBeUndefined();
  });

  it('brings a replaced familiar back at full hit points and keeps its notes', () => {
    let state = summonCreature(emptyPlayState(), 'find-familiar', bat, 'Flit', 'f1');
    state = setCompanionPlay(state, 'f1', { damage: 1, tempHp: 0, tempMax: 0, conditions: ['prone'], notes: 'Scout' });
    state = summonCreature(state, 'find-familiar', cat, 'Flit', 'f9');
    expect(state.summons).toEqual([{ id: 'f1', creature: cat, name: 'Flit', spell: 'find-familiar' }]);
    expect(companionPlay(state, 'f1')).toEqual({ damage: 0, tempHp: 0, tempMax: 0, notes: 'Scout' });
  });

  it('keeps the play state of summons when companions leave the sheet and through a long rest', () => {
    let state = summonCreature(emptyPlayState(), 'animate-dead', skeleton, 'Rattle', 'a1');
    state = setCompanionPlay(state, 'a1', { damage: 3, tempHp: 0, tempMax: 0 });
    state = setCompanionPlay(state, 'gone', { damage: 2, tempHp: 0, tempMax: 0 });
    const kept = keepCompanions(state, []);
    expect(Object.keys(kept.companions ?? {})).toEqual(['a1']);
    const rested = longRest(kept, limits);
    expect(rested.summons).toHaveLength(1);
    expect(rested.companions).toBeUndefined();
  });
});
