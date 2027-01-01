/** What a fight says about NPCs whose author is gone and whom no DM confirmed yet */
import { describe, expect, it, vi } from 'vitest';
import { de } from '../../../i18n/de';
import type { NpcCombatInput } from '../../../lib/encounters/npcCombatStats';

const former = vi.hoisted(() => ({ sheet: 'unconfirmed', state: 'confirmed' }));
vi.mock('../../../lib/npcs/client', () => ({
  fetchNpcs: async () => ({ records: ['a', 'b'].map((id) => ({ id, settings: { combat: 'build' }, sections: {} })) }),
  openNpcSection: async (_record: unknown, section: 'sheet' | 'state') => (section === 'state' ? { ok: true, value: {}, former: { state: former.state } } : { ok: former.sheet === 'unconfirmed', value: {}, former: { state: former.sheet } }),
  openNpcSectionWith: async () => ({ ok: false }),
}));

const doubts = vi.hoisted(() => ({ found: new Map<string, unknown>() }));
vi.mock('../../../lib/npcs/formerCheck', () => ({ npcDoubts: async () => doubts.found }));

const { loadFightStats } = await import('../npcGear');
const load = (npcIds: string[]) => loadFightStats(de, new Map([['npc:a', 'Hale']]), { campaignId: 'c', keys: {}, locale: 'de', npcIds } as unknown as NpcCombatInput);

describe('NPCs nobody confirmed', () => {
  it('have no values, and only those of the fight are told', async () => {
    const { stats, unconfirmed } = await load(['a']);
    expect(stats.size).toBe(0);
    expect(unconfirmed).toMatch(/^Hale: /);
  });

  it('name the value that can not be right', async () => {
    doubts.found = new Map([['a', { kind: 'statblock', hitPoints: { average: 900, formula: '8d8+16', min: 24, max: 80 } }]]);
    expect((await load(['a'])).unconfirmed).toContain(': Hale (Trefferpunkte 900). ');
    doubts.found = new Map();
  });

  it('are told also when only what happened to them is open, and not otherwise', async () => {
    former.sheet = 'confirmed';
    expect((await load(['a'])).unconfirmed).toBeUndefined();
    former.state = 'unconfirmed';
    expect((await load(['a'])).unconfirmed).toMatch(/^Hale: /);
  });
});
