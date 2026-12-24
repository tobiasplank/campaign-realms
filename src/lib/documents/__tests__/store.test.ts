import { beforeEach, describe, expect, it, vi } from 'vitest';

/** What is stored in which order: nobody may receive a text before its seal */
const { steps, server } = vi.hoisted(() => ({ steps: [] as string[], server: { records: [] as unknown[], opened: {} as Record<string, unknown>, people: {} as unknown, failOn: '' } }));
/** One stored row or call; `server.failOn` makes it fail */
const { step } = vi.hoisted(() => ({
  step: (text: string) => {
    if (text === server.failOn) throw new Error('refused');
    steps.push(text);
  },
}));

vi.mock('../../campaignContent/client', () => ({
  saveCampaignContent: async (_kinds: unknown, input: { kind: string; visibility: string; rekey?: boolean; recipients?: { userId: string }[] }) =>
    step([input.kind, input.visibility, ...(input.rekey ? ['rekey', ...(input.recipients ?? []).map((recipient) => recipient.userId)] : [])].join(':')),
  deleteCampaignContent: async (_campaign: string, id: string) => void steps.push(`delete:${id}`),
  fetchCampaignContent: async () => server.records,
  fetchContentOutline: async () => server.records,
  openCampaignContent: async (_kinds: unknown, record: { id: string }) => server.opened[record.id] ?? { ok: false },
}));
vi.mock('../../campaignContent/library', () => ({ saveWithRetry: (work: () => Promise<unknown>) => work() }));
vi.mock('../../wiki/store', async (original) => ({ ...(await original<typeof import('../../wiki/store')>()), fetchWikiRecipients: async () => server.people }));
vi.mock('../../textFragments', () => ({
  loadFragments: async () => new Map(),
  deleteFragments: async () => undefined,
  saveFragments: async (...args: unknown[]) => void steps.push(`passages:${args[8] ?? 'audience'}`),
  alignFragments: async () => undefined,
}));
vi.mock('../seals', () => ({
  fetchSeals: async () => [],
  sealDocument: async () => step('seal'),
  breakSeal: async () => step('break'),
  isWhole: (seal: { brokenAt: string | null } | null | undefined) => Boolean(seal && seal.brokenAt === null),
}));

import { assembleDocuments, deleteDocument, canReceive, documentsWithPassages, giveDocument, reconcileDocumentKeys, saveDocument, type DocumentWriter, type OpenDocument, type OpenRow, type SaveDocumentInput } from '..';
import type { DocumentPayload, DocumentTextPayload } from '../document';
import type { DocumentSeal } from '../seals';

const row = <T,>(id: string, payload: T, change: Partial<OpenRow<T>['record']> = {}): OpenRow<T> => ({ id, payload, handle: {} as OpenRow<T>['handle'], record: { id, visibility: 'gm', createdAt: '2026-12-24T10:00:00Z', ...change } as OpenRow<T>['record'] });
const outside = (id: string, textId: string, change: Partial<DocumentPayload> = {}) => row<DocumentPayload>(id, { v: 1, kind: 'letter', cover: '', textId, ...change });
const inside = (id: string, documentId: string, change: Partial<OpenRow<unknown>['record']> = {}) => row<DocumentTextPayload>(id, { v: 1, documentId, title: 'To Mira', pages: ['Come at once.'] }, change);
const heldBy = (...users: string[]) => ({ visibility: 'selected', rekeyRequired: false, grants: users.map((recipientId) => ({ recipientKind: 'user', recipientId })) }) as unknown as Partial<OpenRow<unknown>['record']>;
const seal = (textId: string, brokenAt: string | null = null): DocumentSeal => ({ textId, sealedAt: '2026-12-24T10:00:00Z', brokenAt, brokenBy: null });
const passage = (held: boolean) => ({ id: 'p', payload: { held: held ? true : undefined } }) as never;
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
  steps.length = 0;
  Object.assign(server, { records: [], opened: {}, people: recipients, failOn: '' });
});

describe('assembling documents', () => {
  it('knows open, sealed and unreadable documents', () => {
    const list = assembleDocuments(
      { outsides: [outside('a', 'ta'), outside('b', 'tb'), outside('c', 'tc'), outside('d', 'td')], insides: [inside('ta', 'a')], secrets: [] },
      [seal('tb'), seal('td', '2026-12-24T11:00:00Z')],
      new Map(),
    );
    expect(list.map((document) => [document.id, document.inside.state])).toEqual([['a', 'open'], ['b', 'sealed'], ['c', 'unreadable'], ['d', 'unreadable']]);
  });

  it('never shows the text of another document', () => {
    expect(only(assembleDocuments({ outsides: [outside('a', 'tb')], insides: [inside('tb', 'b')], secrets: [] }, [], new Map())).inside.state).toBe('unreadable');
  });

  it('stays open for DM roles while the seal is whole', () => {
    const document = only(assembleDocuments({ outsides: [outside('a', 'ta', { seal: 'red' })], insides: [inside('ta', 'a')], secrets: [] }, [seal('ta')], new Map()));
    expect(document.inside.state).toBe('open');
    expect(document.seal?.brokenAt).toBeNull();
  });

  it('finds passages that are not where the seal says', () => {
    const make = (whole: boolean, held: boolean) =>
      only(assembleDocuments({ outsides: [outside('a', 'ta')], insides: [inside('ta', 'a')], secrets: [] }, [seal('ta', whole ? null : '2026-12-24T11:00:00Z')], new Map([['ta', [passage(held)]]])));
    expect(documentsWithPassages([make(true, true), make(false, false)])).toHaveLength(0);
    expect(documentsWithPassages([make(false, true), make(true, false)])).toHaveLength(2);
  });
});

describe('storing documents', () => {
  const stored = (sealed: DocumentSeal | null, change: Partial<DocumentPayload> = {}) => only(assembleDocuments({ outsides: [outside('a', 'ta', change)], insides: [inside('ta', 'a')], secrets: [] }, sealed ? [sealed] : [], new Map()));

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
    expect(steps).toEqual(['seal', 'document_text:selected:rekey:mira', 'document:selected:rekey:mira']);
    steps.length = 0;
    await giveDocument('c', held('mira'), 'gm', recipients, noKeys, me);
    expect(steps).toEqual(['document:gm:rekey', 'document_text:gm:rekey']);
  });

  const held = (...users: string[]) => only(assembleDocuments({ outsides: [{ ...outside('a', 'ta'), record: { ...outside('a', 'ta').record, ...heldBy(...users) } }], insides: [inside('ta', 'a', heldBy(...users))], secrets: [] }, [], new Map()));

  it('takes nothing from a holder before the next one has it', async () => {
    await giveDocument('c', held('mira'), `c:${Y}`, recipients, noKeys, me);
    expect(steps).toEqual(['document_text:selected:rekey:tam:mira', 'document:selected:rekey:tam', 'document_text:selected:rekey:tam']);
    steps.length = 0;
    // The outside fails: the former holder still has both parts
    server.failOn = 'document:selected:rekey:tam';
    await expect(giveDocument('c', held('mira'), `c:${Y}`, recipients, noKeys, me)).rejects.toThrow('refused');
    expect(steps).toEqual(['document_text:selected:rekey:tam:mira']);
    steps.length = 0;
    server.failOn = '';
    // From a party to one of its members, and the other way
    await giveDocument('c', held('mira', 'tam'), `c:${X}`, recipients, noKeys, me);
    expect(steps).toEqual(['document:selected:rekey:mira', 'document_text:selected:rekey:mira']);
    steps.length = 0;
    await giveDocument('c', held('mira'), `p:${P}`, recipients, noKeys, me);
    expect(steps).toEqual(['document_text:selected:rekey:mira:tam', 'document:selected:rekey:mira:tam']);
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

  it('never saves or gives what the page can’t read, and deletes the outside last', async () => {
    const sealed = only(assembleDocuments({ outsides: [outside('a', 'ta')], insides: [], secrets: [] }, [seal('ta')], new Map()));
    await expect(saveDocument(input({ previous: sealed }), recipients, writer(true))).rejects.toThrow('document-not-open');
    await expect(giveDocument('c', sealed, 'gm', recipients, {} as DocumentWriter['keys'], {} as DocumentWriter['identity'])).rejects.toThrow('document-not-open');
    expect(steps).toEqual([]);
    await deleteDocument('c', stored(null));
    expect(steps).toEqual(['delete:ta', 'delete:a']);
  });
});
