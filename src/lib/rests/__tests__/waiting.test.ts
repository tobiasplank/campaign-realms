import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyPlayState, type PlayLimits } from '../../play/state';
import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import type { RestPlan } from '../plan';
import { sealRestGains, sealRestPlan } from '../seal';
import { bookRest, openWaitingRests, restDice, type RestFacts } from '../waiting';

const older = vi.hoisted(() => new Map<string, Uint8Array>());
const current = vi.hoisted(() => ({ keys: null as unknown }));
vi.mock('../../campaign/keys', () => ({ ensureCampaignKeys: async () => current.keys, loadOlderCampaignKeys: async () => older }));

const limits: PlayLimits = { maxHp: 20, conModifier: 1, slots: [0, 0, 0, 0, 0, 0, 0, 0, 0], pact: null, hitDice: [], uses: [{ key: 'wand', name: { en: 'Wand' }, max: 7, recharge: 'long', regain: '1d6+1' }], freeCasts: [] };
const facts: RestFacts = { trance: false, needs: { food: 1, water: 1, conSave: 2 }, chooses: { short: false, long: true } };
const keysOf = (version: number, byte: number) => ({ campaignId: 'c', keys: { campaign: { version, key: new Uint8Array(32).fill(byte) } } }) as unknown as CampaignKeys;
const identity = {} as unknown as Identity;
const plan: RestPlan = { v: 1, minutes: 480, from: { date: { year: 1, month: 0, day: 1 }, time: 0 } };
const stored = (id: string, startedAt: string, part: Awaited<ReturnType<typeof sealRestPlan>>) => ({ id, createdBy: null, revision: 1, terms: 1, plan: part, startedAt });

beforeEach(() => {
  older.clear();
  current.keys = keysOf(2, 2);
});

describe('dice of a rest', () => {
  it('fall alike on every device, and differ between characters and rests', () => {
    const throws = (rest: string, character: string) => {
      const rng = restDice(rest, character);
      return Array.from({ length: 12 }, () => rng(20));
    };
    expect(throws('a', 'mira')).toEqual(throws('a', 'mira'));
    expect(throws('a', 'mira')).not.toEqual(throws('a', 'bram'));
    expect(throws('a', 'mira')).not.toEqual(throws('b', 'mira'));
  });
  it('stay on the die and reach every side', () => {
    const rng = restDice('a', 'mira');
    const seen = new Set(Array.from({ length: 400 }, () => rng(6)));
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe('booking a rest', () => {
  const state = { ...emptyPlayState(), damage: 5, spentUses: { wand: 7 } };
  const rest = { id: 'a', at: 10, minutes: 480 };
  it('rolls the charges that come back, the same on two devices', () => {
    const one = bookRest(state, limits, rest, facts, 'mira');
    expect(one).toEqual(bookRest(state, limits, rest, facts, 'mira'));
    expect(one?.state.spentUses.wand ?? 0).toBeLessThan(7);
    expect(one?.state).toMatchObject({ damage: 0, restWindow: { rest: 'long' } });
  });
  it('counts what happened before, but not when the sheet holds the rest', () => {
    const before = vi.fn((now: typeof state) => ({ ...now, damage: 20 }));
    // At 0 hit points nobody rests
    expect(bookRest(state, limits, rest, facts, 'mira', before as never)?.kind).toBeNull();
    before.mockClear();
    expect(bookRest({ ...state, groupRest: { id: 'a', at: 10 } }, limits, rest, facts, 'mira', before as never)).toBeNull();
    expect(before).not.toHaveBeenCalled();
  });
});

describe('a day with too little food', () => {
  const hungry = { ...emptyPlayState(), sustenance: { food: 0, water: 0, fasting: 6 } };
  const rest = { id: 'a', at: 10, minutes: 480 };
  it('brings Exhaustion where the campaign keeps track of provisions', () => {
    expect(bookRest(hungry, limits, rest, facts, 'mira')?.state.exhaustion).toBeGreaterThan(0);
  });
  it('brings nothing where it does not, and is forgotten', () => {
    const taken = bookRest(hungry, limits, rest, { ...facts, needs: null }, 'mira');
    expect(taken).toMatchObject({ kind: 'long', day: null });
    expect(taken?.state.exhaustion).toBeUndefined();
    expect(taken?.state).not.toHaveProperty('sustenance');
  });
});

describe('waiting rests', () => {
  it('are opened in their order, also with an older key', async () => {
    const old = keysOf(1, 1);
    older.set('campaign:1', new Uint8Array(32).fill(1));
    const rests = [stored('b', '2026-01-02T00:00:00Z', await sealRestPlan(keysOf(2, 2), 'b', plan)), stored('a', '2026-01-01T00:00:00Z', await sealRestPlan(old, 'a', { ...plan, minutes: 60 }))];
    expect((await openWaitingRests('c', identity, rests)).map(({ id, minutes }) => [id, minutes])).toEqual([['a', 60], ['b', 480]]);
  });
  it('stay where they are when the server mixes them up or the key is missing', async () => {
    const keys = keysOf(2, 2);
    const gain = { hp: 0, dice: [], slots: 0, uses: [] };
    const rests = [
      stored('other', '2026-01-01T00:00:00Z', await sealRestPlan(keys, 'a', plan)),
      stored('b', '2026-01-01T00:00:00Z', await sealRestGains(keys, 'b', 'mira', { v: 1, now: 5, max: 5, con: 0, short: gain, long: gain })),
      stored('d', '2026-01-01T00:00:00Z', await sealRestPlan(keysOf(1, 1), 'd', plan)),
    ];
    expect(await openWaitingRests('c', identity, rests)).toEqual([]);
  });
});
