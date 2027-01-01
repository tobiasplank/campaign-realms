import { beforeEach, describe, expect, it, vi } from 'vitest';

/** What is stored in which order: nobody may receive a text before its seal */
const { steps, named, server } = vi.hoisted(() => ({ steps: [] as string[], named: [] as string[], server: { records: [] as unknown[], opened: {} as Record<string, unknown>, passages: new Map<string, unknown[]>(), seals: [] as unknown[], steps: [] as unknown[], people: {} as unknown, failOn: '', gone: '' } }));
const ANY_ID = '01a2a900-0000-7000-8000-0000000000ff';
const zeros = (bytes: number) => Buffer.alloc(bytes).toString('base64');
const ENVELOPE = { v: 1 as const, iv: zeros(12), ct: zeros(1024), sig: zeros(3374), keyVersion: 1, revision: 1 };
/** One stored row or call; `server.failOn` makes it fail */
const { step } = vi.hoisted(() => ({
  step: (text: string) => {
    if (text === server.failOn) throw new Error('refused');
    steps.push(text);
  },
}));

vi.mock('../../campaignContent/client', async (original) => ({
  ContentRequestError: (await original<typeof import('../../campaignContent/client')>()).ContentRequestError,
  saveCampaignContent: async (_kinds: unknown, input: { kind: string; visibility: string; rekey?: boolean; recipients?: { userId: string }[]; textId?: string }) => {
    // The server's own check, so a save it would refuse fails here too; the short ids of these tests stand for real ones
    const { parseSaveContentBody, toSaveBody } = await import('../../campaignContent/wire');
    const body = toSaveBody({ ...(input as { kind: 'document'; visibility: 'gm' }), textId: input.textId && ANY_ID }, ENVELOPE, []);
    if (!parseSaveContentBody(JSON.parse(JSON.stringify(body)))) throw new Error('invalid request');
    if (input.textId) named.push(input.textId);
    step([input.kind, input.visibility, ...(input.rekey ? ['rekey', ...(input.recipients ?? []).map((recipient) => recipient.userId)] : [])].join(':'));
    return {};
  },
  checkDeletable: async () => undefined,
  deleteCampaignContent: async (_campaign: string, id: string) => {
    if (id === server.gone) throw new ContentRequestError(404, 'gone');
    steps.push(`delete:${id}`);
  },
  fetchCampaignContent: async () => server.records,
  fetchContentOutline: async () => server.records,
  openCampaignContent: async (_kinds: unknown, record: { id: string }) => server.opened[record.id] ?? { ok: false },
}));
vi.mock('../../campaignContent/library', () => ({ saveWithRetry: (work: () => Promise<unknown>) => work() }));
vi.mock('../../wiki/store', async (original) => ({ ...(await original<typeof import('../../wiki/store')>()), fetchWikiRecipients: async () => server.people }));
vi.mock('../../textFragments', () => ({
  loadFragments: async () => server.passages,
  deleteFragments: async () => undefined,
  saveFragments: async (...args: unknown[]) => step(['passages', args[8] ?? 'audience', ...(args[10] as string[])].join(':')),
  alignFragments: async (...args: unknown[]) => step(['passages', args[7] ?? 'audience', ...(args[8] as string[])].join(':')),
}));
vi.mock('../seals', () => ({
  fetchDocumentNotes: async () => ({ seals: server.seals, steps: server.steps, sealedKeys: [] }),
  sealDocument: async () => step('seal'),
  breakSeal: async () => step('break'),
  isWhole: (seal: { brokenAt: string | null } | null | undefined) => Boolean(seal && seal.brokenAt === null),
}));

import { ContentRequestError } from '../../campaignContent/client';
import { assembleDocuments, deleteDocument, canReceive, GIVING_MS, giveDocument, reconcileDocumentKeys, reconcileDocuments, saveDocument, type DocumentWriter, type OpenDocument, type OpenRow, type SaveDocumentInput } from '..';
import type { DocumentPayload, DocumentTextPayload } from '../document';
import type { DocumentNotes, DocumentSeal } from '../seals';

const row = <T,>(id: string, payload: T, change: Partial<OpenRow<T>['record']> = {}): OpenRow<T> => ({ id, payload, handle: {} as OpenRow<T>['handle'], record: { id, visibility: 'gm', createdAt: '2026-12-24T10:00:00Z', ...change } as OpenRow<T>['record'] });
const outside = (id: string, textId: string, change: Partial<DocumentPayload> = {}) => row<DocumentPayload>(id, { v: 1, kind: 'letter', cover: '', textId, ...change });
const inside = (id: string, documentId: string, change: Partial<OpenRow<unknown>['record']> = {}) => row<DocumentTextPayload>(id, { v: 1, documentId, title: 'To Mira', pages: ['Come at once.'] }, change);
const heldBy = (...users: string[]) => ({ visibility: 'selected', rekeyRequired: false, grants: users.map((recipientId) => ({ recipientKind: 'user', recipientId })) }) as unknown as Partial<OpenRow<unknown>['record']>;
const seal = (textId: string, brokenAt: string | null = null): DocumentSeal => ({ textId, sealedAt: '2026-12-24T10:00:00Z', brokenAt, brokenBy: null });
const notes = (seals: DocumentSeal[] = []): DocumentNotes => ({ seals, steps: [], sealedKeys: [] });
const passage = { id: 'p', payload: { audience: 'gm', text: 'It is forged.' } } as never;
const writer = (isDm: boolean): DocumentWriter => ({ isDm, keys: {} as DocumentWriter['keys'], identity: { userId: 'mira', publicKeys: {} } as DocumentWriter['identity'] });
const input = (change: Partial<SaveDocumentInput> = {}): SaveDocumentInput => ({ campaignId: 'c', outside: { kind: 'letter', cover: '' }, inside: { title: 'To Mira', pages: ['Come at once.'] }, secret: null, fragments: [], previous: null, ...change });
const only = (list: OpenDocument[]): OpenDocument => list[0];
const [X, Y, Z, P, E, GONE] = [1, 2, 3, 4, 5, 6].map((n) => `01a2a900-0000-7000-8000-00000000000${n}`);
/** x: mira, y: tam, z: nobody's key is known; the party p holds x and y, the party e nobody who is still active */
const recipients = {
  characters: [{ characterId: X, ownerId: 'mira' }, { characterId: Y, ownerId: 'tam' }, { characterId: Z, ownerId: 'ole' }],
  memberships: [{ partyId: P, characterId: X, status: 'active' }, { partyId: P, characterId: Y, status: 'active' }, { partyId: E, characterId: Z, status: 'active' }, { partyId: E, characterId: X, status: 'left' }],
  publicKeys: [{ userId: 'mira', publicKeys: {} }, { userId: 'tam', publicKeys: {} }],
} as unknown as Parameters<typeof giveDocument>[3];
const noKeys = {} as DocumentWriter['keys'];
const me = {} as DocumentWriter['identity'];

beforeEach(() => {
  steps.length = named.length = 0;
  Object.assign(server, { records: [], opened: {}, passages: new Map(), seals: [], steps: [], people: recipients, failOn: '', gone: '' });
});

describe('assembling documents', () => {
  it('knows open, sealed and unreadable documents', () => {
    const list = assembleDocuments(
      { outsides: [outside('a', 'ta'), outside('b', 'tb'), outside('c', 'tc'), outside('d', 'td')], insides: [inside('ta', 'a')], secrets: [], places: [] },
      notes([seal('tb'), seal('td', '2026-12-24T11:00:00Z')]),
      new Map(),
    );
    expect(list.map((document) => [document.id, document.inside.state])).toEqual([['a', 'open'], ['b', 'sealed'], ['c', 'unreadable'], ['d', 'unreadable']]);
  });

  it('never shows the text of another document', () => {
    expect(only(assembleDocuments({ outsides: [outside('a', 'tb')], insides: [inside('tb', 'b')], secrets: [], places: [] }, notes(), new Map())).inside.state).toBe('unreadable');
  });

  it('stays open for DM roles while the seal is whole', () => {
    const document = only(assembleDocuments({ outsides: [outside('a', 'ta', { seal: 'red' })], insides: [inside('ta', 'a')], secrets: [], places: [] }, notes([seal('ta')]), new Map()));
    expect(document.inside.state).toBe('open');
    expect(document.seal?.brokenAt).toBeNull();
  });
});

describe('storing documents', () => {
  const stored = (sealed: DocumentSeal | null, change: Partial<DocumentPayload> = {}) => only(assembleDocuments({ outsides: [outside('a', 'ta', change)], insides: [inside('ta', 'a')], secrets: [], places: [] }, notes(sealed ? [sealed] : []), new Map()));

  it('seals before the outside appears, and holds the passages back', async () => {
    await saveDocument(input({ outside: { kind: 'letter', cover: '', seal: 'red' }, fragments: [{ id: 'p', audience: `c:${X}`, text: 'x' }], secret: { notes: 'Forged', folder: '' } }), recipients, writer(true));
    expect(steps).toEqual(['document_text:gm', 'seal', 'passages:gm', 'document_secret:gm', 'document:gm']);
  });

  it('keeps notes and passages out of what players write', async () => {
    await saveDocument(input({ secret: { notes: 'x', folder: '' }, fragments: [{ id: 'p', audience: 'gm', text: 'x' }] }), null, writer(false));
    expect(steps).toEqual(['document_text:selected', 'document:selected']);
  });

  it('opens the document when the wax is taken off, and seals again when it is back', async () => {
    await saveDocument(input({ previous: stored(seal('ta'), { seal: 'red' }) }), recipients, writer(true));
    // Holders get the new text, never the one it replaces
    expect(steps).toEqual(['document_text:gm', 'break', 'document:gm']);
    steps.length = 0;
    await saveDocument(input({ outside: { kind: 'letter', cover: '', seal: 'red' }, previous: stored(seal('ta', '2026-12-24T11:00:00Z')) }), recipients, writer(true));
    // Holders already have the key: the seal comes before the new text
    expect(steps).toEqual(['seal', 'document_text:gm', 'document:gm']);
    steps.length = 0;
    // Broken by a player: an ordinary save doesn't mend it
    await saveDocument(input({ outside: { kind: 'letter', cover: 'New', seal: 'red' }, previous: stored(seal('ta', '2026-12-24T11:00:00Z'), { seal: 'red' }) }), recipients, writer(true));
    expect(steps).not.toContain('seal');
  });

  it('keeps a document closed when a step fails, and goes on from there', async () => {
    const waxed = { outside: { kind: 'letter', cover: '', seal: 'red' } } as const;
    server.failOn = 'document_text:gm';
    await expect(saveDocument(input({ ...waxed, previous: stored(null) }), recipients, writer(true))).rejects.toThrow('refused');
    expect(steps).toEqual(['seal']);
    steps.length = 0;
    server.failOn = '';
    await saveDocument(input({ ...waxed, previous: stored(seal('ta')) }), recipients, writer(true));
    expect(steps).toEqual(['document_text:gm', 'document:gm']);
    steps.length = 0;
    // Not sealed: the text isn't sent
    server.failOn = 'seal';
    await expect(saveDocument(input({ ...waxed, previous: stored(null) }), recipients, writer(true))).rejects.toThrow('refused');
    expect(steps).toEqual([]);
    // The wax stays on when it can't be broken
    server.failOn = 'break';
    await expect(saveDocument(input({ previous: stored(seal('ta'), { seal: 'red' }) }), recipients, writer(true))).rejects.toThrow('refused');
    expect(steps).toEqual(['document_text:gm']);
  });

  it('gives the inside first and takes the outside back first', async () => {
    const document = stored(null, { seal: 'red' });
    await giveDocument('c', document, `c:${X}`, recipients, {} as DocumentWriter['keys'], {} as DocumentWriter['identity']);
    expect(steps).toEqual(['document_place:selected', 'seal', 'document_text:selected:rekey:mira', 'document:selected:rekey:mira']);
    steps.length = 0;
    await giveDocument('c', held('mira'), 'gm', recipients, noKeys, me);
    expect(steps).toEqual(['document:gm:rekey', 'document_text:gm:rekey']);
  });

  const held = (...users: string[]) => only(assembleDocuments({ outsides: [{ ...outside('a', 'ta'), record: { ...outside('a', 'ta').record, ...heldBy(...users) } }], insides: [inside('ta', 'a', heldBy(...users))], secrets: [], places: [] }, notes(), new Map()));

  it('takes nothing from a holder before the next one has it', async () => {
    await giveDocument('c', held('mira'), `c:${Y}`, recipients, noKeys, me);
    expect(steps).toEqual(['document_place:selected', 'document_text:selected:rekey:tam:mira', 'document:selected:rekey:tam', 'document_text:selected:rekey:tam']);
    steps.length = 0;
    // The outside fails: the former holder still has both parts
    server.failOn = 'document:selected:rekey:tam';
    await expect(giveDocument('c', held('mira'), `c:${Y}`, recipients, noKeys, me)).rejects.toThrow('refused');
    expect(steps).toEqual(['document_place:selected', 'document_text:selected:rekey:tam:mira']);
    steps.length = 0;
    server.failOn = '';
    // From a party to one of its members, and the other way
    await giveDocument('c', held('mira', 'tam'), `c:${X}`, recipients, noKeys, me);
    expect(steps).toEqual(['document_place:selected', 'document:selected:rekey:mira', 'document_text:selected:rekey:mira']);
    steps.length = 0;
    await giveDocument('c', held('mira'), `p:${P}`, recipients, noKeys, me);
    expect(steps).toEqual(['document_place:selected', 'document_text:selected:rekey:mira:tam', 'document:selected:rekey:mira:tam']);
  });

  it('hands the passages on with the document', async () => {
    const withPassage = (...users: string[]): OpenDocument => {
      const document = held(...users);
      return { ...document, inside: { ...document.inside, fragments: [passage] } as OpenDocument['inside'] };
    };
    await giveDocument('c', withPassage('mira'), `c:${Y}`, recipients, noKeys, me);
    expect(steps.at(-1)).toBe('passages:audience:tam');
    await giveDocument('c', withPassage('mira'), 'gm', recipients, noKeys, me);
    expect(steps.at(-1)).toBe('passages:audience');
    // Wax that is sealed only now: they wait with the DM roles
    await giveDocument('c', { ...withPassage(), payload: { ...held().payload, seal: 'red' } }, `c:${X}`, recipients, noKeys, me);
    expect(steps.at(-1)).toBe('passages:gm:mira');
    // The document has arrived, so giving did not fail; the automat hands the passages on
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    server.failOn = 'passages:audience:tam';
    await expect(giveDocument('c', withPassage('mira'), `c:${Y}`, recipients, noKeys, me)).resolves.toBe(3);
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it('saves passages only for those who hold the document', async () => {
    const fragments = [{ id: 'p', audience: `c:${X}`, text: 'x' }];
    await saveDocument(input({ fragments }), recipients, writer(true));
    expect(steps).toContain('passages:audience');
    steps.length = 0;
    await saveDocument(input({ fragments, previous: held('mira') }), recipients, writer(true));
    expect(steps).toContain('passages:audience:mira');
  });

  it('refuses audiences nobody is behind before anything changes', async () => {
    expect([`c:${X}`, `p:${P}`, `p:${E}`, `c:${Z}`, `p:${GONE}`].map((audience) => canReceive(audience, recipients))).toEqual([true, true, false, false, false]);
    await expect(giveDocument('c', stored(null, { seal: 'red' }), `p:${E}`, recipients, noKeys, me)).rejects.toThrow('nobody-to-receive');
    expect(steps).toEqual([]);
  });

  it('gives documents a new key after a holder left', async () => {
    const add = (id: string, kind: string, rekeyRequired: boolean, ...users: string[]) => {
      server.records.push({ ...heldBy(...users), id, kind, rekeyRequired });
      server.opened[id] = { ok: true, value: { kind, payload: {} }, handle: {} };
    };
    add('a', 'document', true, 'mira');
    add('ta', 'document_text', true, 'mira');
    add('alone', 'document', true);
    add('fine', 'document', false, 'mira');
    // Ole's changed key is not confirmed: a new key without Ole would take it away for good
    add('later', 'document', true, 'mira', 'ole');
    expect(await reconcileDocumentKeys('c', noKeys, me)).toBe(3);
    expect(steps).toEqual(['document:selected:rekey:mira', 'document_text:selected:rekey:mira', 'document:gm:rekey']);
  });

  it('names the inside of a document only when both name each other', async () => {
    const add = (id: string, kind: string, payload: object) => {
      server.records.push({ ...heldBy('mira'), id, kind, rekeyRequired: kind === 'document' });
      server.opened[id] = { ok: true, value: { kind, payload }, handle: {} };
    };
    add('ta', 'document_text', { documentId: 'a' });
    add('a', 'document', { textId: 'ta' });
    // Its writer claims the inside of another document: the server would believe a DM role
    add('b', 'document', { textId: 'ta' });
    expect(await reconcileDocumentKeys('c', noKeys, me)).toBe(2);
    expect(named).toEqual(['ta']);
  });

  it('gives the others their key when a document lacks its inside or can’t be stored', async () => {
    const add = (id: string, kind: string, payload: object, ...users: string[]) => {
      server.records.push({ ...heldBy(...users), id, kind, rekeyRequired: true });
      server.opened[id] = { ok: true, value: { kind, payload }, handle: {} };
    };
    add('lost', 'document', { textId: 'gone' }, 'mira');
    add('refused', 'document', { textId: 'gone' }, 'tam');
    add('ta', 'document_text', { documentId: 'a' }, 'mira');
    add('a', 'document', { textId: 'ta' }, 'mira');
    server.failOn = 'document:selected:rekey:tam';
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await reconcileDocumentKeys('c', noKeys, me)).toBe(3);
    expect(steps).toEqual(['document:selected:rekey:mira', 'document_text:selected:rekey:mira', 'document:selected:rekey:mira']);
    expect(named).toEqual(['ta']);
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });

  it('never saves or gives what the page can’t read, and deletes the outside last', async () => {
    const sealed = only(assembleDocuments({ outsides: [outside('a', 'ta')], insides: [], secrets: [], places: [] }, notes([seal('ta')]), new Map()));
    await expect(saveDocument(input({ previous: sealed }), recipients, writer(true))).rejects.toThrow('document-not-open');
    await expect(giveDocument('c', sealed, 'gm', recipients, {} as DocumentWriter['keys'], {} as DocumentWriter['identity'])).rejects.toThrow('document-not-open');
    expect(steps).toEqual([]);
    await deleteDocument('c', stored(null));
    expect(steps).toEqual(['delete:ta', 'delete:a']);
  });
});

describe('bringing documents in line', () => {
  const NOW = Date.parse('2026-12-24T12:00:00Z');
  const at = (ms: number) => new Date(NOW - ms).toISOString();
  /** A document as the server has it: who holds its outside and its inside, and when both were stored */
  const add = (id: string, outer: string[], inner: string[], age = GIVING_MS) => {
    for (const [rowId, kind, users, payload] of [
      [id, 'document', outer, { v: 1, kind: 'letter', cover: '', textId: `t${id}` }],
      [`t${id}`, 'document_text', inner, { v: 1, documentId: id, title: id, pages: [''] }],
    ] as const) {
      server.records.push({ ...heldBy(...users), id: rowId, kind, createdAt: at(age), updatedAt: at(age) });
      server.opened[rowId] = { ok: true, value: { kind, payload }, handle: {} };
    }
  };
  /** A row that says who carries it */
  const place = (id: string, documentId: string, holder: string | null, users: string[], createdAt = at(GIVING_MS), creatorId: string | null = 'dm') => {
    server.records.push({ ...heldBy(...users), id, kind: 'document_place', createdAt, updatedAt: createdAt, creatorId });
    server.opened[id] = { ok: true, value: { kind: 'document_place', payload: { v: 1, documentId, holder, step: 'stored', from: null } }, handle: {} };
  };
  const run = (check = true) => reconcileDocuments('c', noKeys, me, check, NOW);

  it('leaves documents alone that are where they belong', async () => {
    expect(await run()).toBe(true);
    add('a', ['mira', 'tam'], ['tam', 'mira']);
    place('pa', 'a', `p:${P}`, ['mira', 'tam']);
    add('b', [], []);
    expect(await run()).toBe(true);
    expect(steps).toEqual([]);
  });

  it('ends giving that broke off: the outside decides who has it', async () => {
    // Mira keeps it, Tam's key came too early
    add('a', ['mira'], ['mira', 'tam']);
    // Tam has it, Mira's key was left behind
    add('b', ['tam'], ['mira', 'tam']);
    // Taken back, the inside was left behind
    add('c', [], ['mira']);
    // Not given yet
    add('d', [], ['tam']);
    expect(await run()).toBe(true);
    expect(steps).toEqual(['document_text:selected:rekey:mira', 'document_text:selected:rekey:tam', 'document_text:gm:rekey', 'document_text:gm:rekey']);
  });

  it('waits while a document may still be on its way, or a holder has no confirmed key', async () => {
    add('a', ['mira'], ['mira', 'tam'], GIVING_MS - 1);
    expect(await run()).toBe(false);
    server.records.length = 0;
    add('b', ['ole'], ['mira', 'ole']);
    expect(await run()).toBe(false);
    expect(steps).toEqual([]);
  });

  it('goes on with the others when one can’t be stored, and comes back for it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    add('a', ['mira'], ['mira', 'tam']);
    add('b', ['tam'], ['mira', 'tam']);
    server.failOn = 'document_text:selected:rekey:mira';
    expect(await run()).toBe(false);
    expect(steps).toEqual(['document_text:selected:rekey:tam']);
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it('looks for half given documents only when asked', async () => {
    add('a', ['mira'], ['mira', 'tam']);
    expect(await run(false)).toBe(true);
    expect(steps).toEqual([]);
  });

  it('gives passages only to those who hold both parts, and keeps them while the seal is whole', async () => {
    add('a', ['mira'], ['mira', 'tam'], 0);
    add('b', ['tam'], ['tam']);
    add('c', ['mira'], ['mira']);
    server.records.push({ id: 'p', kind: 'text_fragment' });
    server.passages = new Map(['ta', 'tb', 'tc'].map((id) => [id, [passage]]));
    server.seals = [seal('tb'), seal('tc', '2026-12-24T11:00:00Z')];
    expect(await run(false)).toBe(false);
    expect(steps.sort()).toEqual(['passages:audience:mira', 'passages:audience:mira', 'passages:gm:tam']);
  });

  it('lets what lies in a chest follow the party', async () => {
    // Tam joined
    add('a', ['mira'], ['mira']);
    place('pa', 'a', `p:${P}`, ['mira']);
    expect(await run()).toBe(true);
    expect(steps).toEqual(['document_place:selected:rekey:mira:tam', 'document_text:selected:rekey:mira:tam', 'document:selected:rekey:mira:tam']);
  });

  it('keeps it in the chest of a party without players, and hands it out again', async () => {
    const empty = { ...recipients, memberships: [] };
    server.people = empty;
    add('a', ['mira'], ['mira']);
    place('pa', 'a', `p:${P}`, ['mira']);
    // The claim fits nobody who holds it: Mira may also have been given it by someone who says so wrongly
    expect(await run()).toBe(true);
    expect(steps).toEqual([]);
    server.people = recipients;
    server.records.length = 0;
    add('b', [], []);
    server.records.forEach((record) => Object.assign(record as object, { visibility: 'gm' }));
    place('pb', 'b', `p:${P}`, []);
    expect(await run()).toBe(true);
    expect(steps).toEqual(['document_place:selected:rekey:mira:tam', 'document_text:selected:rekey:mira:tam', 'document:selected:rekey:mira:tam']);
  });

  it('never follows a burnt document or a place that is just changing, and clears older places', async () => {
    add('a', [], []);
    place('pa', 'a', null, []);
    place('pa-old', 'a', `p:${P}`, ['mira'], at(2 * GIVING_MS));
    // A Dungeon Master is giving it to the party right now: the place stands, the document follows
    add('b', ['mira'], ['mira']);
    place('pb', 'b', `p:${P}`, ['mira'], at(1000));
    expect(await run()).toBe(false);
    expect(steps).toEqual(['delete:pa-old']);
    // A step of a member was faster
    server.records.length = 0;
    add('a', [], []);
    place('pa', 'a', null, []);
    place('pa-old', 'a', `p:${P}`, ['mira'], at(2 * GIVING_MS));
    server.gone = 'pa-old';
    expect(await run()).toBe(true);
  });

  it('follows no row that a member wrote for another document', async () => {
    // Tam has it alone; Mira wrote its id into the place of a letter of her own
    add('a', ['tam'], ['tam']);
    place('pa', 'a', `c:${Y}`, ['tam'], at(2 * GIVING_MS), null);
    add('m', ['mira'], ['mira']);
    place('pm', 'a', `p:${P}`, ['mira'], at(GIVING_MS), null);
    const step = (documentId: string, placeId: string) => ({ documentId, placeId, by: 'mira', at: at(GIVING_MS) });
    server.steps = [step('a', 'pa'), step('m', 'pm')];
    expect(await run()).toBe(true);
    // Nor one a Dungeon Master took back
    server.records.length = 0;
    add('b', [], []);
    add('m', ['mira'], ['mira']);
    place('pm', 'b', `p:${P}`, ['mira'], at(GIVING_MS), null);
    server.steps = [{ ...step('b', 'pm'), placeId: null }, step('m', 'pm')];
    expect(await run()).toBe(true);
    expect(steps).toEqual([]);
  });

  it('follows the row of the last step, and clears what it stored when the document goes', async () => {
    add('a', ['mira'], ['mira']);
    place('pa', 'a', `p:${P}`, ['mira'], at(GIVING_MS), null);
    server.steps = [{ documentId: 'a', placeId: 'pa', by: 'mira', at: at(GIVING_MS) }];
    expect(await run()).toBe(true);
    expect(steps[0]).toBe('document_place:selected:rekey:mira:tam');
    // The step stored a row that names another document
    const [document] = assembleDocuments({ outsides: [outside('m', 'tm')], insides: [inside('tm', 'm')], secrets: [], places: [] }, { ...notes(), steps: [{ documentId: 'm', placeId: 'pm', by: 'mira', at: at(0) }] }, new Map());
    steps.length = 0;
    await deleteDocument('c', document);
    expect(steps).toEqual(['delete:pm', 'delete:tm', 'delete:m']);
  });

  it('puts what a party got before there were places into its chest', async () => {
    add('a', ['mira', 'tam'], ['mira', 'tam']);
    expect(await run()).toBe(true);
    expect(steps).toEqual(['document_place:selected']);
  });
});
