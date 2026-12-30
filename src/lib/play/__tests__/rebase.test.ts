/** Two devices changed the same sheet: what goes together, and what the member has to decide */
import { describe, expect, it } from 'vitest';
import { bookEffects } from '../../encounters/pcSync';
import { closedFights, withoutFights } from '../../encounters/markers';
import { catchUp, rebasePlayState, samePlayState } from '../rebase';
import { emptyPlayState, normalizePlayState, type CharacterPlayState, type PlayLimits } from '../state';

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

  it('asks when the other device may have booked the same fight and forgotten it', () => {
    const limits: PlayLimits = { maxHp: 40, conModifier: 2, slots: [4, 2, 0, 0, 0, 0, 0, 0, 0], pact: null, hitDice: [], uses: [], freeCasts: [] };
    const book = (state: CharacterPlayState) => bookEffects(state, limits, FIGHT, { effects: [{ seq: 4, born: 4, rev: 4, change: 'damage', amount: 5, critical: false }], pauses: [], reported: 0 }).state;
    const handle = (revision: number) => ({ key: new Uint8Array(32), keyVersion: 1, revision });
    const meet = (mine: CharacterPlayState, value: CharacterPlayState, revision: number, before = base) => catchUp({ base: before, unsure: [], repeated: () => false, handle: handle(3), mine: () => mine, normalize: (state) => state }, { value, handle: handle(revision) });
    // One device booked 5 damage and fell asleep before storing it; the other booked, stored, confirmed and took the marker away
    const asleep = book(base);
    const awake = book(base);
    expect([asleep.damage, awake.damage]).toEqual([15, 15]);
    const cleared = withoutFights(awake, closedFights(awake, new Set()));
    expect([cleared.encounter, cleared.damage]).toEqual([undefined, 15]);
    expect(meet(asleep, cleared, 5)).toBeNull();
    // Before the marker went, both know that it is the same damage
    expect(meet(asleep, awake, 4)).toMatchObject({ stored: true, value: { damage: 15 } });
    // One save can't have booked and forgotten: that damage came by hand
    expect(meet(asleep, from({ damage: 13 }), 4)).toMatchObject({ value: { damage: 18 } });
    // Healed since to what it was before the fight, so nothing shows of the booking
    const unhurt = from({ damage: 0 });
    expect(meet(book(unhurt), { ...unhurt, inspiration: true }, 6, unhurt)).toBeNull();
    expect(meet(asleep, from({ inspiration: true }), 5)).toBeNull();
    expect(meet(asleep, from({ inspiration: true }), 4)).toMatchObject({ value: { damage: 15, inspiration: true } });
    expect(meet(from({ damage: 12 }), from({ damage: 13 }), 5)).toMatchObject({ value: { damage: 15 } });
    // Only the marker goes here, nothing was booked: healed by hand elsewhere stays healed
    const fought = book(unhurt);
    const forgot = withoutFights(fought, [FIGHT]);
    expect(forgot.encounter).toBeUndefined();
    expect(meet(forgot, { ...fought, damage: 2 }, 5, fought)).toMatchObject({ value: { ...unhurt, damage: 2 } });
    // The fight goes on: its marker there says what was booked
    const later = bookEffects(fought, limits, FIGHT, { effects: [{ seq: 4, born: 4, rev: 4, change: 'damage', amount: 5, critical: false }, { seq: 7, born: 7, rev: 7, change: 'damage', amount: 3, critical: false }], pauses: [], reported: 0 }).state;
    expect(meet(later, { ...fought, inspiration: true }, 5, fought)).toMatchObject({ value: { damage: 8, inspiration: true } });
  });

  it('asks when both devices booked a fight differently', () => {
    expect(rebase({ damage: 14, encounter: { id: FIGHT, seq: 7 } }, { damage: 17, encounter: { id: FIGHT, seq: 9 } })).toBeNull();
    expect(rebase({ damage: 12, encounter: { id: FIGHT, seq: 7 } }, { damage: 14, encounter: { id: FIGHT, seq: 7 } })).toBeNull();
  });

  it('counts the same change on both devices twice, unless it is one change', () => {
    const slots = (first: number, second = 0) => [first, second, 0, 0, 0, 0, 0, 0, 0];
    // Two hits of 4, two slots, two uses: the numbers are alike, the changes are not
    expect(rebase({ damage: 14 }, { damage: 14 })?.damage).toBe(18);
    expect(rebase({ damage: 7 }, { damage: 7 })?.damage).toBe(4);
    expect(rebase({ spentSlots: slots(2) }, { spentSlots: slots(2) })?.spentSlots).toEqual(slots(3));
    expect(rebase({ spentPact: 1 }, { spentPact: 1 })?.spentPact).toBe(2);
    expect(rebase({ spentUses: { rages: 2 }, spentHitDice: { 8: 1 } }, { spentUses: { rages: 2 }, spentHitDice: { 8: 1 } })).toEqual(from({ spentUses: { rages: 3 }, spentHitDice: { 8: 2 } }));
    // One request of a DM role that both applied
    const request = { damage: 14, spentSlots: slots(2), spentPact: 1, spentUses: { rages: 2 }, tempHp: 3, tempMax: 3 };
    expect(rebasePlayState(base, from(request), from(request), true)).toEqual(from(request));
    expect(rebasePlayState(base, from({ spentSlots: slots(2) }), from({ spentSlots: slots(3) }), true)).toBeNull();
  });

  it('asks about temporary hit points and other amounts that do not add up', () => {
    expect(rebase({ tempHp: 3, tempMax: 3 }, { tempHp: 3, tempMax: 3 })).toBeNull();
    expect(rebase({ exhaustion: 1 }, { exhaustion: 1 })).toBeNull();
    expect(rebase({ doses: { 'srd:item:ointment': 2 } }, { doses: { 'srd:item:ointment': 2 } })).toBeNull();
  });

  it('asks when one device healed and the other made a Death Saving Throw', () => {
    const dying = from({ damage: 30, deathSaves: { successes: 0, failures: 0 } });
    const saves = (failures: number) => ({ ...dying, deathSaves: { successes: 0, failures } });
    const healed = { ...dying, damage: 25 };
    expect(rebasePlayState(dying, healed, saves(1))).toBeNull();
    expect(rebasePlayState(dying, saves(3), healed)).toBeNull();
    // Healing that ended dying, too
    expect(rebasePlayState(saves(1), healed, saves(2))).toBeNull();
    expect(rebasePlayState(dying, saves(1), dying)).toEqual(saves(1));
  });

  it('puts spell slots together by level and uses by entry, never below none', () => {
    expect(rebase({ spentSlots: [2, 0, 0, 0, 0, 0, 0, 0, 0] }, { spentSlots: [1, 1, 0, 0, 0, 0, 0, 0, 0] })?.spentSlots).toEqual([2, 1, 0, 0, 0, 0, 0, 0, 0]);
    expect(rebase({ spentUses: { rages: 2 } }, { spentUses: { rages: 1, 'second-wind': 1 } })?.spentUses).toEqual({ rages: 2, 'second-wind': 1 });
    expect(rebase({ spentUses: { rages: 2 } }, { spentUses: {} })?.spentUses).toEqual({ rages: 1 });
    expect(rebase({ spentUses: {}, damage: 0 }, { spentUses: {}, damage: 0 })).toEqual(from({ spentUses: {}, damage: 0 }));
  });

  it('asks when both changed the same field or entry', () => {
    expect(rebase({ notes: 'a' }, { notes: 'b' })).toBeNull();
    expect(rebase({ exhaustion: 2 }, { exhaustion: 1, chased: 1 })).toBeNull();
    expect(rebase({ doses: { 'srd:item:ointment': 2 } }, { doses: { 'srd:item:ointment': 3 } })).toBeNull();
  });

  it('goes on when both changed a field to the same value', () => {
    expect(rebase({ notes: 'a', conditions: ['prone'] }, { notes: 'a', conditions: ['prone'] })).toEqual(from({ notes: 'a', conditions: ['prone'] }));
  });
});

describe('samePlayState', () => {
  it('ignores the order of the fields', () => {
    const { damage, ...rest } = base;
    expect(samePlayState({ ...rest, damage }, base)).toBe(true);
    expect(samePlayState(from({ damage: 9 }), base)).toBe(false);
  });
});

describe('a change from the DM counted on a newer sheet than this device has', () => {
  const [before, after] = [{ maxHp: 19, sheet: 4 }, { maxHp: 12, sheet: 5 }];
  const limits = (sheet: typeof before): PlayLimits => ({ maxHp: sheet.maxHp, sheet: sheet.sheet, conModifier: 0, slots: [4, 0, 0, 0, 0, 0, 0, 0, 0], pact: null, hitDice: [], uses: [], freeCasts: [] });
  const old = (damage: number, change: Partial<CharacterPlayState> = {}): CharacterPlayState => normalizePlayState({ ...emptyPlayState(), damage, trackers: before, ...change }, limits(before));
  /** What the device with the old sheet makes of it, and what every page with the new one shows then */
  const merged = (held: CharacterPlayState, mine: Partial<CharacterPlayState>, theirs: CharacterPlayState, repeated = false) => {
    const caught = catchUp({ base: held, unsure: [], repeated: () => repeated, handle: { key: new Uint8Array(32), keyVersion: 1, revision: 3 }, mine: () => ({ ...held, ...mine }), normalize: (value) => normalizePlayState(value, limits(before)) }, { value: theirs, handle: { key: new Uint8Array(32), keyVersion: 1, revision: 4 } });
    if (!caught || caught === 'current') return caught;
    const { damage, trackers } = caught.value;
    return { damage, trackers, left: 12 - normalizePlayState(caught.value, limits(after)).damage };
  };

  it('keeps the maximum its damage was counted on', () => {
    expect(merged(old(0), { damage: 7, trackers: after }, old(0, { inspiration: true }), true)).toEqual({ damage: 7, trackers: after, left: 5 });
  });

  it('keeps it, too, when the number stays the same', () => {
    expect(merged(old(7), { damage: 7, trackers: after }, old(7, { inspiration: true }), true)).toEqual({ damage: 7, trackers: after, left: 5 });
  });

  it('adds what the other device counted on the old one', () => {
    expect(merged(old(4), { damage: 7, trackers: after }, old(6))).toEqual({ damage: 9, trackers: after, left: 3 });
  });

  it('never takes the same number on another maximum for the same change', () => {
    expect(merged(old(0), { damage: 7, trackers: after }, old(7), true)).toBeNull();
  });
});
