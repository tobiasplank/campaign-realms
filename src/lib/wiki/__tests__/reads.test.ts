import { describe, expect, it } from 'vitest';
import type { ContentRecord } from '../../campaignContent/wire';
import type { OpenWikiComment } from '../comments';
import { docText, type WikiDoc } from '../doc';
import { newWikiPayload } from '../entry';
import { characterReach, knowledgeOf } from '../knowledge';
import { newWikiEntries } from '../reads';
import { splitWikiDoc } from '../secrets';
import type { OpenWikiFragment, OpenWikiItem } from '../store';

const ME = 'user-me';
const DM = 'user-dm';
const ENTRY = '01a24300-0000-7000-8000-0000000000e1';
const PARTY = '01a24300-0000-7000-8000-0000000000a1';
const BRAM = '01a24300-0000-7000-8000-0000000000c1';
const MIRA = '01a24300-0000-7000-8000-0000000000c2';
const F1 = '01a24300-0000-7000-8000-000000000001';
const F2 = '01a24300-0000-7000-8000-000000000002';

const record = (id: string, updatedAt: string, author = DM) => ({ id, updatedAt, createdAt: updatedAt, author: { id: author, name: author, signingKeys: null } }) as unknown as ContentRecord;

function entry(doc: WikiDoc, updatedAt = '2026-12-10T10:00:00Z', audience?: string): OpenWikiItem {
  const split = splitWikiDoc(doc, () => F2);
  const stored = { ...newWikiPayload(ENTRY, 'Edda'), doc: split.main, ...(audience ? { audience } : {}) };
  const fragments: OpenWikiFragment[] = split.fragments.map((fragment) => ({
    id: fragment.id,
    payload: { v: 1, entryId: ENTRY, ...fragment },
    handle: {} as OpenWikiFragment['handle'],
    record: record(fragment.id, updatedAt),
  }));
  return { id: ENTRY, code: 'x', visibility: 'party', payload: { ...stored, doc }, updatedAt, handle: {} as OpenWikiItem['handle'], record: record(ENTRY, updatedAt), stored, fragments, moved: [] };
}

const secretDoc = (audience: string): WikiDoc => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Public. ' }, { type: 'text', text: 'Secret.', marks: [{ type: 'secret', attrs: { fid: F1, audience, veil: 'hidden' } }] }] }],
});

describe('new for the reader', () => {
  it('marks unread entries and entries changed by others after reading', () => {
    const item = entry(secretDoc(`p:${PARTY}`));
    expect(newWikiEntries([item], [], new Map(), ME)).toEqual(new Set([ENTRY]));
    expect(newWikiEntries([item], [], new Map([[ENTRY, '2026-12-10T11:00:00Z']]), ME)).toEqual(new Set());
    expect(newWikiEntries([item], [], new Map([[ENTRY, '2026-12-10T09:00:00Z']]), ME)).toEqual(new Set([ENTRY]));
  });

  it('ignores own changes and counts comments of others', () => {
    const item = entry(secretDoc(`p:${PARTY}`));
    const read = new Map([[ENTRY, '2026-12-10T11:00:00Z']]);
    const comment = (author: string) => ({ id: 'c', payload: { v: 1, entryId: ENTRY, text: 'Hi', audience: 'all' }, handle: {}, record: record('c', '2026-12-10T12:00:00Z', author) }) as unknown as OpenWikiComment;
    expect(newWikiEntries([item], [comment(ME)], read, ME)).toEqual(new Set());
    expect(newWikiEntries([item], [comment(DM)], read, ME)).toEqual(new Set([ENTRY]));
  });
});

describe('knowledge of one character', () => {
  const memberships = [{ partyId: PARTY, characterId: BRAM, status: 'active' as const }];

  it('keeps passages shared with the character or its parties', () => {
    const item = entry(secretDoc(`p:${PARTY}`));
    expect(docText(knowledgeOf([item], characterReach(BRAM, memberships))[0].payload.doc)).toBe('Public. Secret.');
    expect(docText(knowledgeOf([item], characterReach(MIRA, memberships))[0].payload.doc)).toBe('Public.');
  });

  it('drops entries whose audience leaves the character out', () => {
    const item = entry({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }] }, undefined, `c:${MIRA}`);
    expect(knowledgeOf([item], characterReach(BRAM, memberships))).toEqual([]);
    expect(knowledgeOf([item], characterReach(MIRA, memberships))).toHaveLength(1);
  });
});
