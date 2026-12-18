import { describe, expect, it } from 'vitest';
import { appendBullet, bulletsOf, parseJournalPrivate, quickNoteBullet, quickNoteKey } from '../entry';

const SESSION = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';

describe('quick notes (phase N)', () => {
  it('goes to the running session, else to the day', () => {
    const now = new Date(2026, 11, 12, 15, 0);
    expect(quickNoteKey([{ id: SESSION, endedAt: null }], now)).toBe(`session:${SESSION}`);
    expect(quickNoteKey([{ id: SESSION, endedAt: '2026-12-11T20:00:00Z' }], now)).toBe('day:2026-12-12');
    expect(quickNoteKey([], new Date(2026, 0, 3))).toBe('day:2026-01-03');
  });

  it('writes notes as bullets and reads them back', () => {
    expect(quickNoteBullet('  two\nlines ')).toBe('- two lines');
    const text = appendBullet(appendBullet('', 'Goblin ambush'), 'Mira owes 5 gp');
    expect(text).toBe('- Goblin ambush\n- Mira owes 5 gp');
    expect(bulletsOf(`My own intro\n${text}`)).toEqual(['Goblin ambush', 'Mira owes 5 gp']);
  });

  it('keeps a valid marker and rejects others', () => {
    const base = { v: 1, title: 'Notes', text: '- a', sessionId: null };
    expect(parseJournalPrivate({ ...base, quick: 'day:2026-12-12' })?.quick).toBe('day:2026-12-12');
    expect(parseJournalPrivate({ ...base, ai: true })?.ai).toBe('generated');
    expect(parseJournalPrivate({ ...base, ai: null })).toBeNull();
    expect(parseJournalPrivate({ ...base, quick: `session:${SESSION}` })?.quick).toBe(`session:${SESSION}`);
    expect(parseJournalPrivate({ ...base, quick: 'anything' })).toBeNull();
    expect(parseJournalPrivate(base)?.quick).toBeUndefined();
  });
});
