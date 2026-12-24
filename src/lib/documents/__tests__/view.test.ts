import { describe, expect, it } from 'vitest';
import { BUILT_IN_IDS, builtInDraft, copyDraft, draftOf, emptyDraft } from '../draft';
import { holdersOf, matchesSearch, parseSeen, plainPage, searchText, unreadIds } from '../view';
import type { OpenDocument } from '../index';
import { parseDocument, parseDocumentText } from '../document';
import { en } from '../../../i18n/en';
import { de } from '../../../i18n/de';

const VEIL = '01900000-0000-7000-8000-000000000001';
const LOST = '01900000-0000-7000-8000-000000000002';
const NEW = '01900000-0000-7000-8000-000000000003';
const ID = '01900000-0000-7000-8000-00000000000a';
const TEXT = '01900000-0000-7000-8000-00000000000b';

const open = (change: { pages?: string[]; users?: string[] } = {}): OpenDocument =>
  ({
    id: ID,
    payload: { v: 1, kind: 'letter', cover: 'For Mira', textId: TEXT },
    record: { visibility: change.users ? 'selected' : 'gm', grants: (change.users ?? []).map((id) => ({ recipientKind: 'user', recipientId: id })) },
    seal: null,
    secret: { payload: { v: 1, documentId: ID, notes: 'Written under duress', folder: 'Oakford', template: true } },
    inside: {
      state: 'open',
      row: { payload: { v: 1, documentId: ID, title: 'Dearest', pages: change.pages ?? [`Come @[veil:${VEIL}] now @[veil:${LOST}].`], veils: { [VEIL]: 'smudged', [LOST]: 'torn' }, puzzle: { plainFor: [ID] } } },
      fragments: [{ id: VEIL, payload: { audience: 'gm', text: 'to the lighthouse' } }],
    },
  }) as unknown as OpenDocument;

describe('drafts of documents', () => {
  it('takes over a stored document without its ids', () => {
    const draft = draftOf(open());
    expect(draft?.outside).toEqual({ kind: 'letter', cover: 'For Mira' });
    expect(draft?.secret).toEqual({ notes: 'Written under duress', folder: 'Oakford', template: true });
    expect(draft?.inside).not.toHaveProperty('documentId');
    expect(draftOf({ ...open(), inside: { state: 'sealed' } })).toBeNull();
  });

  it('gives the passages of a copy new ids and leaves out what the copier cannot read', () => {
    const copy = copyDraft(draftOf(open())!, () => NEW);
    expect(copy.inside.pages).toEqual([`Come @[veil:${NEW}] now .`]);
    expect(copy.inside.veils).toEqual({ [NEW]: 'smudged' });
    expect(copy.fragments).toEqual([{ id: NEW, audience: 'gm', text: 'to the lighthouse' }]);
    expect(copy.inside.puzzle).toEqual({ plainFor: [] });
    expect(copy.secret).not.toHaveProperty('template');
  });

  it('makes documents that can be stored from every ready-made template', () => {
    for (const dictionary of [en, de]) {
      for (const id of BUILT_IN_IDS) {
        const { outside, inside } = builtInDraft(id, dictionary.documents.builtIn[id]);
        expect(parseDocument({ ...outside, v: 1, textId: TEXT }), id).not.toBeNull();
        expect(parseDocumentText({ ...inside, v: 1, documentId: ID }), id).not.toBeNull();
      }
    }
    expect(builtInDraft('tavern', en.documents.builtIn.tavern).inside.lines?.[0]).toEqual({ text: '3 mugs of ale', amount: '12 CP' });
    expect(emptyDraft().inside.pages).toEqual(['']);
  });
});

describe('lists of documents', () => {
  const nameOf = (ref: string) => (ref === `world:${ID}` ? 'Oakford' : '');
  it('writes a page in plain words', () => {
    expect(plainPage(`At @[world:${ID}]: @[veil:${VEIL}]@[veil:${LOST}]`, new Map([[VEIL, `the @[world:${ID}] gate`]]), nameOf)).toBe('At Oakford: the Oakford gate');
  });

  it('finds title, passages, notes and kind, but nothing inside a sealed one', () => {
    const text = searchText(open(), 'Letter', nameOf);
    for (const query of ['dearest', 'LIGHTHOUSE come', 'duress', 'letter mira', '']) expect(matchesSearch(text, query)).toBe(true);
    expect(matchesSearch(text, 'dearest dragon')).toBe(false);
    expect(matchesSearch(searchText({ ...open(), secret: null, inside: { state: 'sealed' } }, 'Letter', nameOf), 'dearest')).toBe(false);
  });

  it('names a party when exactly its players hold the document', () => {
    const recipients = {
      characters: [{ characterId: 'mira', ownerId: 'u1' }, { characterId: 'bram', ownerId: 'u2' }, { characterId: 'tolin', ownerId: 'u3' }],
      memberships: [{ partyId: 'foxes', characterId: 'mira', status: 'active' }, { partyId: 'foxes', characterId: 'bram', status: 'active' }, { partyId: 'foxes', characterId: 'tolin', status: 'left' }],
    };
    expect(holdersOf(open({ users: ['u1', 'u2'] }), recipients)).toEqual({ parties: ['foxes'], characters: [] });
    expect(holdersOf(open({ users: ['u1', 'u3'] }), recipients)).toEqual({ parties: [], characters: ['mira', 'tolin'] });
    expect(holdersOf(open({ users: ['u1'] }), recipients)).toEqual({ parties: [], characters: ['mira'] });
    expect(holdersOf(open(), recipients)).toEqual({ parties: [], characters: [] });
  });

  it('counts documents this device has not opened', () => {
    expect(parseSeen('{"a":1}').size + parseSeen('nonsense').size + parseSeen(null).size).toBe(0);
    expect(unreadIds([{ id: 'a', kind: 'document' }, { id: 'b', kind: 'document' }, { id: 'c', kind: 'document_text' }], parseSeen('["a",3]'))).toEqual(['b']);
  });
});
