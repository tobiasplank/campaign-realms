/**
 * Every background run of a DM's browser, once with rows somebody stands for
 * and once with the same rows from a deleted account nobody has confirmed
 * (runs.ts): these it never stores, and whoever may not read them any more
 * loses them at once all the same.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Row {
  id: string;
  kind: string;
  visibility: string;
  payload: unknown;
  /** Players holding its key */
  holders: string[];
  rekeyRequired: boolean;
  former?: { state: 'unconfirmed'; by: string };
  withheld?: true;
}

const { server } = vi.hoisted(() => ({
  server: { rows: [] as unknown[], stored: [] as string[], taken: [] as string[], people: {} as unknown, answers: {} as Record<string, unknown> },
}));

vi.mock('../client', async (original) => {
  const list = () => server.rows as Row[];
  const record = (row: Row) => ({
    ...row,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    envelope: { keyVersion: 1, revision: 1 },
    grants: row.holders.map((recipientId) => ({ recipientKind: 'user', recipientId })),
  });
  const outline = async () => list().map(({ id, kind, visibility, rekeyRequired, withheld }) => ({ id, kind, visibility, rekeyRequired, ...(withheld ? { withheld } : {}) }));
  return {
    ...(await original<typeof import('../client')>()),
    fetchContentOutline: outline,
    requestContentOutline: outline,
    fetchCampaignContent: async (_campaign: string, kinds: readonly string[]) => list().filter((row) => kinds.includes(row.kind)).map(record),
    requestCampaignContent: async (_campaign: string, kinds: readonly string[]) => list().filter((row) => kinds.includes(row.kind)).map(record),
    openCampaignContent: async (kinds: Record<string, (value: unknown) => { ok: boolean; value?: unknown }>, row: Row) => {
      const parsed = kinds[row.kind](row.payload);
      if (!parsed.ok) throw new Error(`the ${row.kind} of this test does not parse`);
      const { id, kind, visibility, holders, former, withheld } = row;
      return { ok: true, rollback: false, value: { kind, payload: parsed.value }, handle: { id, campaignId: 'c', kind, visibility, holders, revision: 1, keyVersion: 1, ...(former ? { former } : {}), ...(withheld ? { withheld } : {}) } };
    },
    saveCampaignContent: async (_kinds: unknown, input: { kind: string; id?: string; previous?: { id: string } }) => {
      server.stored.push(`${input.kind} ${input.previous ? 'again' : 'new'}`);
      return { id: input.previous?.id ?? input.id };
    },
    deleteCampaignContent: async (_campaign: string, id: string) => void server.stored.push(`delete ${id}`),
    withholdContent: async (_campaign: string, id: string, users?: readonly string[]) => void server.taken.push([list().find((row) => row.id === id)?.kind, ...(users ?? ['everyone'])].join(' ')),
  };
});
vi.mock('../../api/client', async (original) => ({
  ...(await original<typeof import('../../api/client')>()),
  fetchWire: async (url: string) => {
    if (url.endsWith('/unlock-recipients')) return server.people;
    return server.answers[url.split('/').pop() ?? ''] ?? {};
  },
}));
vi.mock('../../crypto/keyTrust', () => ({ keyTrust: () => ({ screen: (publicKeys: unknown) => ({ trusted: publicKeys, changed: [] }) }) }));
vi.mock('../../documents/seals', () => ({ fetchDocumentNotes: async () => ({ seals: [], steps: [], sealedKeys: [] }), isWhole: () => false, sealDocument: async () => undefined, breakSeal: async () => undefined }));

import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { reconcileDocumentKeys, reconcileDocuments } from '../../documents';
import { reconcileMapAudiences } from '../../maps/audience';
import { reconcileMapMarks } from '../../maps/marksStore';
import { loadQuestBook, fetchQuestRecipients } from '../../quests';
import { bookQuestParts, processAcceptances, reconcileQuestLinks, reconcileQuests } from '../../quests/runs';
import { reconcileBoardPlaces, reconcilePlaces } from '../../quests/places';
import { reconcileShopAudiences, reconcileShopLinks } from '../../shops';
import { reconcileFragmentAudiences } from '../../textFragments';
import { fetchWikiRecipients, loadWiki, reconcileWiki } from '../../wiki/store';
import { reconcileWhereabouts } from '../../world/reconcileWhereabouts';
import { reconcileWorldLinks } from '../../world/reconcileLinks';
import { reconcileWorldTies } from '../../world/reconcileTies';
import { bringTogether } from '../../world/together';
import { emptyRulesetManifest } from '../payload';
import { losing } from '../runs';
import { reconcileUnlocks } from '../unlocks';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [PARTY, MIRAS, TAMS, TOWN, LAIR, ENTRY, SECOND, THIRD] = [1, 2, 3, 4, 5, 6, 7, 8].map(id);
const keys = { keys: { dm: { key: new Uint8Array(32).fill(1), version: 1 }, party: { key: new Uint8Array(32).fill(2), version: 1 } } } as unknown as CampaignKeys;
const me = { userId: 'dm' } as Identity;
const watch = `p:${PARTY}`;
const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'It stands by the river.' }] }] };

const put = (rowId: string, kind: string, visibility: string, payload: object, more: Partial<Row> = {}) => server.rows.push({ id: rowId, kind, visibility, payload: { v: 1, ...payload }, holders: [], rekeyRequired: false, ...more });
const place = (rowId: string, visibility: string, more: object = {}) => put(rowId, 'world', visibility, { title: 'Reedport', type: 'city', parentId: null, summary: '', wikiId: null, ...more });
const quest = (visibility: string, more: object = {}, row: Partial<Row> = {}) =>
  put(ENTRY, 'quest', visibility, { title: 'The mill', summary: '', text: '', status: 'active', origin: { worldId: null, text: '' }, contractors: { parties: [], characters: [] }, involved: [], objectives: [], reward: { xp: 0, coins: {}, items: [], text: '' }, deadline: null, ...more }, row);
const shop = (visibility: string, more: object = {}, row: Partial<Row> = {}) =>
  put(ENTRY, 'shop', visibility, { name: 'Reed & Rope', description: '', worldId: null, merchant: { worldId: null, name: '' }, open: true, factor: 100, buyback: 50, adjustments: [], haggle: { enabled: false, dc: 15 }, stock: [], ...more }, row);
const map = (visibility: string, more: object = {}, row: Partial<Row> = {}) =>
  put(ENTRY, 'map', visibility, { title: 'Cellar', folder: '', placeId: null, picture: { width: 400, height: 300, key: 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA=', files: [{ path: '00000000-0000-4000-8000-0000000000a1/00000000-0000-4000-8000-000000000001.bin', lengths: [9000] }] }, grid: null, cell: null, north: 0, links: [], ...more }, row);
/** Tam has left the party, Mira is still in it */
const both = { holders: ['mira', 'tam'] };
const paper = (outer: string[], inner: string[]) => {
  put(ENTRY, 'document', 'selected', { kind: 'note', cover: '', textId: SECOND }, { holders: outer });
  put(SECOND, 'document_text', 'selected', { documentId: ENTRY, title: 'Password', pages: ['Knock.'] }, { holders: inner });
};

beforeEach(() => {
  Object.assign(server, { rows: [], stored: [], taken: [], answers: {} });
  server.people = {
    characters: [{ characterId: MIRAS, ownerId: 'mira' }, { characterId: TAMS, ownerId: 'tam' }],
    memberships: [{ partyId: PARTY, characterId: MIRAS, status: 'active' }, { partyId: PARTY, characterId: TAMS, status: 'left' }],
    publicKeys: ['mira', 'tam'].map((userId) => ({ userId, publicKeys: { x25519PublicKey: 'x', mlkemPublicKey: 'm' } })),
  };
});

/** An acceptance counts once per page */
let posted = 0;
type Case = [run: string, arrange: () => void, work: () => Promise<unknown>, stored: string[], taken: string[]];
const cases: Case[] = [
  [
    'unlocks',
    () => {
      put(SECOND, 'ruleset', 'party', { ...emptyRulesetManifest(), characterOptions: { [ENTRY]: { scope: { parties: [PARTY], characters: [] } } } });
      put(ENTRY, 'item', 'selected', { lineageId: THIRD, name: { en: 'Whistle' }, description: { en: 'Hard to hear.' }, data: {} }, both);
    },
    () => reconcileUnlocks('c', keys, me),
    ['item again'],
    ['item tam'],
  ],
  [
    'encyclopedia',
    () => {
      put(ENTRY, 'wiki', 'selected', { lineageId: THIRD, title: 'The mill', type: 'authority', links: {}, doc, audience: watch }, both);
      put(SECOND, 'wiki_fragment', 'selected', { entryId: ENTRY, audience: watch, veil: 'hidden', part: 'inline', seq: 0, anchor: { path: [0], offset: 3, before: 'It ', after: ' stands' }, content: [{ type: 'text', text: 'secretly' }] }, both);
    },
    async () => reconcileWiki('c', (await loadWiki('c', keys, me)).items, await fetchWikiRecipients('c', me), keys, me),
    ['wiki again', 'wiki_fragment again'],
    ['wiki tam', 'wiki_fragment tam'],
  ],
  [
    'passages',
    () => {
      quest('party');
      put(SECOND, 'text_fragment', 'selected', { entryId: ENTRY, audience: watch, text: 'Under the stone.' }, both);
    },
    () => reconcileFragmentAudiences('c', keys, me),
    ['text_fragment again'],
    ['text_fragment tam'],
  ],
  [
    'quest audiences',
    () => quest('selected', { audience: watch }, both),
    async () => reconcileQuests('c', (await loadQuestBook('c', keys, me)).quests, await fetchQuestRecipients('c', me), keys, me),
    ['quest again'],
    ['quest tam'],
  ],
  [
    'quest links',
    () => {
      place(LAIR, 'gm');
      quest('party', { origin: { worldId: LAIR, text: '' } });
    },
    () => reconcileQuestLinks('c', keys, me),
    ['quest_secret new', 'quest again'],
    ['quest everyone'],
  ],
  [
    'places of notice boards',
    () => {
      place(LAIR, 'gm');
      put(ENTRY, 'quest_board', 'party', { name: 'Board', worldId: LAIR, show: 'always' });
    },
    () => reconcileBoardPlaces('c', keys, me),
    ['quest_secret new', 'quest_board again'],
    ['quest_board everyone'],
  ],
  [
    'notice boards shown at their place',
    () => {
      place(TOWN, 'party');
      put(SECOND, 'whereabouts', 'party', { parties: { [PARTY]: TOWN }, characters: {} });
      put(ENTRY, 'quest_board', 'selected', { name: 'Board', worldId: TOWN, show: 'place', audience: watch }, both);
    },
    () => reconcilePlaces('c', keys, me),
    ['quest_board again'],
    ['quest_board tam'],
  ],
  ['shop audiences', () => shop('selected', { audience: watch }, both), () => reconcileShopAudiences('c', keys, me), ['shop again'], ['shop tam']],
  [
    'shop links',
    () => {
      place(LAIR, 'gm');
      shop('party', { worldId: LAIR });
    },
    () => reconcileShopLinks('c', keys, me),
    ['shop_secret new', 'shop again'],
    ['shop everyone'],
  ],
  ['map audiences', () => map('selected', { audience: watch }, both), () => reconcileMapAudiences('c', keys, me), ['map again'], ['map tam']],
  [
    'map marks',
    () => {
      place(LAIR, 'gm');
      map('party', { placeId: LAIR });
    },
    () => reconcileMapMarks('c', keys, me),
    ['map_secret new', 'map again'],
    ['map everyone'],
  ],
  [
    'world links',
    () => {
      place(LAIR, 'gm');
      place(ENTRY, 'party', { parentId: LAIR });
    },
    () => reconcileWorldLinks('c', keys, me),
    ['world_secret new', 'world again'],
    ['world everyone'],
  ],
  [
    'world ties',
    () => {
      place(LAIR, 'gm', { type: 'organization' });
      place(ENTRY, 'party', { type: 'person' });
      put(SECOND, 'world_ties', 'party', { of: { kind: 'world', id: ENTRY }, member: [{ id: LAIR }] });
    },
    () => reconcileWorldTies('c', keys, me),
    ['world_ties new', 'world_ties again'],
    ['world_ties everyone'],
  ],
  [
    'ties of characters',
    () => {
      place(LAIR, 'gm', { type: 'organization' });
      put(SECOND, 'world_ties', 'party', { of: { kind: 'character', id: MIRAS }, member: [{ id: LAIR }] });
    },
    () => reconcileWorldTies('c', keys, me),
    ['world_ties new', 'world_ties again'],
    ['world_ties everyone'],
  ],
  [
    'whereabouts',
    () => {
      place(LAIR, 'gm');
      put(ENTRY, 'whereabouts', 'party', { parties: { [PARTY]: LAIR }, characters: {} });
    },
    () => reconcileWhereabouts('c', keys, me),
    ['world_secret new', 'whereabouts again'],
    ['whereabouts everyone'],
  ],
  [
    'keys of documents',
    () => {
      // Tam's key is gone already, so nobody is left to take it from
      paper(['mira'], ['mira']);
      for (const row of server.rows as Row[]) row.rekeyRequired = true;
    },
    () => reconcileDocumentKeys('c', keys, me),
    ['document again', 'document_text again'],
    [],
  ],
  ['documents given by half', () => paper(['mira'], ['mira', 'tam']), () => reconcileDocuments('c', keys, me, true), ['document_text again'], ['document_text tam']],
  [
    'documents in a chest',
    () => {
      paper(['mira', 'tam'], ['mira', 'tam']);
      put(THIRD, 'document_place', 'selected', { documentId: ENTRY, holder: watch, step: 'stored', from: null }, both);
    },
    () => reconcileDocuments('c', keys, me, true),
    ['document_place again', 'document_text again', 'document again'],
    ['document tam', 'document_text tam', 'document_place tam'],
  ],
  [
    'accepted quests',
    () => {
      quest('party', { status: 'offered' });
      server.answers['quest-acceptances'] = { acceptances: [{ questId: ENTRY, characterId: null, partyId: PARTY, acceptedBy: 'mira', createdAt: `2026-12-02T10:00:0${(posted += 1)}Z` }] };
    },
    () => processAcceptances('c', keys, me),
    ['quest again'],
    [],
  ],
];

describe('background runs', () => {
  it.each(cases)('%s: store what somebody stands for', async (_run, arrange, work, stored) => {
    arrange();
    await work();
    expect([...server.stored].sort()).toEqual([...stored].sort());
    expect(server.taken).toEqual([]);
  });

  it.each(cases)('%s: only take away what nobody has confirmed', async (_run, arrange, work, _stored, taken) => {
    arrange();
    for (const row of server.rows as Row[]) if (row.kind !== 'ruleset') row.former = { state: 'unconfirmed', by: '' };
    await work();
    expect(server.stored).toEqual([]);
    expect([...server.taken].sort()).toEqual([...taken].sort());
  });

  it('hand out nothing on the word of rules nobody has confirmed, and still take away', async () => {
    const unlock = (holders: string[]) => {
      server.rows = [];
      put(SECOND, 'ruleset', 'party', { ...emptyRulesetManifest(), characterOptions: { [ENTRY]: { scope: { parties: [PARTY], characters: [] } } } }, { former: { state: 'unconfirmed', by: '' } });
      put(ENTRY, 'item', holders.length > 0 ? 'selected' : 'gm', { lineageId: THIRD, name: { en: 'Whistle' }, description: { en: 'Hard to hear.' }, data: {} }, { holders });
    };
    unlock([]);
    await reconcileUnlocks('c', keys, me);
    expect(server.taken).toEqual([]);
    unlock(['mira', 'tam']);
    await reconcileUnlocks('c', keys, me);
    expect(server.stored).toEqual([]);
    expect(server.taken).toEqual(['item tam']);
  });

  it('take a row from the players only once, and give it back when a DM has confirmed it', async () => {
    const taken = (former?: Row['former']) => {
      server.rows = [];
      place(TOWN, 'party');
      place(LAIR, 'gm');
      for (const [rowId, kind] of [[ENTRY, 'world'], [SECOND, 'shop'], [THIRD, 'quest']] as const) {
        ({ world: () => place(ENTRY, 'party', { parentId: TOWN }), shop: () => shop('party', { worldId: TOWN }), quest: () => quest('party', { origin: { worldId: TOWN, text: '' } }) })[kind]();
        Object.assign((server.rows as Row[]).at(-1)!, { id: rowId, withheld: true, rekeyRequired: true, ...(former ? { former } : {}) });
      }
    };
    const runs = async () => {
      await reconcileWorldLinks('c', keys, me);
      await reconcileShopLinks('c', keys, me);
      await reconcileQuestLinks('c', keys, me);
    };
    taken({ state: 'unconfirmed', by: '' });
    await runs();
    expect([server.stored, server.taken]).toEqual([[], []]);
    taken();
    await runs();
    expect(server.stored).toEqual(expect.arrayContaining(['world again', 'shop again', 'quest again']));
  });
});

describe('articles and entries', () => {
  it('make no entry from an article nobody has confirmed', async () => {
    const run = () => bringTogether('c', keys, me, 'en', { locatedIn: 'in', partOf: 'part of', memberOf: 'member of' });
    const article = (former?: Row['former']) => {
      server.rows = [];
      put(ENTRY, 'wiki', 'party', { lineageId: THIRD, title: 'The mill', type: 'city', links: {}, doc }, former ? { former } : {});
    };
    article({ state: 'unconfirmed', by: '' });
    await run();
    expect(server.stored).toEqual([]);
    article();
    await run();
    expect(server.stored).toContain('world new');
  });
});

describe('what a DM does with a quest nobody has confirmed', () => {
  it('books no reward', async () => {
    quest('party', { status: 'active' });
    await bookQuestParts('c', ENTRY, ['final'], { status: 'completed' }, keys, me);
    expect(server.stored).toContain('quest again');
    server.stored.length = 0;
    for (const row of server.rows as Row[]) row.former = { state: 'unconfirmed', by: '' };
    await expect(bookQuestParts('c', ENTRY, ['final'], { status: 'completed' }, keys, me)).rejects.toThrow('quest-unconfirmed');
    expect(server.stored).toEqual([]);
  });
});

describe('who loses a row', () => {
  const row = (visibility: 'gm' | 'party' | 'selected', holders: string[] = [], withheld?: true) => ({ visibility, holders, ...(withheld ? { withheld } : {}) });
  const to = (...users: string[]) => ({ visibility: 'selected' as const, recipients: users.map((userId) => ({ userId })) });

  it('is everyone, some or nobody', () => {
    expect(losing(row('party'), 'hide')).toBeNull();
    expect(losing(row('party'), to('mira'))).toBeNull();
    expect(losing(row('party'), { visibility: 'party' })).toEqual([]);
    expect(losing(row('selected', ['mira', 'tam']), to('mira', 'ole'))).toEqual(['tam']);
    expect(losing(row('selected', ['mira']), { visibility: 'gm' })).toBeNull();
    // Nobody reads these as it is
    for (const closed of [row('gm'), row('party', [], true), row('selected')]) expect(losing(closed, 'hide')).toEqual([]);
  });
});
