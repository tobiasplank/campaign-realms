import { describe, expect, it } from 'vitest';
import { entryReady, lobbyEntries } from '../lobby';
import type { Combatant } from '../state';
import { deriveState } from '../state';
import { parsePublicEvent, type EncounterEvent, type PublicEvent } from '../events';

const c = (over: Partial<Combatant>): Combatant => ({ pid: 'x', name: 'X', side: 'enemies', kind: 'monster', image: null, initiative: 10, ...over }) as Combatant;

describe('lobbyEntries', () => {
  const wolfPicture = { srd: 'monsters/wolf.webp' };
  const all = [
    c({ pid: 'a', name: 'Bram', side: 'players', kind: 'pc', characterId: 'c1', initiative: null }),
    c({ pid: 'b', name: 'Tamsin', side: 'players', kind: 'pc', characterId: 'c2' }),
    c({ pid: 'w1', name: 'Wolf 1', image: wolfPicture }),
    c({ pid: 'g', name: 'Goblin Boss' }),
    c({ pid: 'w2', name: 'Wolf 2', image: wolfPicture }),
    c({ pid: 'w3', name: 'Wolf 3', image: wolfPicture, initiative: null }),
    c({ pid: 'n', name: 'Merchant', side: 'neutral', kind: 'npc' }),
  ];

  it('keeps player characters apart and groups equal monsters with their count', () => {
    expect(lobbyEntries(all, 'friend').map((entry) => [entry.name, entry.members.length])).toEqual([
      ['Bram', 1],
      ['Tamsin', 1],
    ]);
    expect(lobbyEntries(all, 'foe').map((entry) => [entry.name, entry.members.length])).toEqual([
      ['Wolf', 3],
      ['Goblin Boss', 1],
    ]);
    expect(lobbyEntries(all, 'neutral').map((entry) => entry.name)).toEqual(['Merchant']);
  });

  it('separates equal names with other pictures, sides or kinds', () => {
    const mixed = [c({ pid: '1', name: 'Wolf 1' }), c({ pid: '2', name: 'Wolf 2', image: wolfPicture }), c({ pid: '3', name: 'Wolf 3', side: 'neutral' }), c({ pid: '4', name: 'Wolf 4', kind: 'npc' })];
    expect(lobbyEntries(mixed, 'foe').map((entry) => entry.name)).toEqual(['Wolf 1', 'Wolf 2', 'Wolf 4']);
  });

  it('counts a group ready only when every member has rolled', () => {
    const [wolves] = lobbyEntries(all, 'foe');
    expect(entryReady(wolves!)).toBe(false);
    expect(entryReady(lobbyEntries(all, 'foe')[1]!)).toBe(true);
  });
});

describe('the wish to flee in the lobby (plan 20261220 phase 8)', () => {
  const DM = 'dm-user';
  const PLAYER = 'player-user';
  const OTHER = 'other-user';
  const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
  const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER]]) };
  let seq = 0;
  const ev = (event: PublicEvent, authorId = DM): EncounterEvent => ({ seq: ++seq, authorId, scope: 'all', createdAt: '2026-12-21T10:00:00Z', event });
  const opening = () => [
    ev({ t: 'start', title: 'Woods' }),
    ev({ t: 'join', combatants: [{ pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM }, { pid: 'w1', name: 'Wolf', side: 'enemies', kind: 'monster' }] }),
    ev({ t: 'inits', rolls: [{ pid: 'w1', value: 12, dice: [10], mod: 2 }] }),
    ev({ t: 'init', pid: 'bram', value: 8, dice: [6], mod: 2 }, PLAYER),
  ];
  const bram = (events: EncounterEvent[]) => deriveState(events, authority).combatants.find((item) => item.pid === 'bram');

  it('parses only its own shape', () => {
    expect(parsePublicEvent({ t: 'flee', pid: 'bram', on: true })).toEqual({ t: 'flee', pid: 'bram', on: true });
    expect(parsePublicEvent({ t: 'flee', pid: 'bram' })).toBeNull();
    expect(parsePublicEvent({ t: 'flee', pid: 'bram', on: 'yes' })).toBeNull();
    expect(parsePublicEvent({ t: 'flee', pid: 'bram', on: true, extra: 1 })).toBeNull();
  });

  it('lets the owner wish and take it back before the first turn, nobody else', () => {
    expect(bram([...opening(), ev({ t: 'flee', pid: 'bram', on: true }, PLAYER)])?.flees).toBe(true);
    expect(bram([...opening(), ev({ t: 'flee', pid: 'bram', on: true }, PLAYER), ev({ t: 'flee', pid: 'bram', on: false }, PLAYER)])?.flees).toBe(false);
    expect(bram([...opening(), ev({ t: 'flee', pid: 'bram', on: true }, OTHER)])?.flees).toBe(false);
    // Monsters never wish to flee this way
    expect(deriveState([...opening(), ev({ t: 'flee', pid: 'w1', on: true })], authority).combatants.find((item) => item.pid === 'w1')?.flees).toBe(false);
  });

  it('counts no more once the fight runs', () => {
    expect(bram([...opening(), ev({ t: 'turn', pid: 'w1', round: 1 }), ev({ t: 'flee', pid: 'bram', on: true }, PLAYER)])?.flees).toBe(false);
  });
});
