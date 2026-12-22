import { describe, expect, it } from 'vitest';
import { attackOutcome, parseAttackOption, parsePublicEvent, type DmEvent, type EncounterEvent, type PublicEvent } from '../events';
import { deriveState } from '../state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER]]) };

let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM, scope: 'all' | 'gm' = 'all'): EncounterEvent => ({ seq: ++seq, authorId, scope, createdAt: '2026-12-12T10:00:00Z', event });

const opening = (): EncounterEvent[] => {
  seq = 0;
  return [
    ev({ t: 'start', title: 'Ambush' }),
    ev({ t: 'join', combatants: [{ pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM }, { pid: 'b1', name: 'Bandit 1', side: 'enemies', kind: 'monster' }] }),
    ev({ t: 'stats', entries: [{ pid: 'b1', ac: 12, hpMax: 11, initMod: 1, attacks: [{ name: 'Scimitar', toHit: 3, damage: '1d6+1' }] }] }, DM, 'gm'),
  ];
};

const swing = (pid: string, target: string, d20: number, damageDice: number[], formula = '1d8+2'): PublicEvent => ({
  t: 'attack',
  pid,
  target,
  name: 'Warhammer',
  mode: 'normal',
  dice: [d20],
  mod: 4,
  damage: { formula, dice: damageDice, mod: 2 },
});

describe('attacks (phase P6c)', () => {
  it('checks the damage dice against the formula, doubled on a natural 20', () => {
    expect(parsePublicEvent(swing('bram', 'b1', 15, [5]))).not.toBeNull();
    expect(parsePublicEvent(swing('bram', 'b1', 15, [5, 3]))).toBeNull();
    expect(parsePublicEvent(swing('bram', 'b1', 20, [5]))).toBeNull();
    expect(parsePublicEvent(swing('bram', 'b1', 20, [5, 8]))).not.toBeNull();
    expect(parsePublicEvent(swing('bram', 'b1', 15, [9]))).toBeNull();
    // Fixed damage (Unarmed Strike) has no dice
    expect(parsePublicEvent({ ...swing('bram', 'b1', 20, []), damage: { formula: '2', dice: [], mod: 2 } } as PublicEvent)).not.toBeNull();
  });

  it('hits on reaching the AC; natural 20 and 1 decide alone', () => {
    expect(attackOutcome({ mode: 'normal', dice: [8], mod: 4 }, 12)).toBe('hit');
    expect(attackOutcome({ mode: 'normal', dice: [7], mod: 4 }, 12)).toBe('miss');
    expect(attackOutcome({ mode: 'normal', dice: [20], mod: -5 }, 30)).toBe('hit');
    expect(attackOutcome({ mode: 'normal', dice: [1], mod: 20 }, 5)).toBe('miss');
    expect(attackOutcome({ mode: 'disadvantage', dice: [18, 2], mod: 4 }, 12)).toBe('miss');
  });

  it('applies the damage once, and the difference when overridden', () => {
    const list = opening();
    list.push(ev(swing('bram', 'b1', 15, [5]), PLAYER));
    const attack = seq;
    list.push(ev({ t: 'resolve', attack, outcome: 'hit', amount: 7 }));
    // A second DM tab resolves too: ignored
    list.push(ev({ t: 'resolve', attack, outcome: 'hit', amount: 7 }));
    let state = deriveState(list, authority);
    expect(state.combatants.find((item) => item.pid === 'b1')?.hp?.hp).toBe(4);
    expect(state.attacks[0]).toMatchObject({ total: 19, damage: 7, outcome: 'hit', applied: 7 });

    list.push(ev({ t: 'resolve', attack, outcome: 'half', amount: 3, override: true }));
    state = deriveState(list, authority);
    expect(state.combatants.find((item) => item.pid === 'b1')?.hp?.hp).toBe(8);
    expect(state.combatants.find((item) => item.pid === 'b1')?.attacks[0].name).toBe('Scimitar');
  });

  it('turns hits on player characters into effects their owner books', () => {
    const list = opening();
    list.push(ev({ t: 'attack', pid: 'b1', target: 'bram', name: 'Scimitar', mode: 'normal', dice: [20], mod: 3, damage: { formula: '1d6+1', dice: [4, 2], mod: 1 } }));
    const attack = seq;
    list.push(ev({ t: 'resolve', attack, outcome: 'hit', amount: 7 }));
    list.push(ev({ t: 'resolve', attack, outcome: 'none', amount: 0, override: true }));
    const state = deriveState(list, authority);
    // One effect at the attack's place whose amount follows the correction (S4)
    expect(state.pcEffects.map(({ pid: _pid, ...rest }) => rest)).toEqual([{ seq: attack, born: attack + 1, change: 'damage', amount: 0, critical: true, rev: attack + 2, attack: true }]);
  });

  it('lets players attack only with their own characters and never resolve', () => {
    const list = opening();
    list.push(ev({ t: 'attack', pid: 'b1', target: 'bram', name: 'Scimitar', mode: 'normal', dice: [15], mod: 3, damage: null }, PLAYER));
    list.push(ev(swing('bram', 'b1', 15, [5]), PLAYER));
    list.push(ev({ t: 'resolve', attack: seq, outcome: 'hit', amount: 50 }, PLAYER));
    const state = deriveState(list, authority);
    expect(state.attacks).toHaveLength(1);
    expect(state.attacks[0].outcome).toBe('pending');
  });
});

describe('action cards and results (G4)', () => {
  it('reads the optional ranged mark only on attacks', () => {
    expect(parseAttackOption({ name: 'Shortbow', toHit: 4, damage: '1d6+2', ranged: true })).toEqual({ name: 'Shortbow', toHit: 4, damage: '1d6+2', ranged: true });
    expect(parseAttackOption({ name: 'Scimitar', toHit: 4, damage: '1d6+2' })).toEqual({ name: 'Scimitar', toHit: 4, damage: '1d6+2' });
    expect(parseAttackOption({ name: 'Shortbow', toHit: 4, damage: '1d6+2', ranged: false })).toBeNull();
    expect(parseAttackOption({ name: 'Breath', toHit: 0, damage: '2d6', save: { ability: 'dex', dc: 12, half: true }, ranged: true })).toBeNull();
  });

  it('reads the optional weapon mastery only on attacks and only known ones', () => {
    expect(parseAttackOption({ name: 'Greataxe', toHit: 5, damage: '1d12+3', mastery: 'cleave' })).toEqual({ name: 'Greataxe', toHit: 5, damage: '1d12+3', mastery: 'cleave' });
    expect(parseAttackOption({ name: 'Greataxe', toHit: 5, damage: '1d12+3', mastery: 'smash' })).toBeNull();
    expect(parseAttackOption({ name: 'Greataxe', toHit: 5, damage: '1d12+3', mastery: 1 })).toBeNull();
    expect(parseAttackOption({ name: 'Breath', toHit: 0, damage: '2d6', save: { ability: 'dex', dc: 12, half: true }, mastery: 'push' })).toBeNull();
    expect(parseAttackOption({ name: 'Bless', toHit: 0, damage: null, effect: true, mastery: 'push' })).toBeNull();
  });

  it('keeps the d20s and the roll mode of an attack for its result card', () => {
    const list = opening();
    list.push(ev({ ...swing('bram', 'b1', 15, [5]), mode: 'advantage', dice: [6, 15] } as PublicEvent, PLAYER));
    const record = deriveState(list, authority).attacks[0];
    expect(record).toMatchObject({ dice: [6, 15], mode: 'advantage', natural: 15, total: 19 });
  });
});

describe('action economy (G5)', () => {
  it('reads the optional cost of options and action events', () => {
    expect(parseAttackOption({ name: 'Quick Bite', toHit: 4, damage: '1d4', cost: 'bonus' })).toEqual({ name: 'Quick Bite', toHit: 4, damage: '1d4', cost: 'bonus' });
    expect(parseAttackOption({ name: 'Scimitar', toHit: 4, damage: '1d6', cost: 'action' })).toBeNull();
    expect(parsePublicEvent({ ...swing('bram', 'b1', 15, [5]), cost: 'reaction' })).toMatchObject({ cost: 'reaction' });
    expect(parsePublicEvent({ ...swing('bram', 'b1', 15, [5]), cost: 'action' })).toBeNull();
    expect(parsePublicEvent({ ...swing('bram', 'b1', 15, [5]), cost: 'free' })).toBeNull();
    expect(parsePublicEvent({ t: 'effect', pid: 'bram', targets: [], name: 'Shield', cost: 'reaction' })).toMatchObject({ cost: 'reaction' });
    expect(parsePublicEvent({ t: 'saveact', pid: 'b1', targets: ['bram'], name: 'Gaze', ability: 'con', dc: 12, half: false, damage: null, cost: 'bonus' })).toMatchObject({ cost: 'bonus' });
  });

  it('marks the action of the turn, Bonus Actions and Reactions outside the turn as spent', () => {
    const list = opening();
    list.push(ev({ t: 'inits', rolls: [{ pid: 'bram', value: 15, dice: [11], mod: 4 }, { pid: 'b1', value: 10, dice: [9], mod: 1 }] }));
    list.push(ev({ t: 'turn', pid: 'bram', round: 1 }));
    list.push(ev(swing('bram', 'b1', 15, [5]), PLAYER));
    list.push(ev({ ...swing('bram', 'b1', 12, [3]), cost: 'bonus' } as PublicEvent, PLAYER));
    const first = deriveState(list, authority);
    expect(first.combatants.find((item) => item.pid === 'bram')?.spent).toEqual(['action', 'bonus']);
    expect(first.combatants.find((item) => item.pid === 'b1')?.spent).toEqual([]);
    // The bandit answers outside its turn: a Reaction
    list.push(ev({ ...swing('b1', 'bram', 14, [4], '1d6+2') }));
    list.push(ev({ t: 'turn', pid: 'b1', round: 1 }));
    const second = deriveState(list, authority);
    // Its own turn gives the bandit its Reaction back; Bram keeps what he used until his turn
    expect(second.combatants.find((item) => item.pid === 'b1')?.spent).toEqual([]);
    expect(second.combatants.find((item) => item.pid === 'bram')?.spent).toEqual(['action', 'bonus']);
    list.push(ev({ ...swing('bram', 'b1', 13, [2]) }, PLAYER));
    expect(deriveState(list, authority).combatants.find((item) => item.pid === 'bram')?.spent).toEqual(['action', 'bonus', 'reaction']);
    list.push(ev({ t: 'turn', pid: 'bram', round: 2 }));
    expect(deriveState(list, authority).combatants.find((item) => item.pid === 'bram')?.spent).toEqual([]);
  });

  it('ignores the cost of events that do not count', () => {
    const list = opening();
    list.push(ev({ t: 'turn', pid: 'bram', round: 1 }));
    // A player can't act for the bandit
    list.push(ev({ ...swing('b1', 'bram', 14, [4], '1d6+2') }, PLAYER));
    expect(deriveState(list, authority).combatants.find((item) => item.pid === 'b1')?.spent).toEqual([]);
  });
});
