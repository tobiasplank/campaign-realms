/** Storing given values: the sheet first; without the note the NPC is complete */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const server = vi.hoisted(() => ({ steps: [] as unknown[], fails: '', records: [] as unknown[] }));
vi.mock('../client', () => ({
  fetchNpcs: async () => ({ records: server.records }),
}));
vi.mock('../saving', () => ({
  saveNpcSheet: async () => void server.steps.push('build'),
  saveNpcStatBlock: async (_record: unknown, sheet: unknown) => {
    if (server.fails === 'sheet') throw new Error('refused');
    server.steps.push(sheet);
  },
}));
vi.mock('../secretStore', () => ({
  saveNpcBase: async (_campaign: string, _npc: string, base: unknown) => {
    if (server.fails === 'base') throw new Error('refused');
    server.steps.push(base);
  },
}));
vi.mock('../../srd/entries', () => ({ srdEntries: async () => new Map() }));

import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import type { MonsterData } from '../../srd/schema';
import { giveNpcValues, readyCombat } from '../giveStore';
import { npcStatBlockSheet } from '../statBlock';
import type { NpcListResponse, NpcRecord } from '../wire';

const NPC = '0193a1b2-0000-7000-8000-00000000c0de';
const record = { id: NPC, campaignId: 'c' } as NpcRecord;
const keys = {} as CampaignKeys;
const identity = {} as Identity;
const data = { armorClass: 13, sections: {} } as unknown as MonsterData;
const sheet = npcStatBlockSheet({ en: 'Wolf' }, data, 'srd', NPC);
const base = { assigned: NPC, ref: 'srd:wolf' };
const give = (of: typeof base | null) => giveNpcValues(record, { sheet, base: of }, null, false, {} as NpcListResponse, keys, identity);

beforeEach(() => {
  Object.assign(server, { steps: [], fails: '', records: [record] });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('storing given values', () => {
  it('writes the sheet, then the creature; unknown ones take an older away', async () => {
    await give(base);
    await give(null);
    expect(server.steps).toEqual([sheet, base, sheet, null]);
  });

  it('is done without the creature, and writes none without the sheet', async () => {
    server.fails = 'base';
    await give(base);
    expect(server.steps).toEqual([sheet]);
    Object.assign(server, { fails: 'sheet', steps: [] });
    await expect(give(base)).rejects.toThrow('refused');
    expect(server.steps).toEqual([]);
  });

  it("gives a new NPC its commoner's values and names the row they stand in", async () => {
    const store = await readyCombat({ kind: 'statblock', ref: `campaign:${NPC}`, name: { en: 'Mara' }, data });
    expect(server.steps).toEqual([]);
    await store('c', NPC, keys, identity);
    expect(server.steps).toMatchObject([{ source: 'commoner', statBlock: { armorClass: 13 } }, { ref: `campaign:${NPC}` }]);
    const [given, noted] = server.steps as [typeof sheet, typeof base];
    expect(given.assigned).toBe(noted.assigned);
  });
});
