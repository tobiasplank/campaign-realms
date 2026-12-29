import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NpcStatBlockSheet } from '../../../src/lib/npcs/statBlock';
import type { Candidate } from '../../../src/lib/npcs/statBlockSources';
import type { NpcRecord } from '../../../src/lib/npcs/wire';
import { runCancellable } from '../cancel';
import type { ToolContext } from '../tools/context';
import { findStatBlock, npcLine, npcStory, NPC_STORY_FIELDS, npcTools, shownNpcs, statBlockText, unfinishedNpc } from '../tools/npcs';

/** A campaign server that keeps what the tools store, in plain values */
const server = vi.hoisted(() => ({
  records: [] as { id: string; publicId: string; status: string; ownerId: string; updatedAt: string; keyVersion: number; settings: Record<string, unknown>; sections: Record<string, unknown> }[],
  /** The writes that fail, by name */
  failing: new Set<string>(),
  onWrite: null as null | ((step: string) => void),
}));

vi.mock('../../../src/lib/npcs/client', () => {
  const write = (step: string) => {
    server.onWrite?.(step);
    if (server.failing.has(step)) throw new Error(`refused ${step}`);
  };
  const find = (id: string) => {
    const record = server.records.find((entry) => entry.id === id);
    if (!record) throw new Error('gone');
    return record;
  };
  const open = async (record: { sections: Record<string, unknown> }, section: string) => (record.sections[section] === undefined ? { ok: false, reason: 'missing' } : { ok: true, value: record.sections[section], handle: { revision: 1 } });
  return {
    fetchNpcs: async () => ({ records: structuredClone(server.records), signers: {}, dmIds: [], memberKeys: {} }),
    npcCard: (name: string, role: string) => ({ name, classLabel: role }),
    createNpcRow: async () => {
      write('row');
      const id = `01a240e4-26d7-79b3-b850-00000000000${server.records.length}`;
      server.records.push({ id, publicId: `npc${server.records.length}`, status: 'draft', ownerId: '01a240ba-49b1-7b35-aa51-8d1cce39a2ff', updatedAt: new Date().toISOString(), keyVersion: 1, settings: { revealed: false, controllerId: null, canPlay: false, combat: 'none' }, sections: {} });
      return { id, publicId: `npc${server.records.length - 1}`, keyVersion: 1 };
    },
    nextNpcHandle: async () => ({ revision: 0 }),
    openNpcSection: open,
    openNpcSectionWith: open,
    saveNpcSection: async (_campaign: string, id: string, section: string, value: unknown) => {
      write(section);
      find(id).sections[section] = value;
    },
    completeNpc: async (_campaign: string, id: string) => {
      write('status');
      find(id).status = 'complete';
    },
    saveNpcStatBlock: async (record: { id: string }, sheet: unknown) => {
      write('sheet');
      find(record.id).sections.sheet = sheet;
      write('state');
      find(record.id).sections.state = {};
      find(record.id).settings.combat = 'statblock';
    },
  };
});
vi.mock('../../../src/lib/campaignContent/library', () => ({ loadCampaignLibrary: async () => ({}) }));
vi.mock('../../../src/lib/companions/creatures', () => ({ loadMonsterIndex: async () => [{}] }));
vi.mock('../../../src/lib/npcs/statBlock', () => ({ parseNpcStatBlockSheet: (value: unknown) => value }));
vi.mock('../../../src/lib/npcs/statBlockSources', () => ({
  campaignCandidates: async () => [],
  srdCandidates: () => ['wolf', 'bear'].map((slug) => ({ key: `srd:${slug}`, names: [slug] })),
  copiedStatBlock: async ({ key }: { key: string }) => ({ of: key }),
}));

const ID = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const MEMBER = '01a240ba-49b1-7b35-aa51-8d1cce39a2ff';

const candidate = (key: string, ...names: string[]): Candidate => ({ key, source: key.startsWith('srd:') ? 'srd' : 'creature', label: names[0], names, challengeRating: 1, load: async () => null });
const CANDIDATES = [candidate(`creature:${ID}`, 'Marsh Guard', 'Marschwache'), candidate(`commoner:${MEMBER}`, 'Wolf'), candidate('srd:bandit-captain', 'Bandit Captain', 'Banditenhauptmann'), candidate('srd:wolf', 'Wolf')];

describe('NPC tools (plan MCP server)', () => {
  it('takes the story without its secrets', () => {
    expect(NPC_STORY_FIELDS).not.toContain('secrets');
    expect(npcStory({ story: { ideals: 'Order' } }).fields).toMatchObject({ ideals: 'Order', backstory: '', secrets: '' });
    expect(npcStory({}).fields.secrets).toBe('');
    expect(() => npcStory({ story: { secrets: 'x' } })).toThrow(/plan_write/);
    expect(() => npcStory({ story: { hobby: 'x' } })).toThrow();
    expect(() => npcStory({ story: 'x' })).toThrow();
    expect(() => npcStory({ story: { ideals: 'x'.repeat(4001) } })).toThrow();
  });

  it('finds a stat block by key, id, slug or name', () => {
    expect(findStatBlock(CANDIDATES, ID).key).toBe(`creature:${ID}`);
    expect(findStatBlock(CANDIDATES, 'marschwache').key).toBe(`creature:${ID}`);
    expect(findStatBlock(CANDIDATES, 'bandit-captain').key).toBe('srd:bandit-captain');
    expect(findStatBlock(CANDIDATES, 'Bandit Captain').key).toBe('srd:bandit-captain');
    expect(findStatBlock(CANDIDATES, `commoner:${MEMBER}`).key).toBe(`commoner:${MEMBER}`);
  });

  it('writes nothing for an unknown stat block and asks when a name fits several', () => {
    expect(() => findStatBlock(CANDIDATES, 'Nobody')).toThrow(/Nothing was written/);
    const twins = [candidate(`creature:${ID}`, 'Night Hound'), candidate(`creature:${MEMBER}`, 'Night Hound')];
    expect(() => findStatBlock(twins, 'Night Hound')).toThrow(new RegExp(`creature:${ID}, creature:${MEMBER}`));
  });

  it('lists what the players know and who runs the NPC', () => {
    const record = (settings: Partial<NpcRecord['settings']>) => ({ id: ID, settings: { revealed: false, controllerId: null, canPlay: false, combat: 'none', ...settings } }) as NpcRecord;
    expect(npcLine({ record: record({}), name: 'Mara', role: 'Baker' }, MEMBER, true)).toBe(`- ${ID} "Mara" (Baker, hidden from the players, no combat values)`);
    expect(npcLine({ record: record({ revealed: true, controllerId: MEMBER, combat: 'statblock' }), name: null, role: '' }, MEMBER, true)).toBe(`- ${ID} (name not readable) (known to the players, stat block, assigned to this member)`);
    expect(npcLine({ record: record({ revealed: true, combat: 'build' }), name: 'Mara', role: '' }, MEMBER, false)).toBe(`- ${ID} "Mara" (known to the players)`);
    const hidden = { record: record({}), name: null, role: '' };
    expect([shownNpcs([hidden], false), shownNpcs([hidden], true)]).toEqual([[], [hidden]]);
  });

  it('sums a stat block up without its rules texts', () => {
    const ability = { save: 0, score: 10 };
    const sheet = {
      version: 1,
      kind: 'statblock',
      name: { en: 'Marsh Guard', de: 'Marschwache' },
      source: 'creature',
      statBlock: {
        typeLine: { en: 'Medium Humanoid, Neutral' },
        challengeRating: 0.5,
        armorClass: 14,
        hitPoints: { average: 11, formula: '2d8 + 2' },
        speedText: { en: '30 ft.' },
        abilities: { str: { save: 2, score: 14 }, dex: ability, con: ability, int: ability, wis: ability, cha: ability },
        sections: { actions: { entries: [{ name: { en: 'Pike' }, text: { en: 'A long rules text.' } }] } },
      },
    } as unknown as NpcStatBlockSheet;
    const text = statBlockText(sheet, 'de');
    expect(text).toContain('Marschwache');
    expect(text).toContain('Armor Class 14, Hit Points 11 (2d8 + 2)');
    expect(text).toContain('STR 14');
    expect(text).toContain('actions: Pike');
    expect(text).not.toContain('rules text');
  });
});

describe('an NPC that could not be written in one go', () => {
  const session = { open: async () => ({ summary: { id: 'c', role: 'dm' }, keys: {}, identity: { userId: MEMBER } }) };
  const tools = npcTools({ session, origin: 'https://realms.test' } as unknown as ToolContext);
  const call = async (name: string, input: Record<string, unknown>) => {
    const tool = tools.find((entry) => entry.name === name);
    if (!tool) throw new Error('no such tool');
    const { text, isError } = await tool.call({ campaign: 'abcdefghjk', ...input }) as { text: string; isError?: boolean };
    return { text, refused: isError === true };
  };
  const mara = { name: 'Mara', role: 'Baker', story: { ideals: 'Bread for all' }, statBlock: 'wolf' };
  beforeEach(() => {
    server.records.length = 0;
    server.failing.clear();
    server.onWrite = null;
  });

  it.each(['card', 'story', 'status'])('is finished by the next attempt when "%s" failed', async (step) => {
    server.failing.add(step);
    const failed = await call('npc_create', mara);
    expect(failed.refused).toBe(true);
    for (const part of [server.records[0].id, '/npc0', 'Still missing', 'npc_create again']) expect(failed.text).toContain(part);
    server.failing.clear();
    expect((await call('npc_create', mara)).text).toContain('Finished the NPC');
    expect(server.records).toHaveLength(1);
    expect(server.records[0]).toMatchObject({ status: 'complete', settings: { combat: 'statblock' }, sections: { card: { name: 'Mara', classLabel: 'Baker' }, story: { fields: { ideals: 'Bread for all' } } } });
  });

  it('is written to its end when the user cancels on the way, and not begun after that', async () => {
    const controller = new AbortController();
    server.onWrite = () => controller.abort();
    await runCancellable(controller.signal, () => call('npc_create', mara));
    expect(server.records[0]).toMatchObject({ status: 'complete', settings: { combat: 'statblock' } });
    expect((await runCancellable(controller.signal, () => call('npc_create', { ...mara, name: 'Tom' }))).refused).toBe(true);
    expect(server.records).toHaveLength(1);
  });

  it('gets the rest of its stat block from npc_statblock, but no other one', async () => {
    server.failing.add('state');
    expect((await call('npc_create', mara)).text).toContain('call npc_statblock with the same stat block');
    server.failing.clear();
    expect((await call('npc_statblock', { id: server.records[0].id, statBlock: 'bear' })).refused).toBe(true);
    expect(server.records[0].sections.sheet).toEqual({ of: 'srd:wolf' });
    expect((await call('npc_statblock', { id: server.records[0].id, statBlock: 'wolf' })).refused).toBe(false);
    expect(server.records[0].settings.combat).toBe('statblock');
  });

  it('makes two NPCs of two calls at once', async () => {
    await Promise.all([call('npc_create', mara), call('npc_create', { ...mara, name: 'Tom' })]);
    expect(server.records.map((record) => (record.sections.card as { name: string }).name)).toEqual(['Mara', 'Tom']);
  });

  it('leaves drafts alone that another window or member is writing', () => {
    const now = Date.parse('2026-12-29T12:00:00Z');
    const draft = (patch: object, name: string | null = null) => ({ record: { id: ID, status: 'draft', ownerId: MEMBER, updatedAt: '2026-12-29T11:00:00Z', settings: { controllerId: null }, sections: name === null ? {} : { card: {} }, ...patch } as unknown as NpcRecord, name, role: '' });
    const fresh = { updatedAt: '2026-12-29T11:59:30Z' };
    expect(unfinishedNpc([draft({})], 'Mara', MEMBER, now)).toMatchObject({ busy: false });
    expect(unfinishedNpc([draft(fresh)], 'Mara', MEMBER, now)).toBeNull();
    expect(unfinishedNpc([draft(fresh)], 'Mara', MEMBER, now, new Set([ID]))).toMatchObject({ busy: false });
    expect(unfinishedNpc([draft(fresh, 'Mara')], 'mara', MEMBER, now)).toMatchObject({ busy: true });
    expect(unfinishedNpc([draft({ ownerId: ID }), draft({}, 'Tom'), draft({ status: 'complete' }, 'Mara')], 'Mara', MEMBER, now)).toBeNull();
  });
});
