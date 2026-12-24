import { describe, expect, it } from 'vitest';
import {
  authorChoices,
  matchesJournalQuery,
  parseCockpitNotes,
  parseJournalComment,
  parseJournalEntry,
  parseJournalPrivate,
  parseJournalSettings,
  parseJournalSettingsInput,
  withJournalSettings,
  type JournalEntryPayload,
} from '../entry';
import { derivePrivateJournalKey, openPrivateEntry, sealPrivateEntry } from '../privateCrypto';
import { bytesToBase64 } from '../../crypto/encoding';
import { parseContentPayload } from '../../campaignContent/registry';
import { JOURNAL_CONTENT } from '../kinds';

const SESSION = '01900000-0000-7000-8000-000000000001';
const CHARACTER = '01900000-0000-7000-8000-000000000002';
const USER = '01900000-0000-4000-8000-000000000003';
const CAMPAIGN = '01900000-0000-7000-8000-000000000004';
const ENTRY = '01900000-0000-7000-8000-000000000005';

const entry = (overrides: Partial<JournalEntryPayload> = {}): JournalEntryPayload => ({
  v: 1,
  type: 'entry',
  title: 'The bridge at dawn',
  text: 'We crossed the river.',
  author: { kind: 'player' },
  sessionId: null,
  inGameDate: '',
  assignedUserId: null,
  assignedCharacterId: null,
  ...overrides,
});

describe('journal payloads', () => {
  it('accepts valid entries and trims texts', () => {
    expect(parseJournalEntry({ ...entry(), title: '  Bridge  ' })?.title).toBe('Bridge');
    expect(parseJournalEntry(entry({ author: { kind: 'character', characterId: CHARACTER }, sessionId: SESSION }))).not.toBeNull();
    expect(parseJournalEntry({ ...entry(), ai: true })?.ai).toBe('generated');
    expect(parseJournalEntry(entry())).not.toHaveProperty('ai');
  });

  it('rejects unknown fields, missing titles and oversized texts', () => {
    expect(parseJournalEntry({ ...entry(), extra: true })).toBeNull();
    expect(parseJournalEntry({ ...entry(), ai: 1 })).toBeNull();
    expect(parseJournalEntry(entry({ title: '' }))).toBeNull();
    expect(parseJournalEntry(entry({ text: 'x'.repeat(20001) }))).toBeNull();
    expect(parseJournalEntry({ ...entry(), author: { kind: 'character', characterId: 'nope' } })).toBeNull();
  });

  it('requires a session for session reports', () => {
    expect(parseJournalEntry(entry({ type: 'session', title: '' }))).toBeNull();
    expect(parseJournalEntry(entry({ type: 'session', title: '', sessionId: SESSION }))).not.toBeNull();
  });

  it('parses comments, private entries and notes', () => {
    expect(parseJournalComment({ v: 1, entryId: ENTRY, text: ' Nice ' })?.text).toBe('Nice');
    expect(parseJournalComment({ v: 1, entryId: ENTRY, text: '   ' })).toBeNull();
    expect(parseJournalPrivate({ v: 1, title: '', text: 'secret', sessionId: null })).not.toBeNull();
    expect(parseJournalPrivate({ v: 1, title: '', text: '', sessionId: null })).toBeNull();
    expect(parseCockpitNotes({ v: 1, text: '' })).toEqual({ v: 1, text: '' });
  });

  it('is wired into the campaign content parser', () => {
    expect(parseContentPayload(JOURNAL_CONTENT, 'journal', entry()).ok).toBe(true);
    expect(parseContentPayload(JOURNAL_CONTENT, 'journal_comment', { v: 1, entryId: ENTRY, text: 'Hi' }).ok).toBe(true);
    expect(parseContentPayload(JOURNAL_CONTENT, 'journal', { v: 1 }).ok).toBe(false);
  });
});

describe('journal settings and helpers', () => {
  it('falls back to both for unknown author modes', () => {
    expect(parseJournalSettings(null).authors).toBe('both');
    expect(parseJournalSettings({ journal: { authors: 'character' } }).authors).toBe('character');
    expect(parseJournalSettings({ journal: { authors: 'dragon' } }).authors).toBe('both');
  });

  it('reads the wizard options strictly', () => {
    expect(parseJournalSettingsInput({ authors: 'player' })).toEqual({ authors: 'player' });
    expect(parseJournalSettingsInput({ authors: 'dragon' })).toBeNull();
    expect(parseJournalSettingsInput({ authors: 'both', extra: 1 })).toBeNull();
    expect(parseJournalSettingsInput('both')).toBeNull();
  });

  it('writes the options and keeps other settings', () => {
    const next = withJournalSettings({ units: 'metric', journal: { authors: 'both', other: 1 } }, { authors: 'character' });
    expect(next).toEqual({ units: 'metric', journal: { authors: 'character', other: 1 } });
    expect(withJournalSettings(null, { authors: 'player' })).toEqual({ journal: { authors: 'player' } });
  });

  it('offers authors by mode', () => {
    expect(authorChoices('player', [CHARACTER])).toEqual([{ kind: 'player' }]);
    expect(authorChoices('character', [CHARACTER])).toEqual([{ kind: 'character', characterId: CHARACTER }]);
    expect(authorChoices('character', [])).toEqual([{ kind: 'player' }]);
    expect(authorChoices('both', [CHARACTER])).toHaveLength(2);
  });

  it('searches title and text case-insensitively', () => {
    expect(matchesJournalQuery({ title: 'The Bridge', text: '' }, 'bridge')).toBe(true);
    expect(matchesJournalQuery({ title: '', text: 'River crossing' }, 'RIVER')).toBe(true);
    expect(matchesJournalQuery({ title: 'a', text: 'b' }, 'c')).toBe(false);
    expect(matchesJournalQuery({ title: 'a', text: 'b' }, '  ')).toBe(true);
  });
});

describe('private journal encryption', () => {
  const keys = (seed: number) => ({
    x25519PrivateKey: bytesToBase64(new Uint8Array(32).fill(seed)),
    mlkemSecretKey: bytesToBase64(new Uint8Array(2400).fill(seed)),
  });
  const ctx = { userId: USER, campaignId: CAMPAIGN, entryId: ENTRY, kind: 'entry', revision: 1 };

  it('round-trips and pads to a tier', async () => {
    const key = await derivePrivateJournalKey(keys(1), USER, CAMPAIGN);
    const sealed = await sealPrivateEntry(key, ctx, { v: 1, title: 't', text: 'x', sessionId: null });
    expect(atob(sealed.ciphertext).length).toBe(1024);
    expect(await openPrivateEntry(key, ctx, sealed)).toEqual({ v: 1, title: 't', text: 'x', sessionId: null });
  });

  it('fails for another user, campaign, entry, kind or revision', async () => {
    const key = await derivePrivateJournalKey(keys(1), USER, CAMPAIGN);
    const sealed = await sealPrivateEntry(key, ctx, { v: 1, text: 'x' });
    const other = await derivePrivateJournalKey(keys(2), USER, CAMPAIGN);
    const otherCampaign = await derivePrivateJournalKey(keys(1), USER, ENTRY);
    await expect(openPrivateEntry(other, ctx, sealed)).rejects.toThrow();
    await expect(openPrivateEntry(otherCampaign, ctx, sealed)).rejects.toThrow();
    await expect(openPrivateEntry(key, { ...ctx, revision: 2 }, sealed)).rejects.toThrow();
    await expect(openPrivateEntry(key, { ...ctx, kind: 'notes' }, sealed)).rejects.toThrow();
    await expect(openPrivateEntry(key, { ...ctx, entryId: SESSION }, sealed)).rejects.toThrow();
  });
});
