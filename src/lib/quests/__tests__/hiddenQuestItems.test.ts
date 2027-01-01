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
const holdings = vi.hoisted(() => ({ asked: 0, answer: null as unknown }));
vi.mock('../questHoldings', () => ({ loadQuestHoldings: async () => (holdings.asked++, holdings.answer) }));

import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import type { WikiRecipients } from '../../wiki/store';
import { loadQuests, saveQuest, type OpenQuest } from '..';
import { bookQuestParts, claimQuestParts, reconcileQuestLinks, reconcileQuests } from '../runs';
import { emptyReward, type QuestObjective, type QuestPayload } from '../quest';
import { newQuestItem, type QuestItemEntry } from '../questItems';
import { loadQuestProtection } from '../questMarks';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [CROWN, TEETH, QUEST, GOAL, OTHER] = [1, 2, 5, 7, 8].map(id);
const keys = { keys: { dm: { key: new Uint8Array(32).fill(1), version: 1 } } } as unknown as CampaignKeys;
const me = {} as Identity;
const nobody = { characters: [], memberships: [], publicKeys: [] } as unknown as WikiRecipients;
const goal: QuestObjective = { id: GOAL, text: 'Bring them', state: 'open' };
const other: QuestObjective = { id: OTHER, text: 'Count them', state: 'open' };
const crown = (change: Partial<QuestItemEntry> = {}): QuestItemEntry => ({ ...newQuestItem(id(10), `campaign:${CROWN}@1`), objective: GOAL, ...change });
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
/** The crown is hidden while its objective is */
const SHOWN = { payload: quest([goal]), hidden: [] };
const HIDDEN = { payload: quest(), hidden: [goal] };
const isShown = (open: OpenQuest) => open.payload.objectives.some(({ id: objective }) => objective === GOAL);
/** The other browser runs completely right before the first stores a row of this kind */
const between = (kind: string, other: () => Promise<unknown>) => {
  server.gate = async (stored) => {
    if (stored !== kind) return;
    server.gate = null;
    await other();
  };
};

beforeEach(() => {
  Object.assign(holdings, { asked: 0, answer: null });
  Object.assign(server, { rows: [], writes: [], fail: null, gate: null });
  put(CROWN, 'item', 'party');
  put(TEETH, 'item', 'party');
});

describe('saving the items of a quest', () => {
  it('leaves no trace of a line or number that becomes hidden, and brings both back', async () => {
    await save([crown(), teeth()], null, SHOWN);
    expect(playersReceive()).toContain(CROWN);
    expect(playersReceive()).toContain('4711');
    const hidden = [crown(), teeth({ secretNeed: true })];
    server.writes.length = 0;
    await save(hidden, await load(), HIDDEN);
    // The secret row has them before the quest lets go
    expect(server.writes.slice(0, 2)).toEqual(['quest_secret', 'quest']);
    for (const trace of [CROWN, id(10), '4711']) expect(playersReceive()).not.toContain(trace);
    expect((await load()).items).toEqual(hidden);
    await save([crown(), teeth()], await load(), SHOWN);
    expect((await load()).items).toEqual([crown(), teeth()]);
    expect(row(QUEST).payload.items).toHaveLength(2);
    const left = server.rows.find((item) => item.kind === 'quest_secret')!.payload;
    expect(left).not.toHaveProperty('items');
    expect(left).not.toHaveProperty('needs');
  });

  it('keeps the lines when a save says nothing about them', async () => {
    const items = [crown(), teeth({ secretNeed: true })];
    await save(items, null, { ...HIDDEN, notes: 'Pays late' });
    const before = await load();
    await save(undefined, before, { payload: { ...before.payload, title: 'The old mill' } });
    expect((await load()).items).toEqual(items);
    const after = await load();
    const audience = { ...after, payload: { ...after.payload, audience: `c:${id(9)}` }, record: { ...after.record, visibility: 'selected', grants: [{ recipientKind: 'user', recipientId: 'gone' }] } } as unknown as OpenQuest;
    await reconcileQuests('c', [audience], nobody, keys, me);
    for (const trace of [CROWN, '4711']) expect(JSON.stringify(row(QUEST).payload)).not.toContain(trace);
  });

  it('opens a line with its objective', async () => {
    await save([crown()], null, HIDDEN);
    expect(playersReceive()).not.toContain(CROWN);
    await save(undefined, await load(), SHOWN);
    expect(row(QUEST).payload.items).toMatchObject([{ objective: GOAL, ref: `campaign:${CROWN}@1` }]);
  });

  it('reveals nothing when a hidden objective is deleted', async () => {
    await save([crown()], null, HIDDEN);
    await save(undefined, await load(), { hidden: [] });
    await reconcile();
    expect(playersReceive()).not.toContain(CROWN);
    expect((await load()).items).toEqual([crown()]);
    await save([crown({ objective: null })], await load());
    expect(playersReceive()).toContain(CROWN);
  });

  it('forgets a line that was taken out, also in the secret row', async () => {
    await save([crown(), teeth({ secretNeed: true })], null, HIDDEN);
    await save([], await load());
    expect(JSON.stringify(server.rows.filter((item) => item.kind.startsWith('quest')))).not.toMatch(new RegExp(`${CROWN}|${TEETH}|4711`));
    expect((await load()).items).toEqual([]);
  });
});

describe('an item players know or no longer know', () => {
  it('takes its line along, and rests afterwards', async () => {
    row(CROWN).visibility = 'gm';
    await save([crown()], null, SHOWN);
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
  const shown = { items: [crown(), teeth()], ...SHOWN };
  const hidden = { items: [crown(), teeth({ secretNeed: true })], ...HIDDEN };
  const breakAt = (step: number, status: number) => {
    let written = 0;
    server.fail = () => (++written > step ? new RequestError(status) : null);
  };

  for (const status of [500, 409]) {
    for (const [from, to, name] of [[shown, hidden, 'hiding'], [hidden, shown, 'opening']] as const) {
      for (const step of [0, 1, 2]) {
        it(`loses nothing while ${name}, at step ${step} with ${status}, and the next try leaves nothing behind`, async () => {
          await save(from.items, null, { ...from, notes: 'Pays late' });
          breakAt(step, status);
          await save(to.items, await load(), to).catch(() => undefined);
          server.fail = null;
          const between = await load();
          expect(between.items.map(({ ref, need }) => [ref, need])).toEqual([[crown().ref, 1], [teeth().ref, 4711]]);
          expect(between.secret?.payload.notes).toBe('Pays late');
          // DM roles see it as players do, so nobody believes something hidden that is not
          expect(playersReceive().includes(CROWN)).toBe(isShown(between));
          expect(playersReceive().includes('4711')).toBe(!between.items[1].secretNeed);
          await reconcile();
          expect(playersReceive().includes(CROWN)).toBe(isShown(await load()));
          await save(to.items, await load(), to);
          expect((await load()).items).toEqual(to.items);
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
      await save([crown(), teeth()], null, { ...SHOWN, notes: 'Pays late' });
      const mine = await load();
      const theirs = await load();
      let told = false;
      between(kind, () => save([crown(), teeth({ secretNeed: true })], theirs, HIDDEN).then(() => (told = true), () => undefined));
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
      const lines = [crown(), teeth({ objective: OTHER })];
      await save(lines, null, { payload: quest([goal]), hidden: [other] });
      const [mine, theirs] = [await load(), await load()];
      between(kind, () => save(lines, theirs, { payload: quest([goal, other]), hidden: [] }));
      await save(lines, mine, { payload: quest(), hidden: [goal, other] }).catch(() => undefined);
      await reconcile();
      const after = await load();
      expect(after.items).toHaveLength(2);
      for (const [at, trace] of [[GOAL, CROWN], [OTHER, TEETH]] as const) expect(playersReceive().includes(trace)).toBe(after.payload.objectives.some((objective) => objective.id === at));
      expect((await reconcile()).stored).toBe(0);
    }
  });
});

describe('the end of a quest two DM roles book', () => {
  const book = (status: 'completed' | 'failed' | 'active', endNote?: string) => bookQuestParts('c', QUEST, ['final'], { status, endNote }, keys, me);

  it('counts for the first of them only, and stays as that one stored it', async () => {
    await save([crown()], null);
    expect((await book('failed', 'Too late')).ended).toBe(true);
    expect((await book('completed', 'Done')).ended).toBe(false);
    expect((await book('active')).ended).toBe(false);
    expect((await load()).payload).toMatchObject({ status: 'failed', endNote: 'Too late' });
    expect((await load()).secret?.payload.paid).toEqual(['final']);
  });

  it('counts for one of them when both read the quest before it ended', async () => {
    await save([crown()], null);
    let theirs: { ended: boolean } | null = null;
    between('quest', async () => (theirs = await book('completed')));
    expect((await book('completed')).ended).toBe(false);
    expect(theirs).toMatchObject({ ended: true });
  });

  for (const kind of ['quest_secret', 'quest']) {
    it(`counts although somebody else saves the quest at that moment, before the ${kind}`, async () => {
      await save([crown({ secretNeed: true })], null, { notes: 'Pays late' });
      between(kind, async () => {
        const before = await load();
        await save(undefined, before, { payload: { ...before.payload, title: 'The old mill' }, notes: 'Pays never' });
      });
      expect((await book('completed', 'Done')).ended).toBe(true);
      const after = await load();
      expect(after.payload).toMatchObject({ status: 'completed', endNote: 'Done', title: 'The old mill' });
      expect(after.secret?.payload).toMatchObject({ paid: ['final'], notes: 'Pays never' });
    });
  }

  it('writes each row once', async () => {
    await save([crown()], null, { ...HIDDEN, notes: 'Pays late' });
    await claimQuestParts('c', QUEST, ['final'], id(70), false, keys, me);
    server.writes.length = 0;
    await book('completed');
    expect(server.writes).toEqual(['quest_secret', 'quest']);
  });
});

describe('a reward two DM roles hand out', () => {
  const claim = (n: number, force = false) => claimQuestParts('c', QUEST, ['final'], id(n), force, keys, me);

  it('belongs to the first of them, who may try again', async () => {
    await save([crown()], null, { notes: 'Pays late' });
    expect(await claim(70)).toBe('claimed');
    expect(await claim(70)).toBe('claimed');
    expect(await claim(71)).toBe('started');
    // Nothing counts as handed out before it is
    expect((await load()).secret?.payload).toMatchObject({ paying: { final: id(70) }, notes: 'Pays late' });
    expect((await load()).secret?.payload).not.toHaveProperty('paid');
    await bookQuestParts('c', QUEST, ['final'], {}, keys, me);
    expect((await load()).secret?.payload).toMatchObject({ paid: ['final'] });
    expect((await load()).secret?.payload).not.toHaveProperty('paying');
    expect(await claim(71)).toBe('paid');
    expect(await claim(71, true)).toBe('claimed');
  });

  it('can be taken over after a distribution that broke off, and other saves keep who has it', async () => {
    await save([crown()], null);
    await claim(70);
    await save(undefined, await load(), { notes: 'Pays never' });
    expect(await claim(71)).toBe('started');
    expect(await claim(71, true)).toBe('claimed');
    expect((await load()).secret?.payload.paying).toEqual({ final: id(71) });
  });

  it('is asked about again when somebody took it over before the first tries once more', async () => {
    await save([crown()], null);
    await claim(70);
    expect(await claim(71, true)).toBe('claimed');
    expect(await claim(70)).toBe('started');
    await bookQuestParts('c', QUEST, ['final'], {}, keys, me);
    expect(await claim(70)).toBe('paid');
  });

  for (const notes of ['', 'Pays late']) {
    it(`belongs to one of them when both begin at once${notes && ', with a secret row'}`, async () => {
      await save([crown()], null, { notes });
      let theirs = '';
      between('quest_secret', async () => (theirs = await claim(71)));
      expect([await claim(70), theirs]).toEqual(['started', 'claimed']);
      expect((await load()).secret?.payload.paying).toEqual({ final: id(71) });
      expect(server.writes.filter((kind) => kind === 'quest')).toHaveLength(1);
    });
  }
});

describe('the marks of items in shops and inventories', () => {
  const held = (item: string) => ({ ref: `campaign:${item}@3`, quantity: 1 });
  const selling = (item: string, has: number, count: number) => ({ ref: held(item).ref, items: [{ ...held(item), quantity: has }], count });
  /** What a player's server answers: never a row for DM roles */
  const asPlayer = () => void (server.rows = server.rows.filter((item) => item.visibility !== 'gm'));

  it('name the quest and ask, for a protected item players may know of', async () => {
    await save([crown({ keep: true, objective: null }), teeth()], null);
    asPlayer();
    const protection = await loadQuestProtection('c', keys, me);
    expect(protection.signs(held(CROWN))).toEqual([{ questId: QUEST, title: 'The mill', needed: true }]);
    expect(protection.short(selling(CROWN, 1, 1))?.title).toBe('The mill');
    expect(protection.short(selling(CROWN, 5, 4))).toBeNull();
    expect(protection.signs(held(TEETH))).toEqual([]);
    expect(protection.short(selling(TEETH, 1, 1))).toBeNull();
  });

  it('say nothing about an item that is hidden, to DMs as to players', async () => {
    await save([crown({ keep: true })], null, HIDDEN);
    for (const reader of [() => undefined, asPlayer]) {
      reader();
      const protection = await loadQuestProtection('c', keys, me);
      expect(protection.signs(held(CROWN))).toEqual([]);
      expect(protection.short(selling(CROWN, 1, 1))).toBeNull();
    }
  });

  it('count the chest and other characters of the member only where they matter', async () => {
    await save([crown({ keep: true, objective: null, need: 3 })], null);
    const protection = await loadQuestProtection('c', keys, me);
    holdings.answer = { holders: [{ holder: 'party:p', items: [held(CROWN), held(CROWN)] }, { holder: 'anna', items: [{ ...held(CROWN), quantity: 9 }] }], unread: [], ordered: new Map() };
    expect(await protection.asks(selling(CROWN, 10, 5), 'anna')).toBeNull();
    expect(holdings.asked).toBe(0);
    expect(await protection.asks(selling(CROWN, 10, 9), 'anna')).toBeNull();
    expect(await protection.asks(selling(CROWN, 10, 10), 'anna')).toMatchObject({ title: 'The mill' });
    expect(holdings.asked).toBe(1);
    // Somebody else's character: only what stays there counts
    expect(await protection.asks(selling(CROWN, 10, 9), 'bram')).toMatchObject({ title: 'The mill' });
  });

  it('leave out what other characters of the member are about to sell', async () => {
    await save([crown({ keep: true, objective: null, need: 3 })], null);
    const protection = await loadQuestProtection('c', keys, me);
    holdings.answer = { holders: [{ holder: 'bram', items: [{ ...held(CROWN), quantity: 3 }] }, { holder: 'anna', items: [held(CROWN)] }], unread: [], ordered: new Map([['bram', [held(CROWN)]], ['anna', [held(CROWN)]]]) };
    expect(await protection.asks(selling(CROWN, 1, 1), 'anna')).toMatchObject({ title: 'The mill' });
    // The shop knows their carts and orders itself
    expect(await protection.asks({ ...selling(CROWN, 1, 1), elsewhere: 0 }, 'anna')).toBeNull();
    expect(await protection.asks({ ...selling(CROWN, 1, 1), elsewhere: 2 }, 'anna')).toMatchObject({ title: 'The mill' });
  });

  it('always ask without loading anything while the number is for DMs only', async () => {
    await save([crown({ keep: true, objective: null, secretNeed: true })], null);
    asPlayer();
    const protection = await loadQuestProtection('c', keys, me);
    expect(await protection.asks(selling(CROWN, 500, 1), 'anna')).toMatchObject({ need: null });
    expect(holdings.asked).toBe(0);
  });
});
