import { describe, expect, it } from 'vitest';
import { BUILT_IN_IDS, builtInDraft, copyDraft, draftOf, emptyDraft, fitDraft, textTooLong } from '../draft';
import { SEEN_MAX, parseSeen, rememberSeen, seenKey, unreadIds } from '../seen';
import { carriedDocuments, chestDocuments, holdersOf, matchesSearch, nameOfMember, plainPage, searchText } from '../view';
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

  it('finds no words for a player that must be deciphered', () => {
    expect(matchesSearch(searchText({ ...open(), secret: null }, 'Letter', nameOf), 'lighthouse')).toBe(false);
    expect(matchesSearch(searchText({ ...open(), secret: null }, 'Letter', nameOf), 'dearest')).toBe(true);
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
    const placed = (users: string[], holder: string | null) => ({ ...open({ users }), place: { payload: { v: 1, documentId: ID, holder, step: 'given', from: null } } }) as unknown as OpenDocument;
    const [MIRA, BRAM, FOXES] = ['mira', 'bram', 'foxes'];
    // What the last step says counts while it fits: a false claim changes nothing
    expect(holdersOf(placed(['u1'], `p:${FOXES}`), recipients)).toEqual({ parties: [FOXES], characters: [] });
    expect(holdersOf(placed(['u1'], `c:${BRAM}`), recipients)).toEqual({ parties: [], characters: [MIRA] });
    expect(holdersOf(placed(['u3'], `p:${FOXES}`), recipients)).toEqual({ parties: [], characters: ['tolin'] });
    const two = { ...recipients, characters: [...recipients.characters, { characterId: 'nuri', ownerId: 'u1' }] };
    expect(carriedDocuments([placed(['u1'], 'c:nuri')], MIRA, two)).toEqual([]);
    expect(carriedDocuments([open({ users: ['u1'] })], MIRA, two)).toHaveLength(1);
    expect(chestDocuments([placed(['u1'], `p:${FOXES}`), placed(['u1'], `c:${MIRA}`)], FOXES, recipients)).toHaveLength(1);
    // On a sheet: what its player holds, nothing from the storage; a player reads only their own
    const [stored, held, kept] = [open({ users: ['u1', 'u2'] }), open({ users: ['u1'] }), open()];
    expect(carriedDocuments([stored, held, kept], 'mira', recipients)).toEqual([held]);
    expect(carriedDocuments([held], 'bram', recipients)).toEqual([]);
    expect(carriedDocuments([held], 'mira', null)).toEqual([]);
    expect(carriedDocuments([held], 'mira', 'reader')).toEqual([held]);
  });

  it('counts documents this device has not opened', () => {
    expect(parseSeen('{"a":1}').size + parseSeen('nonsense').size + parseSeen(null).size).toBe(0);
    expect(unreadIds([{ id: 'a', kind: 'document' }, { id: 'b', kind: 'document' }, { id: 'c', kind: 'document_text' }], parseSeen('["a",3]'))).toEqual(['b']);
  });

  it('keeps what another tab has noted as opened since', () => {
    const stored = new Map<string, string>();
    const storage = { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) };
    rememberSeen(storage, 'camp', ['a']);
    // The other tab read the list before 'a' was in it
    expect([...rememberSeen(storage, 'camp', ['b'])]).toEqual(['a', 'b']);
    expect([...parseSeen(storage.getItem(seenKey('camp')))]).toEqual(['a', 'b']);
    expect([...rememberSeen(storage, 'camp', ['a'])]).toEqual(['a', 'b']);
    const many = rememberSeen(storage, 'camp', Array.from({ length: SEEN_MAX }, (_, index) => `n${index}`));
    expect(many.size).toBe(SEEN_MAX);
    expect(many.has('a')).toBe(false);
  });
});

describe('fitDraft', () => {
  const full = {
    ...emptyDraft('letter'),
    inside: {
      title: ' Bill ',
      pages: [`One @[veil:${VEIL}]`, '', 'Three', ' ', ''],
      sign: ' Bram ',
      signatures: [{ name: ' ', role: 'Buyer' }, { name: '', role: ' ' }],
      lines: [{ text: ' Beer ', amount: ' 4 cp ' }, { text: ' ', amount: '1 gp' }],
      sum: ' 4 cp ',
      veils: { [VEIL]: 'hint', [LOST]: 'gone' },
    },
    fragments: [
      { id: VEIL, audience: 'gm', text: 'secret' },
      { id: LOST, audience: 'gm', text: 'left out' },
    ],
  };
  const as = (kind: 'letter' | 'deed' | 'receipt' | 'picture') => fitDraft({ ...full, outside: { ...full.outside, kind } });

  it('stores only what stands on a paper of its kind', () => {
    expect(as('letter').inside).toEqual({ title: 'Bill', pages: [`One @[veil:${VEIL}]`, '', 'Three'], sign: 'Bram', veils: { [VEIL]: 'hint' } });
    expect(as('deed').inside).toMatchObject({ signatures: [{ name: '', role: 'Buyer' }] });
    expect(as('deed').inside).not.toHaveProperty('sign');
    expect(as('receipt').inside).toMatchObject({ lines: [{ text: 'Beer', amount: '4 cp' }], sum: '4 cp', sign: 'Bram' });
    expect(as('picture').inside.pages).toHaveLength(1);
  });

  it('drops passages whose place in the text is gone', () => {
    expect(as('letter').fragments.map((fragment) => fragment.id)).toEqual([VEIL]);
  });

  it('measures all pages together', () => {
    const pages = (count: number) => ({ ...full, inside: { ...full.inside, pages: Array.from({ length: count }, () => 'a'.repeat(8000)) } });
    expect(textTooLong(pages(5))).toBe(false);
    expect(textTooLong(pages(6))).toBe(true);
  });
});

describe('who broke a seal', () => {
  const of = (id: string, user: string, name = '') => ({ id, owner: { id: user, name } });
  const names = new Map([['a', 'Mira'], ['b', 'Bram'], ['c', 'Tam']]);
  it('is the only character of the account, never all of several', () => {
    const characters = [of('a', 'u1', 'Kim'), of('b', 'u1', 'Kim'), of('c', 'u2', 'Lou')];
    expect(nameOfMember('u2', characters, names, [])).toBe('Tam');
    expect(nameOfMember('u1', characters, names, [{ id: 'u1', name: 'Kim R.' }])).toBe('Kim R.');
    expect(nameOfMember('u1', characters, names, [])).toBe('Kim');
    expect(nameOfMember('gone', characters, names, [])).toBeNull();
  });
});
