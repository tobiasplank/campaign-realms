/** Two devices changed the same sheet: what goes together, and what the member has to decide */
import { describe, expect, it } from 'vitest';
import { rebasePlayState, samePlayState } from '../rebase';
import { emptyPlayState, type CharacterPlayState } from '../state';

const FIGHT = '0190a000-0000-7000-8000-0000000000e1';
const base: CharacterPlayState = { ...emptyPlayState(), damage: 10, spentSlots: [1, 0, 0, 0, 0, 0, 0, 0, 0], spentUses: { rages: 1 } };
const from = (change: Partial<CharacterPlayState>): CharacterPlayState => ({ ...base, ...change });
const rebase = (mine: Partial<CharacterPlayState>, theirs: Partial<CharacterPlayState>) => rebasePlayState(base, from(mine), from(theirs));

describe('rebasePlayState', () => {
  it('puts changes of different fields together', () => {
    expect(rebase({ inspiration: true, notes: 'Ask the smith' }, { conditions: ['prone'], tempHp: 4, tempMax: 4 })).toEqual(from({ inspiration: true, notes: 'Ask the smith', conditions: ['prone'], tempHp: 4, tempMax: 4 }));
  });

  it('keeps the other state when nothing changed here, and takes a removed field out', () => {
    expect(rebase({}, { damage: 3 })).toEqual(from({ damage: 3 }));
    const noted = from({ notes: 'old' });
    expect(rebasePlayState(noted, base, { ...noted, inspiration: true })).toEqual(from({ inspiration: true }));
  });

  it('adds up damage and healing, never below no damage', () => {
    expect(rebase({ damage: 14 }, { damage: 7 })?.damage).toBe(11);
    expect(rebase({ damage: 2 }, { damage: 5 })?.damage).toBe(0);
  });

  it('counts the damage of a fight once when both devices booked it', () => {
    const booked = { damage: 14, encounter: { id: FIGHT, seq: 7 } };
    expect(rebase(booked, booked)).toEqual(from(booked));
    expect(rebase({ ...booked, inspiration: true }, booked)).toEqual(from({ ...booked, inspiration: true }));
  });

  it('adds what was changed by hand to what a fight booked, on either side', () => {
    const booked = { damage: 14, encounter: { id: FIGHT, seq: 7 } };
    expect(rebase({ damage: 8 }, booked)).toEqual(from({ damage: 12, encounter: { id: FIGHT, seq: 7 } }));
    expect(rebase(booked, { damage: 8 })).toEqual(from({ damage: 12, encounter: { id: FIGHT, seq: 7 } }));
  });

  it('never adds up a change of a DM role that both devices may have applied', () => {
    // Both set the damage to 14, then the other device healed 3
    expect(rebasePlayState(base, from({ damage: 14 }), from({ damage: 11 }), true)).toBeNull();
    expect(rebasePlayState(base, from({ damage: 14 }), from({ damage: 14 }), true)?.damage).toBe(14);
    expect(rebasePlayState(base, from({ damage: 14 }), from({ inspiration: true }), true)).toEqual(from({ damage: 14, inspiration: true }));
  });

  it('asks when both devices booked a fight differently', () => {
    expect(rebase({ damage: 14, encounter: { id: FIGHT, seq: 7 } }, { damage: 17, encounter: { id: FIGHT, seq: 9 } })).toBeNull();
    expect(rebase({ damage: 12, encounter: { id: FIGHT, seq: 7 } }, { damage: 14, encounter: { id: FIGHT, seq: 7 } })).toBeNull();
  });

  it('puts spell slots together by level and uses by entry', () => {
    expect(rebase({ spentSlots: [2, 0, 0, 0, 0, 0, 0, 0, 0] }, { spentSlots: [1, 1, 0, 0, 0, 0, 0, 0, 0] })?.spentSlots).toEqual([2, 1, 0, 0, 0, 0, 0, 0, 0]);
    expect(rebase({ spentUses: { rages: 2 } }, { spentUses: { rages: 1, 'second-wind': 1 } })?.spentUses).toEqual({ rages: 2, 'second-wind': 1 });
  });

  it('asks when both changed the same field, level or entry', () => {
    expect(rebase({ notes: 'a' }, { notes: 'b' })).toBeNull();
    expect(rebase({ spentSlots: [2, 0, 0, 0, 0, 0, 0, 0, 0] }, { spentSlots: [3, 0, 0, 0, 0, 0, 0, 0, 0] })).toBeNull();
    expect(rebase({ spentUses: { rages: 2 } }, { spentUses: {} })).toBeNull();
    expect(rebase({ exhaustion: 2 }, { exhaustion: 1, chased: 1 })).toBeNull();
    expect(rebase({ doses: { 'srd:item:ointment': 2 } }, { doses: { 'srd:item:ointment': 3 } })).toBeNull();
  });

  it('goes on when both changed a field to the same value', () => {
    expect(rebase({ notes: 'a', exhaustion: 1, spentUses: { rages: 2 } }, { notes: 'a', exhaustion: 1, spentUses: { rages: 2 } })).toEqual(from({ notes: 'a', exhaustion: 1, spentUses: { rages: 2 } }));
  });
});

describe('samePlayState', () => {
  it('ignores the order of the fields', () => {
    const { damage, ...rest } = base;
    expect(samePlayState({ ...rest, damage }, base)).toBe(true);
    expect(samePlayState(from({ damage: 9 }), base)).toBe(false);
  });
});
