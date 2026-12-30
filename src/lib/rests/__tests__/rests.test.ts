import { describe, expect, it } from 'vitest';
import { applyDamage, emptyPlayState, longRest, parsePlayState, shortRest, type CharacterPlayState, type PlayLimits } from '../../play/state';
import { reducePlayState } from '../../play/detach';
import { canRest, parseRestGains, restGains } from '../gains';
import { parseRestPlan, type RestPlan } from '../plan';
import { endRestDice, takeRest, type LongRestRolls, type StartedRest } from '../take';

const limits: PlayLimits = {
  maxHp: 40,
  conModifier: 2,
  slots: [4, 2, 0, 0, 0, 0, 0, 0, 0],
  pact: { count: 2, level: 1 },
  hitDice: [{ die: 10, count: 4 }, { die: 6, count: 1 }],
  uses: [
    { key: 'second-wind', name: { en: 'Second Wind', de: 'Durchschnaufen' }, max: 2, recharge: 'short-one' },
    { key: 'rages', name: { en: 'Rages' }, max: 3, recharge: 'long' },
  ],
  freeCasts: [],
};
const tired: CharacterPlayState = { ...emptyPlayState(), damage: 13, spentSlots: [2, 1, 0, 0, 0, 0, 0, 0, 0], spentPact: 1, spentHitDice: { '10': 1, '6': 1 }, spentUses: { 'second-wind': 2, rages: 1 } };
const id = '0b7a4c1e-52d8-4e6f-9a3b-71c5d2e8f604';
const rest = (minutes: number, at = 1000): StartedRest => ({ id, at, minutes });
const none = (): LongRestRolls => ({ needs: null, regained: {} });

describe('what a rest brings', () => {
  it('counts for both kinds, without the values themselves', () => {
    const gains = restGains(tired, limits, false);
    expect(gains.short).toEqual({ hp: 0, dice: [{ die: 10, count: 3 }], slots: 1, uses: [{ en: 'Second Wind', de: 'Durchschnaufen' }] });
    expect(gains.long).toEqual({ hp: 13, dice: [{ die: 10, count: 1 }, { die: 6, count: 1 }], slots: 4, uses: [{ en: 'Second Wind', de: 'Durchschnaufen' }, { en: 'Rages' }] });
    expect(gains).toMatchObject({ v: 1, con: 2 });
    expect(parseRestGains(gains)).toEqual(gains);
  });
  it('says who can not rest and who trances', () => {
    const down = applyDamage(tired, limits, 30);
    expect(canRest(down, limits)).toBe(false);
    expect(restGains(down, limits, true)).toMatchObject({ down: true, trance: true });
    expect(restGains(tired, limits, false)).not.toHaveProperty('down');
  });
  it('rejects what is not a gain', () => {
    const gains = restGains(tired, limits, false);
    for (const bad of [{ ...gains, hp: 1 }, { ...gains, v: 2 }, { ...gains, trance: false }, { ...gains, short: { ...gains.short, hp: -1 } }, { ...gains, short: { ...gains.short, dice: [{ die: 7, count: 1 }] } }, { ...gains, long: { ...gains.long, uses: [{ en: 'x'.repeat(61) }] } }, { ...gains, long: undefined }])
      expect(parseRestGains(bad)).toBeNull();
  });
});

describe('taking a rest over', () => {
  it('has the effects of a rest on the sheet, by its length', () => {
    expect(takeRest(tired, limits, rest(60), false, none)).toEqual({ kind: 'short', day: null, state: { ...shortRest(tired, limits), groupRest: { id, at: 1000, dice: true } } });
    expect(takeRest(tired, limits, rest(479), false, none)?.kind).toBe('short');
    expect(takeRest(tired, limits, rest(480), false, none)).toEqual({ kind: 'long', day: null, state: { ...longRest(tired, limits), groupRest: { id, at: 1000 } } });
    expect(takeRest(tired, limits, rest(240), true, none)?.kind).toBe('long');
    expect(takeRest(tired, limits, rest(240), false, none)?.kind).toBe('short');
  });
  it('counts once, and an older one not after a newer one', () => {
    const taken = takeRest(tired, limits, rest(60), false, none)!.state;
    expect(takeRest(taken, limits, rest(60), false, none)).toBeNull();
    expect(takeRest(taken, limits, rest(480, 999), false, none)).toBeNull();
    expect(takeRest(taken, limits, rest(480, 1001), false, none)?.kind).toBe('long');
  });
  it('changes nothing at 0 hit points, and asks for no roll then', () => {
    const down = applyDamage(tired, limits, 27);
    const taken = takeRest(down, limits, rest(480), false, () => {
      throw new Error('no rolls');
    });
    expect(taken).toEqual({ kind: null, day: null, state: { ...down, groupRest: { id, at: 1000 } } });
  });
  it('lets the Hit Point Dice wait until the next rest', () => {
    const taken = takeRest(tired, limits, rest(60), false, none)!.state;
    expect(parsePlayState(taken)).toEqual(taken);
    expect(endRestDice(taken).groupRest).toEqual({ id, at: 1000 });
    expect(shortRest(taken, limits).groupRest).toEqual({ id, at: 1000 });
    expect(longRest(taken, limits).groupRest).toEqual({ id, at: 1000 });
    const spent = { ...tired, spentHitDice: { '10': 4, '6': 1 } };
    expect(takeRest(spent, limits, rest(60), false, none)?.state.groupRest).toEqual({ id, at: 1000 });
  });
  it('ends the day of whoever counts food and water', () => {
    const hungry = { ...tired, sustenance: { food: 0, water: 0, fasting: 0 } };
    const taken = takeRest(hungry, limits, rest(480), false, () => ({ needs: { food: 1, water: 1 }, regained: {} }));
    expect(taken?.day?.thirsty).toBe(true);
    expect(taken?.state.exhaustion).toBe(1);
  });
  it('is forgotten with the campaign, and only read when it is whole', () => {
    const taken = takeRest(tired, limits, rest(60), false, none)!.state;
    expect(reducePlayState(taken)).not.toHaveProperty('groupRest');
    for (const groupRest of [{ id: 'x', at: 1 }, { id, at: -1 }, { id, at: 1, dice: false }, { id, at: 1, more: 1 }, null]) expect(parsePlayState({ ...taken, groupRest })).toBeNull();
  });
});

describe('plan of a rest', () => {
  const plan: RestPlan = { v: 1, minutes: 480, from: { date: { year: 212, month: 2, day: 3 }, time: 1230 } };
  it('is read strictly', () => {
    expect(parseRestPlan(plan)).toEqual(plan);
    expect(parseRestPlan({ ...plan, party: id })).toEqual({ ...plan, party: id });
    for (const bad of [{ ...plan, minutes: 1441 }, { ...plan, minutes: 1.5 }, { ...plan, from: { ...plan.from, time: 1440 } }, { ...plan, from: { date: { year: 1, month: 0 }, time: 0 } }, { ...plan, party: 'all' }, { ...plan, note: '' }, null])
      expect(parseRestPlan(bad)).toBeNull();
  });
});
