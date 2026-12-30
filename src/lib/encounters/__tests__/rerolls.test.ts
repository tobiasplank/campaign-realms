import { describe, expect, it } from 'vitest';
import { en } from '../../../i18n/en';
import { describeEncounter } from '../describe';
import { parsePublicEvent, type DmEvent, type EncounterEvent, type PublicEvent } from '../events';
import { deriveState } from '../state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const OTHER = 'other-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const CORA = '01a24f67-bae7-77a8-bb61-c224b3b185b9';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER], [CORA, OTHER]]) };

let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM, scope: 'all' | 'gm' = 'all'): EncounterEvent => ({ seq: ++seq, authorId, scope, createdAt: '2026-12-16T10:00:00Z', event });

const opening = (): EncounterEvent[] => {
  seq = 0;
  return [
    ev({ t: 'start', title: 'Ambush' }),
    ev({
      t: 'join',
      combatants: [
        { pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM },
        { pid: 'cora', name: 'Cora', side: 'players', kind: 'pc', characterId: CORA },
        { pid: 'b1', name: 'Bandit 1', side: 'enemies', kind: 'monster' },
      ],
    }),
  ];
};

const swing = (d20: number): PublicEvent => ({ t: 'attack', pid: 'bram', target: 'b1', name: 'Warhammer', mode: 'normal', dice: [d20], mod: 4, damage: null, later: '1d8+2' });
const strike = (d20: number): PublicEvent => ({ t: 'attack', pid: 'b1', target: 'cora', name: 'Scimitar', mode: 'normal', dice: [d20], mod: 3, damage: { formula: '1d6+1', dice: [4], mod: 1 } });

describe('re-rolls in encounters (M9)', () => {
  it('parses the event strictly', () => {
    const event: PublicEvent = { t: 'reroll', attack: 3, target: 'b1', pid: 'bram', die: 17, keep: 'new' };
    expect(parsePublicEvent(event)).toEqual(event);
    expect(parsePublicEvent({ ...event, die: 21 } as PublicEvent)).toBeNull();
    expect(parsePublicEvent({ ...event, keep: 'better' } as unknown as PublicEvent)).toBeNull();
    expect(parsePublicEvent({ ...event, extra: 1 } as PublicEvent)).toBeNull();
  });

  it('replaces the own d20 while the attack waits, once per character', () => {
    const list = opening();
    list.push(ev(swing(3), PLAYER));
    const attack = seq;
    list.push(ev({ t: 'reroll', attack, target: 'b1', pid: 'bram', die: 20, keep: 'new' }, PLAYER));
    list.push(ev({ t: 'reroll', attack, target: 'b1', pid: 'bram', die: 1, keep: 'new' }, PLAYER));
    const record = deriveState(list, authority).attacks[0];
    expect(record).toMatchObject({ natural: 20, total: 24, critical: true, rerolls: [{ pid: 'bram', old: 3, die: 20, keep: 'new' }] });
  });

  it('keeps the old die when the trait says so and records the try', () => {
    const list = opening();
    list.push(ev(swing(12), PLAYER));
    list.push(ev({ t: 'reroll', attack: seq, target: 'b1', pid: 'bram', die: 5, keep: 'old' }, PLAYER));
    expect(deriveState(list, authority).attacks[0]).toMatchObject({ natural: 12, total: 16, rerolls: [{ old: 12, die: 5, keep: 'old' }] });
  });

  it('keeps an offer with both dice until one is picked', () => {
    const list = opening();
    list.push(ev(swing(9), PLAYER));
    const attack = seq;
    const roll = (die: number, keep: 'new' | 'old' | 'open'): PublicEvent => ({ t: 'reroll', attack, target: 'b1', pid: 'bram', die, keep });
    list.push(ev(roll(14, 'open'), PLAYER));
    expect(deriveState(list, authority).attacks[0]).toMatchObject({ natural: 9, total: 13, outcome: 'pending', rerolls: [{ old: 9, die: 14, keep: 'open' }] });
    // Neither another die nor another open one
    for (const event of [roll(20, 'open'), roll(20, 'new'), roll(14, 'open')]) list.push(ev(event, PLAYER));
    expect(deriveState(list, authority).attacks[0]).toMatchObject({ natural: 9, rerolls: [{ die: 14, keep: 'open' }] });
    list.push(ev(roll(14, 'new'), PLAYER));
    list.push(ev(roll(14, 'old'), PLAYER));
    const state = deriveState(list, authority);
    expect(state.attacks[0].rerolls).toEqual([{ pid: 'bram', old: 9, die: 14, keep: 'new' }]);
    expect(state.attacks[0]).toMatchObject({ natural: 14, total: 18 });
    const lines = describeEncounter(list, authority, { ...en.cockpitChat.encounter, ...en.fightLines }, {}, {}).map((line) => line.text);
    expect(lines).toContain('Bram re-rolls the d20: 9 or 14.');
    expect(lines).toContain('Bram re-rolls the d20 from 9 to 14 and keeps 14.');
  });

  it('lets the attacked character re-roll the attacker, not others or after the outcome', () => {
    const list = opening();
    list.push(ev(strike(18), DM));
    const attack = seq;
    list.push(ev({ t: 'reroll', attack, target: 'cora', pid: 'bram', die: 2, keep: 'new' }, PLAYER));
    list.push(ev({ t: 'reroll', attack, target: 'cora', pid: 'cora', die: 2, keep: 'new' }, PLAYER));
    expect(deriveState(list, authority).attacks[0]).toMatchObject({ natural: 18 });
    list.push(ev({ t: 'reroll', attack, target: 'cora', pid: 'cora', die: 2, keep: 'new' }, OTHER));
    expect(deriveState(list, authority).attacks[0]).toMatchObject({ natural: 2, total: 5, critical: false });

    const resolved = opening();
    resolved.push(ev(swing(4), PLAYER));
    const other = seq;
    resolved.push(ev({ t: 'resolve', attack: other, outcome: 'miss', amount: 0 }));
    resolved.push(ev({ t: 'reroll', attack: other, target: 'b1', pid: 'bram', die: 19, keep: 'new' }, PLAYER));
    expect(deriveState(resolved, authority).attacks[0]).toMatchObject({ natural: 4, outcome: 'miss' });
  });

  it('re-rolls a rolled save of the saver only', () => {
    const list = opening();
    list.push(ev({ t: 'saveact', pid: 'b1', targets: ['bram'], name: 'Spores', ability: 'con', dc: 13, half: true, damage: { formula: '2d6', dice: [3, 4], mod: 0 } }, DM));
    const act = seq;
    // Nothing to re-roll before the save is rolled
    list.push(ev({ t: 'reroll', attack: act, target: 'bram', pid: 'bram', die: 15, keep: 'new' }, PLAYER));
    list.push(ev({ t: 'save', act, pid: 'bram', mode: 'normal', dice: [6], mod: 2 }, PLAYER));
    list.push(ev({ t: 'reroll', attack: act, target: 'bram', pid: 'bram', die: 15, keep: 'new' }, PLAYER));
    const state = deriveState(list, authority);
    expect(state.attacks[0].save).toMatchObject({ natural: 15, total: 17 });
    const lines = describeEncounter(list, authority, { ...en.cockpitChat.encounter, ...en.fightLines }, {}, {});
    expect(lines.some((line) => line.text === 'Bram re-rolls the d20 from 6 to 15 and keeps 15.')).toBe(true);
  });
});
