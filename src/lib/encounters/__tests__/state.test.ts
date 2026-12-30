import { describe, expect, it } from 'vitest';
import { manualInitiative, parseEventBody, parsePublicEvent, rollInitiative, type EncounterEvent, type PublicEvent, type DmEvent } from '../events';
import { deriveState, nextTurn, turnAfter } from '../state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const OTHER = 'other-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER]]) };

let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM, scope: 'all' | 'gm' = 'all'): EncounterEvent => ({ seq: ++seq, authorId, scope, createdAt: '2026-12-12T10:00:00Z', event });

const opening = (): EncounterEvent[] => [
  ev({ t: 'start', title: 'Ambush' }),
  ev({
    t: 'join',
    combatants: [
      { pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM },
      { pid: 'b1', name: 'Bandit 1', side: 'enemies', kind: 'monster' },
      { pid: 'b2', name: 'Bandit 2', side: 'enemies', kind: 'monster' },
    ],
  }),
  ev({ t: 'stats', entries: [{ pid: 'b1', ac: 12, hpMax: 11, initMod: 1 }] }, DM, 'gm'),
  ev({ t: 'inits', rolls: [{ pid: 'b1', value: 15, dice: [14], mod: 1 }, { pid: 'b2', value: 9, dice: [8], mod: 1 }] }),
];

describe('encounter events', () => {
  it('parses public events and rejects forged initiative values', () => {
    expect(parsePublicEvent({ t: 'init', pid: 'b1', value: 15, dice: [14], mod: 1 })).not.toBeNull();
    expect(parsePublicEvent({ t: 'init', pid: 'b1', value: 25, dice: [14], mod: 1 })).toBeNull();
    expect(parsePublicEvent({ t: 'init', pid: 'b1', value: 15, dice: [14, 3, 2], mod: 1 })).toBeNull();
    expect(parsePublicEvent({ t: 'join', combatants: [{ pid: 'x', name: 'X', side: 'enemies', kind: 'monster', characterId: BRAM }] })).toBeNull();
    expect(parseEventBody({ v: 1, event: { t: 'notes', text: 'secret' } }, 'all')).toBeNull();
    expect(parseEventBody({ v: 1, event: { t: 'notes', text: 'secret' } }, 'gm')).toEqual({ t: 'notes', text: 'secret' });
  });

  it('rolls with disadvantage when surprised and shapes manual values', () => {
    for (let i = 0; i < 50; i++) {
      const roll = rollInitiative(2, true);
      expect(roll.dice).toHaveLength(2);
      expect(roll.value).toBe(Math.min(...roll.dice) + 2);
      expect(parsePublicEvent({ t: 'init', pid: 'a', ...roll })).not.toBeNull();
    }
    expect(parsePublicEvent({ t: 'init', pid: 'a', ...manualInitiative(27) })).not.toBeNull();
    expect(parsePublicEvent({ t: 'init', pid: 'a', ...manualInitiative(-3) })).not.toBeNull();
  });
});

describe('deriveState', () => {
  it('orders by initiative and keeps the unrolled last', () => {
    const state = deriveState(opening(), authority);
    expect(state.title).toBe('Ambush');
    expect(state.combatants.map((item) => item.pid)).toEqual(['b1', 'b2', 'bram']);
    expect(state.combatants[0].stats).toEqual({ ac: 12, hpMax: 11 });
  });

  it('lets the owner roll once and ignores other players', () => {
    const events = [
      ...opening(),
      ev({ t: 'init', pid: 'bram', value: 12, dice: [10], mod: 2 }, OTHER),
      ev({ t: 'init', pid: 'b1', value: 1, dice: [1], mod: 0 }, PLAYER),
      ev({ t: 'init', pid: 'bram', value: 12, dice: [10], mod: 2 }, PLAYER),
      ev({ t: 'init', pid: 'bram', value: 22, dice: [20], mod: 2 }, PLAYER),
      ev({ t: 'health', pid: 'b1', state: 'defeated' }, PLAYER),
      ev({ t: 'end' }, PLAYER),
    ];
    const state = deriveState(events, authority);
    expect(state.combatants.map((item) => [item.pid, item.initiative])).toEqual([
      ['b1', 15],
      ['bram', 12],
      ['b2', 9],
    ]);
    expect(state.combatants[0].health).toBe('unhurt');
    expect(state.ended).toBe(false);
  });

  it('breaks ties by modifier, keeps a fixed order and places late rolls', () => {
    const events = [
      ...opening(),
      ev({ t: 'init', pid: 'bram', value: 15, dice: [12], mod: 3 }, PLAYER),
      ev({ t: 'order', pids: ['b1', 'b2', 'bram'] }),
      ev({ t: 'join', combatants: [{ pid: 'w', name: 'Wolf', side: 'enemies', kind: 'monster' }] }),
      ev({ t: 'init', pid: 'w', value: 10, dice: [8], mod: 2 }),
    ];
    const before = deriveState(events.slice(0, 5), authority);
    expect(before.combatants.map((item) => item.pid)).toEqual(['bram', 'b1', 'b2']);
    const after = deriveState(events, authority);
    expect(after.combatants.map((item) => item.pid)).toEqual(['b1', 'w', 'b2', 'bram']);
  });

  it('advances turns and rounds; players end only their own turn', () => {
    const events = [...opening(), ev({ t: 'init', pid: 'bram', value: 12, dice: [10], mod: 2 }, PLAYER)];
    let state = deriveState(events, authority);
    expect(nextTurn(state)).toEqual({ pid: 'b1', round: 1 });
    events.push(ev({ t: 'turn', pid: 'b1', round: 1 }));
    events.push(ev({ t: 'turn', pid: 'bram', round: 1 }, PLAYER)); // not their turn yet
    state = deriveState(events, authority);
    expect(state.turn).toBe('b1');
    events.push(ev({ t: 'turn', pid: 'bram', round: 1 }));
    events.push(ev({ t: 'turn', pid: 'b2', round: 1 }, PLAYER));
    state = deriveState(events, authority);
    expect(state.turn).toBe('b2');
    expect(nextTurn(state)).toEqual({ pid: 'b1', round: 2 });
  });

  it('passes over a defeated creature; a player may end the turn either way', () => {
    const events = [...opening(), ev({ t: 'init', pid: 'bram', value: 12, dice: [10], mod: 2 }, PLAYER), ev({ t: 'turn', pid: 'bram', round: 1 }), ev({ t: 'health', pid: 'b2', state: 'defeated' })];
    const state = deriveState(events, authority);
    expect(nextTurn(state)).toEqual({ pid: 'b2', round: 1 });
    expect(turnAfter(state)).toEqual({ pid: 'b1', round: 2 });
    // Fights from before hold the plain order
    for (const next of [{ pid: 'b1', round: 2 }, { pid: 'b2', round: 1 }]) expect(deriveState([...events, ev({ t: 'turn', ...next }, PLAYER)], authority).turn).toBe(next.pid);
    expect(deriveState([...events, ev({ t: 'turn', pid: 'b1', round: 1 }, PLAYER)], authority).turn).toBe('bram');
    // Without anyone standing the plain order goes on
    expect(turnAfter(deriveState([...events, ev({ t: 'health', pid: 'b1', state: 'defeated' })], authority))).toEqual({ pid: 'bram', round: 2 });
  });

  it('passes the turn on when the current combatant leaves', () => {
    const events = [...opening(), ev({ t: 'turn', pid: 'b1', round: 1 }), ev({ t: 'leave', pid: 'b1' })];
    const state = deriveState(events, authority);
    expect(state.turn).toBe('b2');
    expect(state.combatants.map((item) => item.pid)).toEqual(['b2', 'bram']);
  });

  it('ignores DM-scope events of players and stops at the end', () => {
    const events = [...opening(), ev({ t: 'notes', text: 'forged' }, PLAYER, 'gm'), ev({ t: 'end' }), ev({ t: 'start', title: 'After' })];
    const state = deriveState(events, authority);
    expect(state.notes).toBeNull();
    expect(state.ended).toBe(true);
    expect(state.title).toBe('Ambush');
  });
});

describe('hit points (phase P6a)', () => {
  it('tracks damage, temporary hit points, healing and the maximum', async () => {
    const { applyHpChange, healthOf } = await import('../events');
    let hp = applyHpChange(null, 'max', 20);
    expect(hp).toEqual({ hp: 20, hpMax: 20, temp: 0 });
    hp = applyHpChange(hp, 'temp', 5);
    hp = applyHpChange(hp, 'damage', 8);
    expect(hp).toEqual({ hp: 17, hpMax: 20, temp: 0 });
    hp = applyHpChange(hp, 'damage', 30);
    expect(hp?.hp).toBe(0);
    hp = applyHpChange(hp, 'heal', 50);
    expect(hp?.hp).toBe(20);
    hp = applyHpChange(applyHpChange(hp, 'damage', 10), 'max', 30);
    expect(hp).toEqual({ hp: 20, hpMax: 30, temp: 0 });
    expect([30, 29, 16, 15, 8, 7, 1, 0].map((value) => healthOf(value, 30))).toEqual(['unhurt', 'scratched', 'scratched', 'bloodied', 'bloodied', 'nearly', 'nearly', 'defeated']);
  });

  it('starts wounded combatants at their current hit points', () => {
    const stats = (entry: Record<string, unknown>) => parseEventBody({ v: 1, event: { t: 'stats', entries: [{ pid: 'b2', ac: 12, hpMax: 11, initMod: 1, ...entry }] } }, 'gm');
    expect(stats({ hp: 11 })).toBeNull();
    expect(stats({ hp: -1 })).toBeNull();
    expect(stats({ temp: 0 })).toBeNull();
    const body = stats({ hp: 4, temp: 3 });
    expect(body).not.toBeNull();
    const state = deriveState([...opening(), ev(body as DmEvent, DM, 'gm')], authority);
    expect(state.combatants.find((item) => item.pid === 'b2')?.hp).toEqual({ hp: 4, hpMax: 11, temp: 3 });
    expect(state.combatants.find((item) => item.pid === 'b1')?.hp).toEqual({ hp: 11, hpMax: 11, temp: 0 });
  });
});

