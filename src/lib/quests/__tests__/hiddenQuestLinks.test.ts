/**
 * The origin of a quest and who is involved, as far as players must not see
 * them (links.ts, saveQuest, reconcileQuestLinks), against a small server in
 * memory that checks versions like the real one.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Row {
  id: string;
  kind: string;
  visibility: string;
  revision: number;
  payload: Record<string, unknown>;
  closed?: boolean;
  /** Stored by another browser since this page loaded the rows */
  late?: boolean;
}

const { server, RequestError } = vi.hoisted(() => ({
  server: { rows: [] as Row[], writes: [] as string[], fail: null as null | ((kind: string) => unknown), gate: null as null | ((kind: string) => Promise<void>) },
  RequestError: class extends Error {
    readonly status: number;
    constructor(status: number) {
      super('');
      this.status = status;
    }
  },
}));

vi.mock('../../campaignContent/client', () => {
  const outline = async () => server.rows.map(({ id, kind, visibility }) => ({ id, kind, visibility, rekeyRequired: false }));
  return {
    ContentRequestError: RequestError,
    fetchContentOutline: outline,
    requestContentOutline: outline,
    fetchCampaignContent: async (_campaign: string, kinds: string[]) => server.rows.filter((row) => kinds.includes(row.kind) && !row.late).map((row) => ({ ...row, grants: [] })),
    openCampaignContent: async (kinds: Record<string, (value: unknown) => { ok: boolean; value?: unknown }>, row: Row) => {
      if (row.closed) return { ok: false, reason: 'no-key' };
      const parsed = kinds[row.kind](row.payload);
      return parsed.ok ? { ok: true, value: { kind: row.kind, payload: parsed.value }, handle: { id: row.id, revision: row.revision, visibility: row.visibility } } : { ok: false, reason: 'damaged' };
    },
    saveCampaignContent: async (_kinds: unknown, input: { kind: string; visibility: string; payload: Record<string, unknown>; id?: string; previous?: { id: string; revision: number } }) => {
      await server.gate?.(input.kind);
      const id = input.previous?.id ?? input.id!;
      const known = server.rows.find((row) => row.id === id);
      if ((known?.revision ?? 0) !== (input.previous?.revision ?? 0)) throw new RequestError(409);
      const problem = server.fail?.(input.kind);
      if (problem) throw problem;
      server.writes.push(input.kind);
      const row = { id, kind: input.kind, visibility: input.visibility, revision: (known?.revision ?? 0) + 1, payload: input.payload };
      server.rows = [...server.rows.filter((other) => other.id !== id), row];
      return { id, revision: row.revision };
    },
    checkDeletable: async () => undefined,
    deleteCampaignContent: async (_campaign: string, id: string) => void (server.rows = server.rows.filter((row) => row.id !== id)),
  };
});
vi.mock('../../campaignContent/library', () => ({ saveWithRetry: (work: () => Promise<unknown>) => work(), loadCampaignLibrary: async () => null }));
vi.mock('../../api/request', () => ({ apiFetch: async () => ({ ok: true }) }));

vi.mock('../../wiki/store', async (original) => ({ ...(await original<typeof import('../../wiki/store')>()), fetchWikiRecipients: async () => ({ characters: [], memberships: [], publicKeys: [] }) }));

vi.mock('../../textFragments', () => ({ loadFragments: async () => new Map(), saveFragments: async () => undefined, deleteFragments: async () => undefined }));

import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { HIDDEN_LINK } from '../../world/links';
import type { WikiRecipients } from '../../wiki/store';
import { deleteQuest, loadQuests, saveQuest, type OpenQuest } from '..';
import { reconcileQuestLinks, reconcileQuests } from '../runs';
import { emptyReward, parseQuestSecret, type QuestInvolved, type QuestPayload } from '../quest';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [TOWN, LAIR, SPY, PARTY, QUEST, SECRET] = [1, 2, 3, 4, 5, 6].map(id);
const keys = { keys: { dm: { key: new Uint8Array(32).fill(1), version: 1 } } } as unknown as CampaignKeys;
const me = {} as Identity;
const nobody = { characters: [], memberships: [], publicKeys: [] } as unknown as WikiRecipients;
const by = (worldId: string, role: QuestInvolved['role'], name = ''): QuestInvolved => ({ ref: `world:${worldId}`, name, role });
const guild: QuestInvolved = { ref: `party:${PARTY}`, name: '', role: 'support' };
const miller: QuestInvolved = { ref: null, name: 'The miller', role: 'support' };

const put = (rowId: string, kind: string, visibility: string, payload: object = {}) => server.rows.push({ id: rowId, kind, visibility, revision: 1, payload: { ...payload } });
const row = (rowId: string) => server.rows.find((item) => item.id === rowId)!;
const secrets = () => server.rows.filter((item) => item.kind === 'quest_secret');
/** Everything the server hands to players, as their browsers decrypt it */
const playersReceive = () => JSON.stringify(server.rows.filter((item) => item.visibility !== 'gm').map((item) => item.payload));
const questWith = (worldId: string | null, involved: QuestInvolved[] = []): QuestPayload => ({
  v: 1, title: 'The mill', summary: '', text: 'Find the miller.', status: 'active', share: 'party', origin: { worldId, text: '' }, contractors: { parties: [], characters: [] }, involved, objectives: [], reward: emptyReward(), deadline: null,
});
const load = async (): Promise<OpenQuest> => (await loadQuests('c', keys, me))[0];
const save = (payload: QuestPayload, previous: OpenQuest | null, notes = previous?.secret?.payload.notes ?? '') =>
  saveQuest({ campaignId: 'c', id: QUEST, payload, visibility: 'party', notes, hiddenObjectives: [], previous, logStatus: false }, nobody, keys, me);
const reconcile = () => reconcileQuestLinks('c', keys, me);
const linked = async () => { const { payload } = await load(); return [payload.origin.worldId, payload.involved]; };

beforeEach(() => {
  Object.assign(server, { rows: [], writes: [], fail: null, gate: null });
  put(TOWN, 'world', 'party');
  put(LAIR, 'world', 'gm');
  put(SPY, 'world', 'gm');
});

describe('saving a quest with hidden links', () => {
  it('keeps them, names included, in the secret row and shows DM roles the whole list in order', async () => {
    const involved = [guild, by(SPY, 'rival', 'Mila the spy'), miller, by(TOWN, 'support')];
    await save(questWith(LAIR, involved), null, 'Pays late');
    for (const secret of [LAIR, SPY, 'Mila the spy']) expect(playersReceive()).not.toContain(secret);
    expect(row(QUEST).payload.involved).toEqual([guild, miller, by(TOWN, 'support')]);
    expect(row(QUEST).payload.origin).toEqual({ worldId: HIDDEN_LINK, text: '' });
    expect(await linked()).toEqual([LAIR, involved]);
    expect((await load()).secret?.payload.notes).toBe('Pays late');
  });

  it('lets go of links that were taken out, and keeps the emptied row', async () => {
    await save(questWith(LAIR, [by(SPY, 'rival')]), null);
    await save(questWith(TOWN), await load());
    expect(row(QUEST).payload.origin).toEqual({ worldId: TOWN, text: '' });
    expect(await linked()).toEqual([TOWN, []]);
    expect(secrets().map((item) => item.payload)).toEqual([{ v: 1, questId: QUEST, notes: '', objectives: [] }]);
    await save(questWith(TOWN), await load());
    expect(secrets()).toHaveLength(1);
  });

  it('puts the secret row back when the server refuses the quest', async () => {
    put(QUEST, 'quest', 'party', questWith(TOWN));
    put(SECRET, 'quest_secret', 'gm', { v: 1, questId: QUEST, notes: 'Pays late', objectives: [] });
    const mine = await load();
    row(QUEST).revision = 2;
    await expect(save(questWith(LAIR), mine)).rejects.toMatchObject({ status: 409 });
    expect(await linked()).toEqual([TOWN, []]);
    expect(row(SECRET).payload).toEqual({ v: 1, questId: QUEST, notes: 'Pays late', objectives: [] });
  });

  it('never writes them into the quest when its readers change', async () => {
    await save(questWith(LAIR, [by(SPY, 'rival')]), null);
    const quest = await load();
    const audience = { ...quest, payload: { ...quest.payload, audience: `c:${id(9)}` }, record: { ...quest.record, visibility: 'selected', grants: [{ recipientKind: 'user', recipientId: 'gone' }] } } as unknown as OpenQuest;
    await reconcileQuests('c', [audience], nobody, keys, me);
    expect(server.writes.at(-1)).toBe('quest');
    for (const secret of [LAIR, SPY]) expect(JSON.stringify(row(QUEST).payload)).not.toContain(secret);
  });
});

describe('bringing quests in line', () => {
  it('follows what becomes hidden and is opened up again, and rests afterwards', async () => {
    const involved = [guild, by(TOWN, 'rival'), miller];
    put(QUEST, 'quest', 'party', questWith(TOWN, involved));
    put(SECRET, 'quest_secret', 'gm', { v: 1, questId: QUEST, notes: 'Pays late', objectives: [] });
    expect(await reconcile()).toEqual({ stored: 0, failed: [] });
    row(TOWN).visibility = 'gm';
    server.writes.length = 0;
    expect(await reconcile()).toEqual({ stored: 1, failed: [] });
    // The secret row has the links before the quest lets go of them
    expect(server.writes).toEqual(['quest_secret', 'quest']);
    expect(playersReceive()).not.toContain(TOWN);
    expect(await linked()).toEqual([TOWN, involved]);
    expect((await reconcile()).stored).toBe(0);
    row(TOWN).visibility = 'party';
    server.writes.length = 0;
    expect((await reconcile()).stored).toBe(1);
    expect(server.writes).toEqual(['quest', 'quest_secret']);
    expect(row(QUEST).payload).toMatchObject({ origin: { worldId: TOWN }, involved });
    expect(row(SECRET).payload).not.toHaveProperty('links');
    expect((await load()).secret?.payload.notes).toBe('Pays late');
  });

  it('tells which quest still names something hidden, and never adds a second secret row', async () => {
    put(QUEST, 'quest', 'party', questWith(LAIR));
    put(SECRET, 'quest_secret', 'gm', { v: 1, questId: QUEST, notes: 'Pays late', objectives: [] });
    row(SECRET).closed = true;
    server.writes.length = 0;
    expect(await reconcile()).toEqual({ stored: 0, failed: ['The mill'] });
    expect(server.writes).toEqual([]);
    row(SECRET).closed = undefined;
    server.fail = (kind) => (kind === 'quest' ? new RequestError(500) : null);
    expect((await reconcile()).failed).toEqual(['The mill']);
    server.fail = null;
    expect((await reconcile()).failed).toEqual([]);
    expect(secrets()).toHaveLength(1);
    expect(await linked()).toEqual([LAIR, []]);
  });
});

describe('telling that hiding takes a while', () => {
  it('names quests players read, not drafts', async () => {
    const named: string[][] = [];
    for (const visibility of ['party', 'gm']) {
      server.rows = server.rows.filter((item) => item.kind === 'world');
      put(QUEST, 'quest', visibility, questWith(LAIR));
      await reconcileQuestLinks('c', keys, me, (names) => named.push(names));
    }
    expect(named).toEqual([['The mill'], []]);
  });
});

describe('two browsers at once', () => {
  /** The other browser runs completely right before the first stores a row of this kind */
  const between = (kind: string, other: () => Promise<unknown>) => {
    server.gate = async (stored) => {
      if (stored !== kind) return;
      server.gate = null;
      await other();
    };
  };

  for (const notes of ['Pays late', '']) {
    for (const kind of ['quest_secret', 'quest']) {
      it(`lose no link when one runs before the other stores the ${kind}, ${notes ? 'with' : 'without'} notes`, async () => {
        const involved = [by(TOWN, 'rival', 'The baker')];
        put(QUEST, 'quest', 'party', questWith(TOWN, involved));
        if (notes) put(SECRET, 'quest_secret', 'gm', { v: 1, questId: QUEST, notes, objectives: [] });
        row(TOWN).visibility = 'gm';
        between(kind, reconcile);
        expect((await reconcile()).failed).toEqual([]);
        expect(await linked()).toEqual([TOWN, involved]);
        expect(playersReceive()).not.toContain(TOWN);
        expect(secrets()).toHaveLength(1);
        row(TOWN).visibility = 'party';
        between(kind, reconcile);
        expect((await reconcile()).failed).toEqual([]);
        expect(row(QUEST).payload).toMatchObject({ origin: { worldId: TOWN }, involved });
        expect((await load()).secret?.payload.notes).toBe(notes);
      });
    }
  }

  it('lose no link when one saves the quest by hand meanwhile', async () => {
    put(QUEST, 'quest', 'party', questWith(TOWN));
    row(TOWN).visibility = 'gm';
    between('quest', async () => {
      const mine = await load();
      await save({ ...mine.payload, title: 'The old mill' }, mine);
    });
    await reconcile();
    const { payload } = await load();
    expect([payload.title, payload.origin.worldId]).toEqual(['The old mill', TOWN]);
  });

  it('bring several rows of one quest together, whichever is loaded first', async () => {
    const rowsOf = [{ v: 1, questId: QUEST, notes: '', objectives: [] }, { v: 1, questId: QUEST, notes: 'Pays late', objectives: [] }, { v: 1, questId: QUEST, notes: '', objectives: [], links: { originId: LAIR } }];
    for (const order of [[0, 1, 2], [2, 1, 0], [1, 0, 2]]) {
      server.rows = server.rows.filter((item) => item.kind === 'world');
      put(QUEST, 'quest', 'party', questWith(null));
      for (const n of order) put(id(20 + n), 'quest_secret', 'gm', rowsOf[n]);
      expect((await linked())[0]).toBe(LAIR);
      expect(await reconcile()).toEqual({ stored: 1, failed: [] });
      expect(row(id(20)).payload).toEqual({ v: 1, questId: QUEST, notes: 'Pays late', objectives: [], links: { originId: LAIR } });
      for (const n of [1, 2]) expect(row(id(20 + n)).payload).toEqual({ v: 1, questId: QUEST, notes: '', objectives: [] });
      expect((await reconcile()).stored).toBe(0);
    }
  });

  it('keep different notes and hidden objectives of several rows, each of them once', async () => {
    const objective = (n: number, text: string) => ({ id: id(n), text, state: 'open' });
    const both = ['Pays late', 'Lies about the mill'];
    put(QUEST, 'quest', 'party', questWith(null));
    put(id(20), 'quest_secret', 'gm', { v: 1, questId: QUEST, notes: both[0], objectives: [objective(30, 'Find the ledger')], paid: ['advance'] });
    put(id(21), 'quest_secret', 'gm', { v: 1, questId: QUEST, notes: both[1], objectives: [objective(30, 'Find the ledger'), objective(31, 'Spare the miller')], paid: ['final'] });
    // The other browser joins them while this one stores, at the first and at the second row
    for (const kind of ['quest_secret', 'quest']) {
      between(kind, reconcile);
      expect((await reconcile()).failed).toEqual([]);
    }
    const { payload } = (await load()).secret!;
    expect(payload.notes.split('\n\n').sort()).toEqual([...both].sort());
    expect(payload.objectives.map((entry) => entry.text).sort()).toEqual(['Find the ledger', 'Spare the miller']);
    expect([...(payload.paid ?? [])].sort()).toEqual(['advance', 'final']);
    expect(row(id(20)).payload).toEqual(payload);
    expect((await reconcile()).stored).toBe(0);
  });

  it('leave a row alone that finds no room', async () => {
    const long = (letter: string) => letter.repeat(15_000);
    put(QUEST, 'quest', 'party', questWith(null));
    put(id(20), 'quest_secret', 'gm', { v: 1, questId: QUEST, notes: long('a'), objectives: [] });
    put(id(21), 'quest_secret', 'gm', { v: 1, questId: QUEST, notes: long('b'), objectives: [] });
    const mine = await load();
    expect(mine.secret?.payload.notes).toBe(long('a'));
    await save({ ...mine.payload, title: 'The old mill' }, mine);
    expect([row(id(20)), row(id(21))].map((item) => item.payload.notes)).toEqual([long('a'), long('b')]);
    expect((await reconcile()).stored).toBe(0);
    // It is told, comes back once there is room, and never outlives the quest
    expect((await load()).secret?.kept).toHaveLength(1);
    await save(questWith(null), await load(), 'Pays late');
    expect((await reconcile()).stored).toBe(1);
    const joined = await load();
    expect(joined.secret?.kept).toBeUndefined();
    expect(joined.secret?.payload.notes).toContain(long('b'));
    put(id(22), 'quest_secret', 'gm', { v: 1, questId: QUEST, notes: long('c'), objectives: [] });
    const full = await load();
    expect(full.secret?.kept).toHaveLength(1);
    await deleteQuest('c', full);
    expect(secrets()).toEqual([]);
  });

  it('never hide an objective again that players see by now', async () => {
    const objective = { id: id(30), text: 'Find the ledger', state: 'open' as const };
    put(QUEST, 'quest', 'party', { ...questWith(null), objectives: [objective] });
    put(id(20), 'quest_secret', 'gm', { v: 1, questId: QUEST, notes: '', objectives: [] });
    put(id(21), 'quest_secret', 'gm', { v: 1, questId: QUEST, notes: 'Pays late', objectives: [objective] });
    expect((await load()).secret?.payload.objectives).toEqual([]);
    await reconcile();
    expect(row(id(20)).payload).toEqual({ v: 1, questId: QUEST, notes: 'Pays late', objectives: [] });
    expect(row(id(21)).payload).toEqual({ v: 1, questId: QUEST, notes: '', objectives: [] });
  });
});

describe('hidden links in the secret row', () => {
  it('are read strictly', () => {
    const with_ = (links: unknown) => parseQuestSecret({ v: 1, questId: QUEST, notes: '', objectives: [], links });
    expect(with_({ originId: LAIR.toUpperCase(), involved: [{ at: 0, ...by(SPY, 'rival') }] })?.links).toEqual({ originId: LAIR, involved: [{ at: 0, ...by(SPY, 'rival') }] });
    expect(with_({})).not.toHaveProperty('links');
    for (const bad of [null, [], { originId: null }, { origin: LAIR }, { involved: {} }, { involved: [by(SPY, 'rival')] }, { involved: [{ at: -1, ...by(SPY, 'rival') }] }, { involved: [{ at: 30, ...by(SPY, 'rival') }] }, { involved: [{ at: 0, ...by(SPY, 'rival'), extra: 1 }] }]) expect(with_(bad)).toBeNull();
  });
});
