/** What a former member wrote and no DM has confirmed: read with a word about it, never saved again */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { server, saves, handle, ID } = vi.hoisted(() => {
  const ID = '01900000-0000-7000-8000-000000000001';
  const server = { former: undefined as undefined | { state: string; by: string }, saves: [] as string[] };
  const saves = (name: string) => async () => {
    server.saves.push(name);
    return { id: 'saved' };
  };
  return { server, saves, ID, handle: () => ({ id: ID, ...(server.former ? { former: server.former } : {}) }) };
});

vi.mock('../../../src/lib/journal/store', () => ({
  loadPartyJournal: async () => ({ entries: [{ id: ID, handle: handle(), record: { createdAt: '2026-12-01T10:00:00Z' }, payload: { v: 1, type: 'session', sessionId: ID, title: 'Day one', text: 'We left.' } }] }),
  fetchJournalState: async () => ({ entries: [], sessions: [{ id: ID, startedAt: '2026-12-01T10:00:00Z', endedAt: '2026-12-01T12:00:00Z' }] }),
  openPrivateEntries: async () => ({ entries: [] }),
  savePartyEntry: saves('journal'),
  savePrivateEntry: saves('private'),
  JournalError: class extends Error {},
}));
vi.mock('../../../src/lib/wiki/store', () => ({
  loadWiki: async () => ({ items: [{ id: ID, visibility: 'gm', handle: { id: ID }, fragments: [{ handle: handle() }], payload: { title: 'Mill', type: 'authority', links: {}, doc: { type: 'doc', content: [] } } }], fragmentIds: new Set() }),
  fetchWikiRecipients: async () => ({ characters: [], memberships: [], publicKeys: [] }),
  articleRows: (item: { handle: unknown; fragments: { handle: unknown }[] }) => [item.handle, ...item.fragments.map((fragment) => fragment.handle)],
  saveWikiEntry: saves('codex'),
}));
vi.mock('../../../src/lib/quests', () => ({
  loadQuests: async () => [{ id: ID, visibility: 'gm', handle: handle(), secret: null, fragments: [], payload: { v: 1, title: 'The mill', summary: '', text: '', status: 'draft', origin: { worldId: null, text: '' }, contractors: { parties: [], characters: [] }, involved: [], objectives: [], reward: { xp: 0, coins: {}, items: [], text: '' }, deadline: null } }],
  questRows: (quest: { handle: unknown }) => [quest.handle],
  questShare: () => 'gm',
  fetchQuestRecipients: async () => ({}),
  saveQuest: saves('quest'),
}));
vi.mock('../../../src/lib/shops', () => ({
  loadShops: async () => [{ id: ID, handle: { id: ID }, visibility: 'gm', payload: { name: 'Forge', stock: [] }, secret: { handle: handle(), payload: { baseStock: [{}] } } }],
  shopRows: (shop: { handle: unknown; secret: { handle: unknown } }) => [shop.handle, shop.secret.handle],
  restockFromBase: async () => {
    server.saves.push('shop');
    return 1;
  },
  updateShop: saves('shop'),
}));

vi.mock('../../../src/lib/calendar/store', () => ({ loadCalendar: async () => ({ handle: handle(), rekeyRequired: false, payload: defaultCalendar('en') }), saveCalendar: saves('calendar') }));

import { defaultCalendar } from '../../../src/lib/calendar';
import { overviewTools } from '../tools/overview';
import type { ToolContext } from '../tools/context';
import type { Tool } from '../protocol';
import { codexTools } from '../tools/codex';
import { journalTools } from '../tools/journal';
import { questTools } from '../tools/quests';
import { shopTools } from '../tools/shops';

const modules = { planning: true, journal: true, codex: true, quests: true, shops: true };
const context = { session: { open: async () => ({ summary: { id: 'c', role: 'dm', modules }, keys: { keys: { dm: { key: new Uint8Array(32), version: 1 } } }, identity: {} }) } } as unknown as ToolContext;
const tools: Tool[] = [codexTools, overviewTools, journalTools, questTools, shopTools].flatMap((make) => make(context));
const call = async (name: string, input: Record<string, unknown> = {}) => tools.find((tool) => tool.name === name)!.call({ campaign: 'ABCDEFGH12', ...input });

const writes: [string, Record<string, unknown>, string][] = [
  ['journal_append', { id: ID, text: 'More.' }, 'journal'],
  ['session_report_write', { sessionId: ID, text: 'More.' }, 'journal'],
  ['codex_append', { id: ID, text: 'More.' }, 'codex'],
  ['quest_update', { id: ID, dmNotes: 'More.' }, 'quest'],
  ['shop_restock', { shopId: ID }, 'shop'],
  ['calendar_advance', { days: 1 }, 'calendar'],
];

beforeEach(() => {
  server.saves = [];
  server.former = { state: 'unconfirmed', by: '' };
});

describe('what no DM has confirmed', () => {
  it.each(writes)('%s refuses', async (name, input, store) => {
    const refused = await call(name, input);
    expect(refused).toMatchObject({ isError: true });
    expect(refused.text).toContain('no DM has confirmed it yet');
    expect(server.saves).toEqual([]);
    // Once somebody stands for it, it is an entry like any other
    server.former = { state: 'vouched', by: 'Max' };
    expect(await call(name, input)).not.toHaveProperty('isError');
    expect(server.saves).toEqual([store]);
  });

  it.each(['journal_read', 'codex_read', 'quest_read'])('%s says so', async (name) => {
    expect((await call(name, { id: ID })).text).toContain('Not confirmed: a former member wrote this');
    server.former = undefined;
    expect((await call(name, { id: ID })).text).not.toContain('Not confirmed');
  });

  it('calendar_get says so', async () => {
    expect((await call('calendar_get')).text).toContain('Not confirmed: a former member wrote this');
  });

  it.each(['journal_list', 'codex_list', 'quest_list'])('%s marks it', async (name) => {
    expect((await call(name)).text).toContain('(not confirmed: read only)');
  });
});
