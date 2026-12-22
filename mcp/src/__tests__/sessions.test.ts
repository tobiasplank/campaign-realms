import { describe, expect, it } from 'vitest';
import { pastSession, reportPayload, sessionLines } from '../tools/journal';
import type { OpenJournalEntry } from '../../../src/lib/journal/store';
import type { JournalEntryPayload } from '../../../src/lib/journal/entry';

const S1 = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const S2 = '01a240ba-49b1-7b35-aa51-8d1cce39a2ff';
const base: JournalEntryPayload = { v: 1, type: 'entry', title: 'Docks', text: 'We met Hanna.', author: { kind: 'player' }, sessionId: S1, inGameDate: '', assignedUserId: null, assignedCharacterId: null };
const entry = (id: string, payload: JournalEntryPayload) => ({ id, payload }) as unknown as OpenJournalEntry;

describe('session reports (plan MCP server, notes)', () => {
  it('lists sessions newest first with their report and entries', () => {
    const sessions = [
      { id: S1, startedAt: '2026-12-11T19:00:00.000Z', endedAt: '2026-12-11T23:00:00.000Z' },
      { id: S2, startedAt: '2026-12-15T19:00:00.000Z', endedAt: null },
    ];
    const party = [entry('e1', base), entry('r1', { ...base, type: 'session', title: '', text: 'Report' })];
    expect(sessionLines(sessions, party)).toBe(
      `- ${S2} 2026-12-15 19:00 to running (UTC), no report yet, 0 journal entries\n- ${S1} 2026-12-11 19:00 to 2026-12-11 23:00 (UTC), report r1, 1 journal entries`,
    );
    expect(sessionLines([], [])).toBe('No sessions were played yet.');
  });

  it('writes a new marked report or extends the stored one', () => {
    expect(reportPayload(null, S1, { title: '', text: 'The party reached the mill.', inGameDate: '3rd moon' })).toEqual({ v: 1, type: 'session', title: '', text: 'The party reached the mill.', author: { kind: 'player' }, sessionId: S1, inGameDate: '3rd moon', assignedUserId: null, assignedCharacterId: null, ai: 'generated' });
    const stored: JournalEntryPayload = { ...base, type: 'session', title: 'Night one', text: 'Start.' };
    // Extending a member's report marks it assisted; a report the assistant wrote stays generated
    expect(reportPayload(stored, S1, { title: 'Other', text: 'End.', inGameDate: '' })).toEqual({ ...stored, text: 'Start.\n\nEnd.', ai: 'assisted' });
    expect(reportPayload({ ...stored, ai: 'generated' }, S1, { title: '', text: 'End.', inGameDate: '' })?.ai).toBe('generated');
    expect(reportPayload({ ...stored, text: 'x'.repeat(20000) }, S1, { title: '', text: 'More.', inGameDate: '' })).toBeNull();
  });
});

describe('past sessions (plan 20261222_plan_assistant_gaps.md, step 6)', () => {
  const local = (value: string) => {
    const date = new Date(value);
    return [date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes()];
  };

  it('takes the local day, with times only when they are known', () => {
    const day = pastSession('2026-11-12', '', '');
    expect(local(day.startedAt)).toEqual([2026, 11, 12, 12, 0]);
    expect(day.endedAt).toBe(day.startedAt);
    const night = pastSession('2026-11-30', '19:30', '01:15');
    expect(local(night.startedAt)).toEqual([2026, 11, 30, 19, 30]);
    expect(local(night.endedAt)).toEqual([2026, 12, 1, 1, 15]);
    expect(() => pastSession('12.11.2026', '', '')).toThrow(/"date"/);
    expect(() => pastSession('2026-02-30', '', '')).toThrow(/calendar/);
    expect(() => pastSession('2026-11-12', '19:00', '')).toThrow(/both/);
    expect(() => pastSession('2026-11-12', '25:00', '26:00')).toThrow(/times/);
  });

  it('lists them by their day and takes a report without a text yet', () => {
    const times = pastSession('2026-11-12', '', '');
    const report = reportPayload(null, S1, { title: 'A dangerous journey', text: '', inGameDate: '' });
    expect(report).toMatchObject({ title: 'A dangerous journey', text: '' });
    if (!report) return;
    expect(sessionLines([{ id: S1, ...times }], [entry('r1', report)])).toBe(`- ${S1} 2026-11-12 (time not known), report r1 "A dangerous journey", 0 journal entries`);
    expect(reportPayload(report, S1, { title: '', text: 'They left at dawn.', inGameDate: '' })).toMatchObject({ title: 'A dangerous journey', text: 'They left at dawn.', ai: 'generated' });
  });
});
