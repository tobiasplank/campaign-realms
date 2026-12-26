/** What a DM page checks before the papers of a trade change hands */
import { describe, expect, it } from 'vitest';
import type { PaperLook } from '../../campaign/tradePapers';
import type { OpenDocument } from '../index';
import { judgePaper } from '../tradeSteps';
import { tradable } from '../view';

const record = (users: string[], visibility = 'selected') => ({ visibility, grants: [{ recipientKind: 'campaign_gm', recipientId: 'camp' }, ...users.map((recipientId) => ({ recipientKind: 'user', recipientId }))] });
const document = (outside: string[], inside: string[] | 'sealed' | 'unreadable' = outside, holder: string | null = null) =>
  ({
    id: 'doc',
    record: record(outside, outside.length ? 'selected' : 'gm'),
    payload: { kind: 'letter', cover: 'To Reeve', seal: 'blue', textId: 'text' },
    seal: { textId: 'text', sealedAt: '', brokenAt: null, brokenBy: null },
    inside: typeof inside === 'string' ? { state: inside } : { state: 'open', row: { record: record(inside) } },
    place: holder ? { payload: { holder } } : null,
  }) as unknown as OpenDocument;
const look: PaperLook = { kind: 'letter', cover: 'To Reeve', seal: 'blue', sealed: true };
const paper = { documentId: 'doc', look, gone: false };

describe('papers of a trade', () => {
  it('go when they are still what both sides saw', () => {
    expect(judgePaper(paper, document(['u1']), 'u1')).toBe('ready');
  });

  it('stop the trade when they are gone, changed, shared or with somebody else', () => {
    for (const change of [{ gone: true }, { documentId: null }, { look: null }, ...[{ cover: 'To Reeves' }, { kind: 'note' as const }, { seal: 'red' as const }, { seal: undefined }, { sealed: undefined }].map((other) => ({ look: { ...look, ...other } }))]) expect(judgePaper({ ...paper, ...change }, document(['u1']), 'u1')).toBe('missing');
    for (const held of [document([]), document(['u2']), document(['u1', 'u2']), document(['u1'], ['u1', 'u2'])]) expect(judgePaper(paper, held, 'u1')).toBe('missing');
  });

  it('stop the trade when the seal was broken on the table', () => {
    const broken = { ...document(['u1']), seal: { textId: 'text', sealedAt: '', brokenAt: '2026-12-26T19:00:00Z', brokenBy: 'u1' } };
    expect(judgePaper(paper, broken, 'u1')).toBe('missing');
  });

  it('wait while this page cannot read them', () => {
    expect(judgePaper(paper, null, 'u1')).toBe('waiting');
    expect(judgePaper(paper, document(['u1'], 'unreadable'), 'u1')).toBe('waiting');
    expect(judgePaper(paper, document(['u1']), undefined)).toBe('waiting');
  });

  it('are only those a character carries and its player holds alone', () => {
    const people = { characters: [{ characterId: 'mira', ownerId: 'u1' }, { characterId: 'nuri', ownerId: 'u1' }], memberships: [{ partyId: 'foxes', characterId: 'mira', status: 'active' as const }] };
    const [own, sealed] = [document(['u1']), document(['u1'], 'sealed')];
    // In the chest of a party its player is alone in, with another character, shared, unreadable
    const others = [document(['u1'], ['u1'], 'p:foxes'), document(['u1'], ['u1'], 'c:nuri'), document(['u1', 'u2']), document(['u1'], ['u1', 'u2']), document(['u1'], 'unreadable'), document([])];
    expect(tradable([own, ...others, sealed], 'mira', people as Parameters<typeof tradable>[2], 'u1')).toEqual([own, sealed]);
  });
});
