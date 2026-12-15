import { describe, expect, it } from 'vitest';
import { damageRoll, rollAttack } from '../actions';
import { parsePublicEvent, type DmEvent, type EncounterEvent, type PublicEvent } from '../events';
import { deriveState } from '../state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const OTHER = 'other-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER]]) };

let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM, scope: 'all' | 'gm' = 'all'): EncounterEvent => ({ seq: ++seq, authorId, scope, createdAt: '2026-12-15T10:00:00Z', event });

const opening = (): EncounterEvent[] => {
  seq = 0;
  return [
    ev({ t: 'start', title: 'Ambush' }),
    ev({ t: 'join', combatants: [{ pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM }, { pid: 'b1', name: 'Bandit 1', side: 'enemies', kind: 'monster' }] }),
    ev({ t: 'stats', entries: [{ pid: 'b1', ac: 12, hpMax: 20, initMod: 1, attacks: [] }] }, DM, 'gm'),
  ];
};

const swing = (d20: number): PublicEvent => ({ t: 'attack', pid: 'bram', target: 'b1', name: 'Warhammer', mode: 'normal', dice: [d20], mod: 4, damage: null, later: '1d8+2' });
const hp = (list: EncounterEvent[]) => deriveState(list, authority).combatants.find((item) => item.pid === 'b1')?.hp?.hp;

describe('damage after the hit (G4)', () => {
  it('parses attacks that roll the damage later and the damage event', () => {
    expect(parsePublicEvent(swing(15))).toEqual(swing(15));
    expect(parsePublicEvent({ ...swing(15), damage: { formula: '1d8+2', dice: [5], mod: 2 } } as PublicEvent)).toBeNull();
    expect(parsePublicEvent({ ...swing(15), later: 'lots' } as PublicEvent)).toBeNull();
    expect(parsePublicEvent({ t: 'dmg', attack: 4, target: 'b1', damage: { formula: '1d8+2', dice: [5], mod: 2 } })).not.toBeNull();
    expect(parsePublicEvent({ t: 'dmg', attack: 4, target: 'b1', damage: { formula: '1d8+2', dice: [5, 6], mod: 2 } })).not.toBeNull();
    expect(parsePublicEvent({ t: 'dmg', attack: 4, target: 'b1', damage: { formula: '1d8+2', dice: [5], mod: 2 }, extra: 1 } as PublicEvent)).toBeNull();
  });

  it('rolls only the attack, then the damage with doubled dice on a Critical Hit', () => {
    const attack = rollAttack('bram', 'b1', { name: 'Warhammer', toHit: 4, damage: '1d8+2' }, 'normal', {}, (sides) => sides, true);
    expect(attack).toMatchObject({ damage: null, later: '1d8+2', dice: [20] });
    const event = damageRoll({ seq: 7, target: 'b1', later: '1d8+2', critical: true }, () => 1);
    expect(event).toEqual({ t: 'dmg', attack: 7, target: 'b1', damage: { formula: '1d8+2', dice: [1, 1], mod: 2 } });
    expect(damageRoll({ seq: 7, target: 'b1', critical: false })).toBeNull();
  });

  it('counts the damage once the hit stands, whichever comes first', () => {
    const list = opening();
    list.push(ev(swing(15), PLAYER));
    const attack = seq;
    list.push(ev({ t: 'resolve', attack, outcome: 'hit', amount: 0 }));
    expect(deriveState(list, authority).attacks[0]).toMatchObject({ outcome: 'hit', later: '1d8+2', applied: 0 });
    list.push(ev({ t: 'dmg', attack, target: 'b1', damage: { formula: '1d8+2', dice: [5], mod: 2 } }, PLAYER));
    expect(hp(list)).toBe(13);
    // A second damage roll for the same attack changes nothing
    list.push(ev({ t: 'dmg', attack, target: 'b1', damage: { formula: '1d8+2', dice: [8], mod: 2 } }, PLAYER));
    expect(hp(list)).toBe(13);
    expect(deriveState(list, authority).attacks[0]).toMatchObject({ damage: 7, applied: 7, rolledLater: true });
  });

  it('rejects damage from others, on misses, with the wrong formula or dice count', () => {
    const list = opening();
    list.push(ev(swing(20), PLAYER));
    const attack = seq;
    list.push(ev({ t: 'resolve', attack, outcome: 'hit', amount: 0 }));
    list.push(ev({ t: 'dmg', attack, target: 'b1', damage: { formula: '1d8+2', dice: [8, 8], mod: 2 } }, OTHER));
    list.push(ev({ t: 'dmg', attack, target: 'b1', damage: { formula: '2d8+2', dice: [8, 8], mod: 2 } }, PLAYER));
    list.push(ev({ t: 'dmg', attack, target: 'b1', damage: { formula: '1d8+2', dice: [8], mod: 2 } }, PLAYER));
    expect(hp(list)).toBe(20);
    list.push(ev({ t: 'dmg', attack, target: 'b1', damage: { formula: '1d8+2', dice: [3, 4], mod: 2 } }, PLAYER));
    expect(hp(list)).toBe(11);

    const missed = opening();
    missed.push(ev(swing(3), PLAYER));
    const other = seq;
    missed.push(ev({ t: 'resolve', attack: other, outcome: 'miss', amount: 0 }));
    missed.push(ev({ t: 'dmg', attack: other, target: 'b1', damage: { formula: '1d8+2', dice: [8], mod: 2 } }, PLAYER));
    expect(hp(missed)).toBe(20);
  });
});
