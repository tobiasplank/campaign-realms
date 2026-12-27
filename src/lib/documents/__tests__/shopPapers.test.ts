import { describe, expect, it } from 'vitest';
import type { WikiRecipients } from '../../wiki/store';
import type { OpenDocument } from '../index';
import { isUnheld, judgeShelf, returnOf, seenAnew, shelfLook, targetOf } from '../shopPapers';

const DOCUMENT = 'document';
const recipients = {
  characters: [{ characterId: 'mira', ownerId: 'user-1' }, { characterId: 'tam', ownerId: 'user-1' }, { characterId: 'ida', ownerId: 'user-2' }],
  memberships: [{ partyId: 'watch', characterId: 'mira', status: 'active' }, { partyId: 'watch', characterId: 'ida', status: 'active' }],
  publicKeys: [{ userId: 'user-1', publicKeys: {} }],
} as unknown as WikiRecipients;

const row = (users: string[]) => ({ visibility: users.length > 0 ? 'selected' : 'gm', grants: users.map((recipientId) => ({ recipientKind: 'user', recipientId })) });
const documentOf = ({ outside = [], inside = outside, seal = null, holder = null, state = 'open' }: { outside?: string[]; inside?: string[]; seal?: object | null; holder?: string | null; state?: string } = {}) =>
  ({
    id: DOCUMENT,
    payload: { kind: 'letter', cover: 'To Reeve', seal: 'red', textId: 'text' },
    record: row(outside),
    seal,
    place: holder ? { payload: { holder } } : null,
    inside: state === 'open' ? { state, row: { record: row(inside) } } : { state },
  }) as unknown as OpenDocument;
const look = { kind: 'letter' as const, cover: 'To Reeve', seal: 'red' as const, sealed: true as const };
const paper = { id: 'paper', documentId: DOCUMENT, look, price: 5 };
const judge = (document: OpenDocument | null, known = [DOCUMENT]) => judgeShelf(paper, { documents: document ? [document] : [], known: new Set(known) }).state;

describe('a paper on the shelf', () => {
  it('has whole wax as long as nobody broke its seal', () => {
    expect(shelfLook(documentOf())).toEqual(look);
    expect(shelfLook(documentOf({ seal: { brokenAt: null } }))).toEqual(look);
    expect(shelfLook(documentOf({ seal: { brokenAt: '2026-12-26' } }))).toEqual({ kind: 'letter', cover: 'To Reeve', seal: 'red' });
  });

  it('can be handed over only while nobody holds a part of it and it looks the same', () => {
    expect(judge(documentOf())).toBe('ready');
    expect(judge(documentOf({ outside: ['user-1'] }))).toBe('gone');
    expect(judge(documentOf({ inside: ['user-1'] }))).toBe('gone');
    expect(judge(documentOf({ seal: { brokenAt: '2026-12-26' } }))).toBe('changed');
    expect(isUnheld(documentOf({ inside: ['user-1'] }))).toBe(false);
  });

  it('tells a deleted document from one that can not be opened here', () => {
    expect(judge(null)).toBe('waiting');
    expect(judge(null, [])).toBe('gone');
    expect(judge(documentOf({ state: 'unreadable' }))).toBe('waiting');
  });

  it('gets another id once it looks different', () => {
    const now = seenAnew(paper, { ...look, cover: 'To the Baron' });
    expect(now).toMatchObject({ documentId: DOCUMENT, price: 5, look: { cover: 'To the Baron' } });
    expect(now.id).not.toBe(paper.id);
  });
});

describe('who gets a paper', () => {
  const document = documentOf() as Parameters<typeof targetOf>[0];
  it('is the player of a character or whoever of a party has a key', () => {
    expect(targetOf(document, 'c:mira', recipients)?.receivers.map(({ userId }) => userId)).toEqual(['user-1']);
    expect(targetOf(document, 'p:watch', recipients)?.receivers.map(({ userId }) => userId)).toEqual(['user-1']);
    expect(targetOf(document, 'c:ida', recipients)).toBeNull();
    expect(targetOf(document, 'c:gone', recipients)).toBeNull();
  });
});

describe('a sold paper that comes back', () => {
  const back = (document: OpenDocument) => returnOf(DOCUMENT, 'mira', { documents: [document], recipients }) !== null;
  it('has to be with its customer alone, with that character', () => {
    expect(back(documentOf({ outside: ['user-1'], holder: 'c:mira' }))).toBe(true);
    expect(back(documentOf({ outside: ['user-1'], holder: 'c:tam' }))).toBe(false);
    expect(back(documentOf({ outside: ['user-1'], holder: 'p:watch' }))).toBe(false);
    expect(back(documentOf({ outside: ['user-1', 'user-2'], holder: 'c:mira' }))).toBe(false);
    expect(back(documentOf({ outside: ['user-1'], inside: ['user-1', 'user-2'], holder: 'c:mira' }))).toBe(false);
    expect(back(documentOf())).toBe(false);
  });
});
