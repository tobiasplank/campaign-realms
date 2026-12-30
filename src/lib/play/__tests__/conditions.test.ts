import { describe, expect, it } from 'vitest';
import { activeConditions, combinedMode, countingConditions, rollAdjustment, speedWithConditions } from '../conditions';
import { emptyPlayState, isDead, longRest, parsePlayState, setCondition, setExhaustion, setPlayNotes, setTurnNote, TURN_NOTE_MAX, type PlayLimits } from '../state';

const limits: PlayLimits = { maxHp: 10, conModifier: 0, slots: [], pact: null, hitDice: [{ die: 8, count: 1 }], uses: [], freeCasts: [] };
const names = (list: ReturnType<typeof activeConditions>) => list.map((entry) => `${entry.condition}:${entry.from ?? '-'}`);

describe('active conditions', () => {
  it('names the conditions that change own rolls, once and by what brought them', () => {
    expect(countingConditions(activeConditions(['poisoned', 'charmed'], 0, false), 0)).toEqual([{ effect: 'disadvantage', conditions: ['poisoned'] }]);
    expect(countingConditions(activeConditions([], 2, true), 2)).toEqual([
      { effect: 'disadvantage', conditions: ['unconscious'] },
      { effect: 'autoFail', conditions: ['unconscious'] },
      { effect: 'penalty', conditions: ['exhaustion'] },
    ]);
    expect(countingConditions([], 0)).toEqual([]);
  });

  it('adds the conditions a condition includes and Unconscious at 0 hit points', () => {
    expect(names(activeConditions(['stunned'], 0, false))).toEqual(['stunned:-', 'incapacitated:stunned']);
    expect(names(activeConditions([], 0, true))).toEqual(['unconscious:zero-hp', 'incapacitated:unconscious', 'prone:unconscious']);
    expect(names(activeConditions(['prone', 'unconscious'], 2, false))).toEqual(['prone:-', 'unconscious:-', 'incapacitated:unconscious', 'exhaustion:-']);
  });

  it('reduces Speed by Exhaustion and sets it to 0 for the conditions that do', () => {
    expect(speedWithConditions(30, activeConditions([], 2, false), 2)).toBe(20);
    expect(speedWithConditions(30, activeConditions(['grappled'], 0, false), 0)).toBe(0);
    expect(speedWithConditions(10, activeConditions([], 5, false), 5)).toBe(0);
  });
});

describe('roll adjustments', () => {
  it('takes 2 per Exhaustion level from every D20 Test, not from damage', () => {
    const active = activeConditions([], 3, false);
    expect(rollAdjustment(active, 3, 'skill').modifier).toBe(-6);
    expect(rollAdjustment(active, 3, 'death-save').modifier).toBe(-6);
    expect(rollAdjustment(active, 3, 'damage').modifier).toBe(0);
  });

  it('applies the conditions that always affect the own rolls', () => {
    const poisoned = activeConditions(['poisoned'], 0, false);
    expect(rollAdjustment(poisoned, 0, 'attack').disadvantage).toEqual(['poisoned']);
    expect(rollAdjustment(poisoned, 0, 'skill').disadvantage).toEqual(['poisoned']);
    expect(rollAdjustment(poisoned, 0, 'save', 'con').disadvantage).toEqual([]);
    const restrained = activeConditions(['restrained'], 0, false);
    expect(rollAdjustment(restrained, 0, 'save', 'dex').disadvantage).toEqual(['restrained']);
    expect(rollAdjustment(restrained, 0, 'save', 'wis').disadvantage).toEqual([]);
    expect(rollAdjustment(activeConditions(['invisible'], 0, false), 0, 'initiative').advantage).toEqual(['invisible']);
    expect(rollAdjustment(activeConditions(['stunned'], 0, false), 0, 'initiative').disadvantage).toEqual(['incapacitated']);
  });

  it('fails Strength and Dexterity saves automatically while paralyzed, stunned or unconscious', () => {
    expect(rollAdjustment(activeConditions(['paralyzed'], 0, false), 0, 'save', 'str').autoFail).toEqual(['paralyzed']);
    expect(rollAdjustment(activeConditions([], 0, true), 0, 'save', 'dex').autoFail).toEqual(['unconscious']);
    expect(rollAdjustment(activeConditions(['stunned'], 0, false), 0, 'save', 'wis').autoFail).toEqual([]);
  });

  it('cancels Advantage and Disadvantage as the SRD does', () => {
    const poisoned = rollAdjustment(activeConditions(['poisoned'], 0, false), 0, 'attack');
    expect(combinedMode('normal', poisoned)).toBe('disadvantage');
    expect(combinedMode('advantage', poisoned)).toBe('normal');
    expect(combinedMode('disadvantage', poisoned)).toBe('disadvantage');
    const both = rollAdjustment(activeConditions(['invisible', 'blinded'], 0, false), 0, 'attack');
    expect(combinedMode('normal', both)).toBe('normal');
  });
});

describe('play state with conditions', () => {
  it('stores conditions in SRD order and drops empty fields', () => {
    let state = setCondition(emptyPlayState(), 'prone', true);
    state = setCondition(state, 'blinded', true);
    expect(state.conditions).toEqual(['blinded', 'prone']);
    state = setCondition(setCondition(state, 'blinded', false), 'prone', false);
    expect('conditions' in state).toBe(false);
  });

  it('keeps Exhaustion within 0..6; level 6 is death and a Long Rest removes one level', () => {
    const tired = setExhaustion(emptyPlayState(), 2);
    expect(longRest(tired, limits).exhaustion).toBe(1);
    expect('exhaustion' in longRest(longRest(tired, limits), limits)).toBe(false);
    expect(setExhaustion(emptyPlayState(), 9).exhaustion).toBe(6);
    expect(isDead(setExhaustion(emptyPlayState(), 6))).toBe(true);
  });

  it('keeps play notes and drops blank ones', () => {
    expect(setPlayNotes(emptyPlayState(), 'Ask about the map').notes).toBe('Ask about the map');
    expect('notes' in setPlayNotes(emptyPlayState(), '   ')).toBe(false);
  });

  it('parses the new fields strictly', () => {
    const stored = { ...setPlayNotes(setExhaustion(setCondition(emptyPlayState(), 'poisoned', true), 1), 'Owes 5 gp') };
    expect(parsePlayState(JSON.parse(JSON.stringify(stored)))).toEqual(stored);
    expect(parsePlayState({ ...stored, conditions: ['exhaustion'] })).toBeNull();
    expect(parsePlayState({ ...stored, conditions: ['poisoned', 'poisoned'] })).toBeNull();
    expect(parsePlayState({ ...stored, conditions: [] })).toBeNull();
    expect(parsePlayState({ ...stored, exhaustion: 7 })).toBeNull();
    expect(parsePlayState({ ...stored, exhaustion: 0 })).toBeNull();
    expect(parsePlayState({ ...stored, notes: 5 })).toBeNull();
  });

  it('keeps a note for the next turn, clears it and reads older states without it', () => {
    const planned = setTurnNote(emptyPlayState(), '  Shove the goblin off the bridge  ');
    expect(planned.turnNote).toBe('Shove the goblin off the bridge');
    expect(parsePlayState(JSON.parse(JSON.stringify(planned)))).toEqual(planned);
    expect('turnNote' in setTurnNote(planned, '   ')).toBe(false);
    expect(setTurnNote(emptyPlayState(), 'x'.repeat(TURN_NOTE_MAX + 50)).turnNote).toHaveLength(TURN_NOTE_MAX);
    expect(parsePlayState(JSON.parse(JSON.stringify(emptyPlayState())))).toEqual(emptyPlayState());
    expect(parsePlayState({ ...planned, turnNote: '' })).toBeNull();
    expect(parsePlayState({ ...planned, turnNote: 'x'.repeat(TURN_NOTE_MAX + 1) })).toBeNull();
    expect(parsePlayState({ ...planned, turnNote: 3 })).toBeNull();
  });
});
