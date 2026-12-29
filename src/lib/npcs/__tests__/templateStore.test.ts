import { beforeEach, describe, expect, it, vi } from 'vitest';
import monsterTable from '../../../data/srd/5.2.1/monsters.json';
import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { parseContentData } from '../../srd/schema';
import { allResting } from '../blockUses';
import { valuesPrint } from '../given';
import type { NpcBase } from '../secret';
import { npcsLike, saveTemplate, TemplateMoved } from '../templateStore';
import type { NpcListResponse } from '../wire';

const server = vi.hoisted(() => ({ entries: [] as unknown[], saved: [] as { kind: string; visibility: string; payload: { name: unknown; data: Record<string, unknown> } }[], bases: [] as { npcId: string; base: unknown }[], assigned: {} as Record<string, string> }));
vi.mock('../../campaignContent/library', () => ({ loadCampaignLibrary: async () => ({ entries: server.entries }), saveWithRetry: (save: () => unknown) => save() }));
vi.mock('../../campaignContent/client', () => ({ saveCampaignContent: async (_: unknown, input: (typeof server.saved)[number]) => void server.saved.push(input) }));
vi.mock('../secretStore', () => ({ npcsWithBase: async () => server.bases }));
vi.mock('../client', () => ({
  openNpcSection: async ({ id }: { id: string }) => ({ ok: true, value: { name: `NPC ${id}` } }),
  openNpcSectionWith: async ({ id }: { id: string }) => (server.assigned[id] ? { ok: true, value: { assigned: server.assigned[id] } } : { ok: false, reason: 'damaged' }),
}));

const ID = '0193a1b2-0000-7000-8000-00000000c0de';
const ref = `campaign:${ID}`;
const captain = parseContentData('monster', monsterTable.find((row) => row.slug === 'bandit-captain')!.data)!;
const keys = {} as CampaignKeys;
const dm = {} as Identity;
const store = (data: unknown, kind = 'creature') => (server.entries = [{ id: ID, kind, handle: { visibility: 'gm' }, payload: { name: { de: 'Hauptmann' }, data } }]);
const next = { ...captain, armorClass: 17 };
const save = async (shown = captain) => saveTemplate('c', ref, next, await valuesPrint(shown), keys, dm);

beforeEach(() => Object.assign(server, { entries: [], saved: [], bases: [], assigned: {} }));

describe('writing values back to the creature', () => {
  it('replaces its values and nothing else', async () => {
    store(captain);
    expect(await save()).toBe(await valuesPrint(next));
    expect(server.saved).toMatchObject([{ kind: 'creature', visibility: 'gm', payload: { name: { de: 'Hauptmann' }, data: next } }]);
  });

  it('keeps what else DM roles note about a commoner', async () => {
    store({ part: 'gm', profile: 'p', secrets: 'Is a spy.', statBlock: captain }, 'commoner');
    await save();
    expect(server.saved[0].payload.data).toEqual({ part: 'gm', profile: 'p', secrets: 'Is a spy.', statBlock: next });
  });

  it('says nothing there about what rests at the NPC', async () => {
    store(captain);
    await saveTemplate('c', ref, allResting(next), await valuesPrint(captain), keys, dm);
    expect(server.saved[0].payload.data).toEqual(next);
  });

  it('writes nothing over a state nobody has seen, and nothing twice', async () => {
    store({ ...captain, armorClass: 12 });
    await expect(save()).rejects.toThrow(TemplateMoved);
    server.entries = [];
    await expect(save()).rejects.toThrow(TemplateMoved);
    store(next);
    expect(await save()).toBe(await valuesPrint(next));
    expect(server.saved).toEqual([]);
  });

  it('never writes to an SRD creature', async () => {
    store(captain);
    await expect(saveTemplate('c', 'srd:bandit-captain', next, await valuesPrint(captain), keys, dm)).rejects.toThrow(TemplateMoved);
    expect(server.saved).toEqual([]);
  });
});

it('names the other NPCs that still have its values', async () => {
  const base = (assigned: string): NpcBase => ({ assigned, ref });
  server.bases = ['a', 'b', 'c', 'd'].map((npcId) => ({ npcId, base: base(`${npcId}1`) }));
  // b has got other values since, c can't be read, d is the one that is saved
  server.assigned = { a: 'a1', b: 'b2', d: 'd1' };
  const list = { records: ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, settings: { combat: 'statblock' } })) } as unknown as NpcListResponse;
  expect(await npcsLike('c', ref, 'd', list, keys, dm)).toEqual(['NPC a']);
});
