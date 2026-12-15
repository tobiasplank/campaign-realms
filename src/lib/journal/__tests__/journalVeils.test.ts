import { describe, expect, it } from 'vitest';
import { parseJournalEntry, type JournalEntryPayload } from '../entry';
import { parseTextFragment, resolveVeils, veilToken } from '../../textFragments/fragment';
import { audiencePlan, type WikiRecipients } from '../../wiki/store';

const A = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const B = '01a240e4-26d7-79b3-b850-bfdd13a7bc1e';
const AUTHOR = '01a240e4-26d7-79b3-b850-bfdd13a7bc1f';
const KEYS = { x25519PublicKey: 'x', mlkemPublicKey: 'm' };

const entry = (extra: Partial<JournalEntryPayload> = {}): JournalEntryPayload => ({
  v: 1,
  type: 'entry',
  title: 'Night at the inn',
  text: `We slept. ${veilToken(A)}`,
  author: { kind: 'player' },
  sessionId: null,
  inGameDate: '',
  assignedUserId: null,
  assignedCharacterId: null,
  ...extra,
});

describe('journal secret passages (J3)', () => {
  it('keeps veil hints of an entry and rejects invalid ones', () => {
    expect(parseJournalEntry(entry({ veils: { [A]: 'A shadow' } }))?.veils).toEqual({ [A]: 'A shadow' });
    expect(parseJournalEntry(entry({ veils: {} }))?.veils).toBeUndefined();
    expect(parseJournalEntry({ ...entry(), veils: { nope: 'x' } })).toBeNull();
  });

  it('parses the extra readers of a passage', () => {
    expect(parseTextFragment({ v: 1, entryId: A, audience: 'gm', text: 'Hidden', also: [AUTHOR.toUpperCase()] })?.also).toEqual([AUTHOR]);
    expect(parseTextFragment({ v: 1, entryId: A, audience: 'gm', text: 'Hidden', also: [] })?.also).toBeUndefined();
    expect(parseTextFragment({ v: 1, entryId: A, audience: 'gm', text: 'Hidden', also: ['someone'] })).toBeNull();
  });

  it('gives the author a key for a DM-only passage', () => {
    const recipients: WikiRecipients = { characters: [], memberships: [], publicKeys: [{ userId: AUTHOR, publicKeys: KEYS }] };
    expect(audiencePlan('gm', recipients, null).visibility).toBe('gm');
    const plan = audiencePlan('gm', recipients, null, [AUTHOR]);
    expect(plan.visibility).toBe('selected');
    expect(plan.recipients.map((recipient) => recipient.userId)).toEqual([AUTHOR]);
  });

  it('resolves passages per reader for exports', () => {
    const text = `Before ${veilToken(A)} after ${veilToken(B)}`;
    expect(resolveVeils(text, new Map([[A, 'secret']]), { [B]: 'tip' }, 'Veiled')).toContain('secret');
    expect(resolveVeils(text, new Map(), { [B]: 'tip' }, 'Veiled')).not.toContain('secret');
  });

  it('marks opened passages when the export asks for it', () => {
    const text = `Before ${veilToken(A)} after ${veilToken(B)}`;
    expect(resolveVeils(text, new Map([[A, 'secret']]), { [B]: 'tip' }, 'Veiled', (passage) => `[Secret: ${passage}]`)).toBe('Before [Secret: secret] after [tip]');
  });
});
