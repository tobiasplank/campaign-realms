/**
 * The items of a quest as far as players must not know them (questItems.ts,
 * saveQuest, reconcileQuestLinks), against a small server in memory that
 * checks versions like the real one.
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
      return parsed.ok ? { ok: true, value: { kind: row.kind, payload: parsed.value }, handle: { id: row.id, revision: row.revision } } : { ok: false, reason: 'damaged' };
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
    deleteCampaignContent: async (_campaign: string, id: string) => void (server.rows = server.rows.filter((row) => row.id !== id)),
  };
});
vi.mock('../../campaignContent/library', () => ({ saveWithRetry: (work: () => Promise<unknown>) => work(), loadCampaignLibrary: async () => null }));
vi.mock('../../api/request', () => ({ apiFetch: async () => ({ ok: true }) }));

vi.mock('../../wiki/store', async (original) => ({ ...(await original<typeof import('../../wiki/store')>()), fetchWikiRecipients: async () => ({ characters: [], memberships: [], publicKeys: [] }) }));

vi.mock('../../textFragments', () => ({ loadFragments: async () => new Map(), saveFragments: async () => undefined, deleteFragments: async () => undefined }));

import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import type { WikiRecipients } from '../../wiki/store';
import { loadQuests, reconcileQuestLinks, reconcileQuests, saveQuest, type OpenQuest } from '..';
import { emptyReward, type QuestObjective, type QuestPayload } from '../quest';
import { newQuestItem, type QuestItemEntry } from '../questItems';
import { loadQuestMarks, marksOf, warningOf } from '../questMarks';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [CROWN, TEETH, QUEST, GOAL] = [1, 2, 5, 7].map(id);
const keys = { keys: { dm: { key: new Uint8Array(32).fill(1), version: 1 } } } as unknown as CampaignKeys;
const me = {} as Identity;
const nobody = { characters: [], memberships: [], publicKeys: [] } as unknown as WikiRecipients;
const goal: QuestObjective = { id: GOAL, text: 'Bring them', state: 'open' };
const crown = (change: Partial<QuestItemEntry> = {}): QuestItemEntry => ({ ...newQuestItem(id(10), `campaign:${CROWN}@1`), ...change });
const teeth = (change: Partial<QuestItemEntry> = {}): QuestItemEntry => ({ ...newQuestItem(id(11), `campaign:${TEETH}@1`), need: 4711, ...change });

const put = (rowId: string, kind: string, visibility: string, payload: object = {}) => server.rows.push({ id: rowId, kind, visibility, revision: 1, payload: { ...payload } });
const row = (rowId: string) => server.rows.find((item) => item.id === rowId)!;
/** Everything the server hands to players, as their browsers decrypt it */
const playersReceive = () => JSON.stringify(server.rows.filter((item) => item.visibility !== 'gm').map((item) => item.payload));
const quest = (objectives: QuestObjective[] = []): QuestPayload => ({
  v: 1, title: 'The mill', summary: '', text: 'Find the miller.', status: 'active', share: 'party', origin: { worldId: null, text: '' }, contractors: { parties: [], characters: [] }, involved: [], objectives, reward: emptyReward(), deadline: null,
});
const load = async (): Promise<OpenQuest> => (await loadQuests('c', keys, me))[0];
const save = (items: QuestItemEntry[] | undefined, previous: OpenQuest | null, { payload = previous?.payload ?? quest(), hidden = previous?.secret?.payload.objectives ?? [], notes = previous?.secret?.payload.notes ?? '' }: { payload?: QuestPayload; hidden?: QuestObjective[]; notes?: string } = {}) =>
  saveQuest({ campaignId: 'c', id: QUEST, payload, visibility: 'party', notes, hiddenObjectives: hidden, ...(items ? { items } : {}), previous, logStatus: false }, nobody, keys, me);
const reconcile = () => reconcileQuestLinks('c', keys, me);
/** The other browser runs completely right before the first stores a row of this kind */
const between = (kind: string, other: () => Promise<unknown>) => {
  server.gate = async (stored) => {
    if (stored !== kind) return;
    server.gate = null;
    await other();
  };
};

beforeEach(() => {
  Object.assign(server, { rows: [], writes: [], fail: null, gate: null });
  put(CROWN, 'item', 'party');
  put(TEETH, 'item', 'party');
});

describe('saving the items of a quest', () => {
  it('leaves no trace of a line or number that becomes hidden, and brings both back', async () => {
    await save([crown(), teeth()], null);
    expect(playersReceive()).toContain(CROWN);
    expect(playersReceive()).toContain('4711');
    const hidden = [crown({ hidden: true }), teeth({ secretNeed: true })];
    server.writes.length = 0;
    await save(hidden, await load());
    // The secret row has them before the quest lets go
    expect(server.writes.slice(0, 2)).toEqual(['quest_secret', 'quest']);
    for (const trace of [CROWN, id(10), '4711']) expect(playersReceive()).not.toContain(trace);
    expect((await load()).items).toEqual(hidden);
    await save([crown(), teeth()], await load());
    expect((await load()).items).toEqual([crown(), teeth()]);
    expect(row(QUEST).payload.items).toHaveLength(2);
    const left = server.rows.find((item) => item.kind === 'quest_secret')!.payload;
    expect(left).not.toHaveProperty('items');
    expect(left).not.toHaveProperty('needs');
  });

  it('keeps the lines when a save says nothing about them', async () => {
    const items = [crown({ hidden: true }), teeth({ secretNeed: true })];
    await save(items, null, { notes: 'Pays late' });
    const before = await load();
    await save(undefined, before, { payload: { ...before.payload, title: 'The old mill' } });
    expect((await load()).items).toEqual(items);
    const after = await load();
    const audience = { ...after, payload: { ...after.payload, audience: `c:${id(9)}` }, record: { ...after.record, visibility: 'selected', grants: [{ recipientKind: 'user', recipientId: 'gone' }] } } as unknown as OpenQuest;
    await reconcileQuests('c', [audience], nobody, keys, me);
    for (const trace of [CROWN, '4711']) expect(JSON.stringify(row(QUEST).payload)).not.toContain(trace);
  });

  it('opens a line with its objective', async () => {
    await save([crown({ objective: GOAL })], null, { hidden: [goal] });
    expect(playersReceive()).not.toContain(CROWN);
    await save(undefined, await load(), { payload: quest([goal]), hidden: [] });
    expect(row(QUEST).payload.items).toMatchObject([{ objective: GOAL, ref: `campaign:${CROWN}@1` }]);
  });

  it('forgets a line that was taken out, also in the secret row', async () => {
    await save([crown({ hidden: true }), teeth({ secretNeed: true })], null);
    await save([], await load());
    expect(JSON.stringify(server.rows.filter((item) => item.kind.startsWith('quest')))).not.toMatch(new RegExp(`${CROWN}|${TEETH}|4711`));
    expect((await load()).items).toEqual([]);
  });
});

describe('an item players know or no longer know', () => {
  it('takes its line along, and rests afterwards', async () => {
    row(CROWN).visibility = 'gm';
    await save([crown()], null);
    expect(playersReceive()).not.toContain(CROWN);
    expect((await reconcile()).stored).toBe(0);
    for (const [visibility, seen] of [['party', true], ['gm', false], ['party', true]] as const) {
      row(CROWN).visibility = visibility;
      expect(await reconcile()).toEqual({ stored: 1, failed: [] });
      expect(playersReceive().includes(CROWN)).toBe(seen);
      expect((await load()).items).toEqual([crown()]);
      expect((await reconcile()).stored).toBe(0);
    }
  });
});

describe('a save that breaks off', () => {
  const hidden = [crown({ hidden: true }), teeth({ secretNeed: true })];
  const breakAt = (step: number, status: number) => {
    let written = 0;
    server.fail = () => (++written > step ? new RequestError(status) : null);
  };

  for (const status of [500, 409]) {
    for (const [from, to, name] of [[[crown(), teeth()], hidden, 'hiding'], [hidden, [crown(), teeth()], 'opening']] as const) {
      for (const step of [0, 1, 2]) {
        it(`loses nothing while ${name}, at step ${step} with ${status}, and the next try leaves nothing behind`, async () => {
          await save([...from], null, { notes: 'Pays late' });
          breakAt(step, status);
          await save([...to], await load()).catch(() => undefined);
          server.fail = null;
          const between = await load();
          expect(between.items.map(({ ref, need }) => [ref, need])).toEqual([[crown().ref, 1], [teeth().ref, 4711]]);
          expect(between.secret?.payload.notes).toBe('Pays late');
          // DM roles see it as players do, so nobody believes something hidden that is not
          expect(playersReceive().includes(CROWN)).toBe(!between.items[0].hidden);
          expect(playersReceive().includes('4711')).toBe(!between.items[1].secretNeed);
          await reconcile();
          expect(playersReceive().includes(CROWN)).toBe(!(await load()).items[0].hidden);
          await save([...to], await load());
          expect((await load()).items).toEqual(to);
          expect(playersReceive().includes(CROWN)).toBe(name === 'opening');
          expect((await reconcile()).stored).toBe(0);
        });
      }
    }
  }
});

describe('two DM roles at once', () => {
  for (const kind of ['quest_secret', 'quest']) {
    it(`hide exactly when the one who hides was told so, when the other saves before the ${kind}`, async () => {
      await save([crown(), teeth()], null, { notes: 'Pays late' });
      const mine = await load();
      const theirs = await load();
      let told = false;
      between(kind, () => save([crown({ hidden: true }), teeth({ secretNeed: true })], theirs).then(() => (told = true), () => undefined));
      await save(undefined, mine, { payload: { ...mine.payload, title: 'The old mill' }, notes: 'Pays never' }).catch(() => undefined);
      await reconcile();
      const after = await load();
      expect(after.items.map(({ need }) => need)).toEqual([1, 4711]);
      expect(told).toBe(kind === 'quest');
      for (const trace of [CROWN, '4711']) expect(playersReceive().includes(trace)).toBe(!told);
    });
  }

  it('end with one of both when one hides and the other opens', async () => {
    for (const kind of ['quest_secret', 'quest']) {
      server.rows = server.rows.filter((item) => item.kind === 'item');
      await save([crown(), teeth({ hidden: true })], null);
      const [mine, theirs] = [await load(), await load()];
      between(kind, () => save([crown(), teeth()], theirs));
      await save([crown({ hidden: true }), teeth({ hidden: true })], mine).catch(() => undefined);
      await reconcile();
      const after = await load();
      expect(after.items).toHaveLength(2);
      for (const [at, trace] of [[0, CROWN], [1, TEETH]] as const) expect(playersReceive().includes(trace)).toBe(!after.items[at].hidden);
      expect((await reconcile()).stored).toBe(0);
    }
  });
});

describe('the marks of items in shops and inventories', () => {
  const held = (item: string) => ({ ref: `campaign:${item}@3`, quantity: 1 });
  /** What a player's server answers: never a row for DM roles */
  const asPlayer = () => void (server.rows = server.rows.filter((item) => item.visibility !== 'gm'));

  it('name the quest and ask, for an item players may know of', async () => {
    await save([crown({ keep: true }), teeth({ keep: false })], null);
    asPlayer();
    const marks = await loadQuestMarks('c', keys, me);
    expect(marksOf(marks, held(CROWN)).map(({ questId, title }) => [questId, title])).toEqual([[QUEST, 'The mill']]);
    expect(warningOf(marks, held(CROWN))?.title).toBe('The mill');
    expect(marksOf(marks, held(TEETH))).toHaveLength(1);
    expect(warningOf(marks, held(TEETH))).toBeNull();
  });

  it('say nothing about an item that is hidden, to DMs as to players', async () => {
    await save([crown({ hidden: true, keep: true })], null);
    for (const reader of [() => undefined, asPlayer]) {
      reader();
      const marks = await loadQuestMarks('c', keys, me);
      expect(marksOf(marks, held(CROWN))).toEqual([]);
      expect(warningOf(marks, held(CROWN))).toBeNull();
    }
  });
});
