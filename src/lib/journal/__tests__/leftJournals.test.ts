import { describe, expect, it } from 'vitest';
import { leftJournalDocument } from '../left';
import { LEFT_JOURNAL_DAYS, daysLeft, readableUntil } from '../leftDays';
import { journalMarkdown } from '../export';
import type { OpenPrivateEntry } from '../store';

const entry = (id: string, title: string, text: string, createdAt: string): OpenPrivateEntry => ({
  id,
  revision: 1,
  payload: { v: 1, title, text, sessionId: null },
  createdAt,
  updatedAt: createdAt,
});

describe('left journals', () => {
  it('stays readable for 30 days after leaving', () => {
    expect(LEFT_JOURNAL_DAYS).toBe(30);
    expect(readableUntil('2026-12-01T10:00:00.000Z').toISOString()).toBe('2026-12-31T10:00:00.000Z');
  });

  it('counts the days left and never goes below zero', () => {
    const leftAt = '2026-12-01T10:00:00.000Z';
    expect(daysLeft(leftAt, new Date('2026-12-01T10:00:00.000Z'))).toBe(30);
    expect(daysLeft(leftAt, new Date('2026-12-30T12:00:00.000Z'))).toBe(1);
    expect(daysLeft(leftAt, new Date('2027-01-05T00:00:00.000Z'))).toBe(0);
  });

  it('exports entries oldest first with mentions replaced', () => {
    const doc = leftJournalDocument(
      [entry('b', 'Second', 'Met @[world:01a2] again', '2026-12-02T00:00:00.000Z'), entry('a', '', 'First note', '2026-12-01T00:00:00.000Z')],
      { title: 'Realm: Private journal', subtitle: 'Exported', heading: 'Private journal', untitled: 'Untitled', commentsHeading: 'Comments' },
      (text) => text.replace(/@\[[^\]]+\]/g, '@(ref)'),
    );
    expect(doc.sections[0].entries.map((item) => item.title)).toEqual(['', 'Second']);
    const markdown = journalMarkdown(doc, (iso) => iso.slice(0, 10));
    expect(markdown).toContain('### Untitled');
    expect(markdown).toContain('Met @(ref) again');
    expect(markdown.indexOf('First note')).toBeLessThan(markdown.indexOf('Met @(ref)'));
  });
});
