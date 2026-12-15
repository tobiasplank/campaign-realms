import { describe, expect, it } from 'vitest';
import { entryReady, lobbyEntries } from '../lobby';
import type { Combatant } from '../state';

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
