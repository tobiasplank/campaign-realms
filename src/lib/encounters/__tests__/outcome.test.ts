import { describe, expect, it } from 'vitest';
import { parsePublicEvent, type EncounterEvent, type PublicEvent, type DmEvent } from '../events';
import { decidedResult, deriveState } from '../state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER]]) };
let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM): EncounterEvent => ({ seq: ++seq, authorId, scope: 'all', createdAt: '2026-12-13T10:00:00Z', event });

const fight = (): EncounterEvent[] => [
  ev({ t: 'start', title: 'Bridge' }),
  ev({ t: 'join', combatants: [{ pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM }, { pid: 'g1', name: 'Goblin', side: 'enemies', kind: 'monster' }] }),
  ev({ t: 'inits', rolls: [{ pid: 'g1', value: 15, dice: [14], mod: 1 }] }),
  ev({ t: 'init', pid: 'bram', value: 12, dice: [10], mod: 2 }, PLAYER),
];

describe('end of a fight', () => {
  it('waits while the fight is open or still in the lobby', () => {
    expect(decidedResult(deriveState(fight(), authority))).toBeNull();
    expect(decidedResult(deriveState([...fight(), ev({ t: 'health', pid: 'g1', state: 'defeated' })], authority))).toBeNull();
  });

  it('sees a victory when every opponent is defeated', () => {
    const events = [...fight(), ev({ t: 'turn', pid: 'g1', round: 1 }), ev({ t: 'health', pid: 'g1', state: 'defeated' })];
    expect(decidedResult(deriveState(events, authority))).toBe('victory');
  });

  it('sees a defeat when more than half of the player characters give up; only owners give up', () => {
    const base = [...fight(), ev({ t: 'turn', pid: 'g1', round: 1 })];
    expect(decidedResult(deriveState([...base, ev({ t: 'giveup', pid: 'bram', on: true }, 'someone-else')], authority))).toBeNull();
    const state = deriveState([...base, ev({ t: 'giveup', pid: 'bram', on: true }, PLAYER)], authority);
    expect(state.combatants.find((item) => item.pid === 'bram')?.gaveUp).toBe(true);
    expect(decidedResult(state)).toBe('defeat');
    expect(decidedResult(deriveState([...base, ev({ t: 'giveup', pid: 'bram', on: true }, PLAYER), ev({ t: 'giveup', pid: 'bram', on: false }, PLAYER)], authority))).toBeNull();
  });

  it('keeps the result of the end', () => {
    expect(deriveState([...fight(), ev({ t: 'end', result: 'victory' })], authority).result).toBe('victory');
    expect(parsePublicEvent({ t: 'end', result: 'draw' })).toBeNull();
    expect(parsePublicEvent({ t: 'end' })).toEqual({ t: 'end' });
  });
});

describe('save actions and effects', () => {
  const started = () => [...fight(), ev({ t: 'stats', entries: [{ pid: 'g1', ac: 12, hpMax: 20, initMod: 1 }] }), ev({ t: 'turn', pid: 'g1', round: 1 })].map((item, index, list) => (item.event.t === 'stats' ? { ...item, scope: 'gm' as const } : list[index]));

  it('lets targets save and settles half damage; only the target owner rolls', () => {
    const opening = started();
    const act = ev({ t: 'saveact', pid: 'g1', targets: ['bram'], name: 'Breath', ability: 'dex', dc: 13, half: true, damage: { formula: '2d6', dice: [4, 6], mod: 0 } });
    const base = [...opening, act];
    let state = deriveState(base, authority);
    expect(state.attacks[0]).toMatchObject({ kind: 'save', damage: 10, outcome: 'pending', save: { total: null } });
    // Someone else can't roll Bram's save
    state = deriveState([...base, ev({ t: 'save', act: act.seq, pid: 'bram', mode: 'normal', dice: [15], mod: 2 }, 'intruder')], authority);
    expect(state.attacks[0].save?.total).toBeNull();
    const saved = ev({ t: 'save', act: act.seq, pid: 'bram', mode: 'normal', dice: [15], mod: 2 }, PLAYER);
    state = deriveState([...base, saved], authority);
    expect(state.attacks[0].save?.total).toBe(17);
    // A second roll is ignored
    state = deriveState([...base, saved, ev({ t: 'save', act: act.seq, pid: 'bram', mode: 'normal', dice: [1], mod: 2 }, PLAYER)], authority);
    expect(state.attacks[0].save?.total).toBe(17);
    state = deriveState([...base, saved, ev({ t: 'resolve', attack: act.seq, target: 'bram', outcome: 'half', amount: 5 })], authority);
    expect(state.attacks[0]).toMatchObject({ outcome: 'half', applied: 5 });
    expect(state.pcEffects.at(-1)).toMatchObject({ change: 'damage', amount: 5 });
  });

  it('heals at once, starts concentration and takes back with void', () => {
    const opening = started();
    const effect = ev({ t: 'effect', pid: 'bram', targets: ['bram'], name: 'Cure Wounds', heal: { formula: '2d8+3', dice: [5, 4], mod: 3 }, level: 1, conc: true }, PLAYER);
    let state = deriveState([...opening, effect], authority);
    expect(state.attacks[0]).toMatchObject({ kind: 'effect', heals: true, applied: 12, outcome: 'hit' });
    expect(state.pcEffects.at(-1)).toMatchObject({ change: 'heal', amount: 12 });
    expect(state.combatants.find((item) => item.pid === 'bram')?.concentrating).toBe(true);
    state = deriveState([...opening, effect, ev({ t: 'resolve', attack: effect.seq, target: 'bram', outcome: 'void', amount: 0, override: true })], authority);
    // Taken back: the one healing effect counts nothing any more (S4)
    expect(state.pcEffects.filter((item) => item.attack)).toEqual([expect.objectContaining({ seq: effect.seq, change: 'heal', amount: 0 })]);
  });

  it('applies automatic damage of a player on a monster at once; DM roles undo or correct it (G3)', () => {
    const opening = started();
    const effect = ev({ t: 'effect', pid: 'bram', targets: ['g1'], name: 'Magic Missile', damage: { formula: '1d4+1', dice: [3], mod: 1 } }, PLAYER);
    let state = deriveState([...opening, effect], authority);
    expect(state.combatants.find((item) => item.pid === 'g1')?.hp?.hp).toBe(16);
    expect(state.attacks[0]).toMatchObject({ kind: 'effect', outcome: 'hit', damage: 4, applied: 4 });
    // The player can't take it back; a DM role can
    state = deriveState([...opening, effect, ev({ t: 'resolve', attack: effect.seq, target: 'g1', outcome: 'void', amount: 0, override: true }, PLAYER)], authority);
    expect(state.combatants.find((item) => item.pid === 'g1')?.hp?.hp).toBe(16);
    state = deriveState([...opening, effect, ev({ t: 'resolve', attack: effect.seq, target: 'g1', outcome: 'void', amount: 0, override: true })], authority);
    expect(state.combatants.find((item) => item.pid === 'g1')?.hp?.hp).toBe(20);
    state = deriveState([...opening, effect, ev({ t: 'resolve', attack: effect.seq, target: 'g1', outcome: 'half', amount: 2, override: true })], authority);
    expect(state.combatants.find((item) => item.pid === 'g1')?.hp?.hp).toBe(18);
    // A forged effect for a character the author doesn't own changes nothing
    state = deriveState([...opening, ev({ t: 'effect', pid: 'bram', targets: ['g1'], name: 'Magic Missile', damage: { formula: '1d4+1', dice: [3], mod: 1 } }, 'someone-else')], authority);
    expect(state.combatants.find((item) => item.pid === 'g1')?.hp?.hp).toBe(20);
  });

  it("applies a player's heal on another player's character at once, but not damage on it or heals on monsters", () => {
    const opening = [...started(), ev({ t: 'join', combatants: [{ pid: 'tam', name: 'Tam', side: 'players', kind: 'pc', characterId: 'tam-character' }] })];
    const withTam = { ...authority, owners: new Map([...authority.owners, ['tam-character', 'other-player']]) };
    const heal = { formula: '1d4', dice: [3], mod: 0 };
    const outcomeOf = (event: PublicEvent) => deriveState([...opening, ev(event, 'other-player')], withTam).attacks[0]?.outcome;
    expect(outcomeOf({ t: 'effect', pid: 'tam', targets: ['bram'], name: 'Healing Word', heal })).toBe('hit');
    expect(outcomeOf({ t: 'effect', pid: 'tam', targets: ['bram'], name: 'Magic Missile', damage: heal })).toBe('pending');
    expect(outcomeOf({ t: 'effect', pid: 'tam', targets: ['g1'], name: 'Healing Word', heal })).toBe('pending');
    expect(parsePublicEvent({ t: 'effect', pid: 'a', targets: [], name: 'X', damage: { formula: '1d4', dice: [2], mod: 0 } })).toBeNull();
    expect(parsePublicEvent({ t: 'saveact', pid: 'a', targets: ['b'], name: 'X', ability: 'dex', dc: 12, half: false, damage: { formula: '1d4', dice: [9], mod: 0 } })).toBeNull();
  });
});
