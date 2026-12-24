import { beforeEach, describe, expect, it, vi } from 'vitest';

/** What is stored in which order: nobody may receive a text before its seal */
const { steps } = vi.hoisted(() => ({ steps: [] as string[] }));

vi.mock('../../campaignContent/client', () => ({
  saveCampaignContent: async (_kinds: unknown, input: { kind: string; visibility: string; rekey?: boolean }) => void steps.push(`${input.kind}:${input.visibility}${input.rekey ? ':rekey' : ''}`),
  deleteCampaignContent: async (_campaign: string, id: string) => void steps.push(`delete:${id}`),
  fetchCampaignContent: async () => [],
  fetchContentOutline: async () => [],
  openCampaignContent: async () => ({ ok: false }),
}));
vi.mock('../../campaignContent/library', () => ({ saveWithRetry: (work: () => Promise<unknown>) => work() }));
vi.mock('../../wiki/store', () => ({
  fetchWikiRecipients: async () => ({}),
  audiencePlan: (audience: string) => ({ visibility: audience === 'gm' ? 'gm' : 'selected', recipients: [], stale: true }),
}));
vi.mock('../../textFragments', () => ({
  loadFragments: async () => new Map(),
  deleteFragments: async () => undefined,
  saveFragments: async (...args: unknown[]) => void steps.push(`passages:${args[8] ?? 'audience'}`),
}));
vi.mock('../seals', () => ({
  fetchSeals: async () => [],
  sealDocument: async () => void steps.push('seal'),
  breakSeal: async () => void steps.push('break'),
  isWhole: (seal: { brokenAt: string | null } | null | undefined) => Boolean(seal && seal.brokenAt === null),
}));

import { assembleDocuments, deleteDocument, documentsWithPassages, giveDocument, saveDocument, type DocumentWriter, type OpenDocument, type OpenRow, type SaveDocumentInput } from '..';
import type { DocumentPayload, DocumentTextPayload } from '../document';
import type { DocumentSeal } from '../seals';

const row = <T,>(id: string, payload: T, change: Partial<OpenRow<T>['record']> = {}): OpenRow<T> => ({ id, payload, handle: {} as OpenRow<T>['handle'], record: { id, visibility: 'gm', createdAt: '2026-12-24T10:00:00Z', ...change } as OpenRow<T>['record'] });
const outside = (id: string, textId: string, change: Partial<DocumentPayload> = {}) => row<DocumentPayload>(id, { v: 1, kind: 'letter', cover: '', textId, ...change });
const inside = (id: string, documentId: string) => row<DocumentTextPayload>(id, { v: 1, documentId, title: 'To Mira', pages: ['Come at once.'] });
const seal = (textId: string, brokenAt: string | null = null): DocumentSeal => ({ textId, sealedAt: '2026-12-24T10:00:00Z', brokenAt, brokenBy: null });
const passage = (held: boolean) => ({ id: 'p', payload: { held: held ? true : undefined } }) as never;
const writer = (isDm: boolean): DocumentWriter => ({ isDm, keys: {} as DocumentWriter['keys'], identity: { userId: 'mira', publicKeys: {} } as DocumentWriter['identity'] });
const input = (change: Partial<SaveDocumentInput> = {}): SaveDocumentInput => ({ campaignId: 'c', outside: { kind: 'letter', cover: '' }, inside: { title: 'To Mira', pages: ['Come at once.'] }, secret: null, fragments: [], previous: null, ...change });
const only = (list: OpenDocument[]): OpenDocument => list[0];
const recipients = {} as Parameters<typeof giveDocument>[3];

beforeEach(() => {
  steps.length = 0;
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
    await saveDocument(input({ outside: { kind: 'letter', cover: '', seal: 'red' }, fragments: [{ id: 'p', audience: 'c:x', text: 'x' }], secret: { notes: 'Forged', folder: '' } }), recipients, writer(true));
    expect(steps).toEqual(['document_text:gm', 'seal', 'passages:gm', 'document_secret:gm', 'document:gm']);
  });

  it('keeps notes and passages out of what players write', async () => {
    await saveDocument(input({ secret: { notes: 'x', folder: '' }, fragments: [{ id: 'p', audience: 'gm', text: 'x' }] }), null, writer(false));
    expect(steps).toEqual(['document_text:selected', 'document:selected']);
  });

  it('opens the document when the wax is taken off, and seals again when it is back', async () => {
    await saveDocument(input({ previous: stored(seal('ta'), { seal: 'red' }) }), recipients, writer(true));
    expect(steps).toContain('break');
    steps.length = 0;
    await saveDocument(input({ outside: { kind: 'letter', cover: '', seal: 'red' }, previous: stored(seal('ta', '2026-12-24T11:00:00Z')) }), recipients, writer(true));
    expect(steps).toContain('seal');
    steps.length = 0;
    // Broken by a player: an ordinary save doesn't mend it
    await saveDocument(input({ outside: { kind: 'letter', cover: 'New', seal: 'red' }, previous: stored(seal('ta', '2026-12-24T11:00:00Z'), { seal: 'red' }) }), recipients, writer(true));
    expect(steps).not.toContain('seal');
  });

  it('gives the inside first and takes the outside back first', async () => {
    const document = stored(null, { seal: 'red' });
    await giveDocument('c', document, 'c:x', recipients, {} as DocumentWriter['keys'], {} as DocumentWriter['identity']);
    expect(steps).toEqual(['seal', 'document_text:selected:rekey', 'document:selected:rekey']);
    steps.length = 0;
    await giveDocument('c', stored(null), 'gm', recipients, {} as DocumentWriter['keys'], {} as DocumentWriter['identity']);
    expect(steps).toEqual(['document:gm:rekey', 'document_text:gm:rekey']);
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
