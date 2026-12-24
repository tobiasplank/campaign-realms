import { describe, expect, it } from 'vitest';
import { emptyState } from '../state';
import { encounterNote, parseEncounterNote, reportWithNote, spentNotes, withTitle } from '../note';
import { parseEncounterReport, REPORT_NOTE_MAX } from '../report';
import { buildReport } from '../reportState';

const ID = '01a00000-0000-7000-8000-0000000000e1';

describe('title and note of an open fight (FB-5)', () => {
  it('stores only what differs from the start', () => {
    expect(encounterNote(ID, 'Ford', { title: ' Ford ', note: '' })).toBeNull();
    expect(encounterNote(ID, 'Ford', { title: '', note: ' ' })).toBeNull();
    expect(encounterNote(ID, 'Ford', { title: 'Bridge', note: '' })).toEqual({ v: 1, encounterId: ID, title: 'Bridge' });
    expect(encounterNote(ID, 'Ford', { title: 'Ford', note: 'Next week' })).toEqual({ v: 1, encounterId: ID, note: 'Next week' });
  });

  it('parses strictly', () => {
    const note = { v: 1, encounterId: ID, title: 'Bridge', note: 'Next week' };
    expect(parseEncounterNote(note)).toEqual(note);
    expect(parseEncounterNote({ v: 1, encounterId: ID })).toEqual({ v: 1, encounterId: ID });
    for (const bad of [{ ...note, v: 2 }, { ...note, encounterId: 'x' }, { ...note, title: '' }, { ...note, note: 'x'.repeat(REPORT_NOTE_MAX + 1) }, { ...note, secret: true }, null]) expect(parseEncounterNote(bad)).toBeNull();
  });

  it('goes into the report, with the first title beside it', () => {
    const report = buildReport({ ...emptyState(), title: 'Ford', ended: true });
    expect(reportWithNote(report, undefined)).toBe(report);
    const noted = reportWithNote(report, { v: 1, encounterId: ID, title: 'Bridge', note: 'It broke' });
    expect(noted).toMatchObject({ title: 'Bridge', note: 'It broke', edited: { title: 'Ford' } });
    expect(parseEncounterReport(noted)).toEqual(noted);
    expect(reportWithNote(report, { v: 1, encounterId: ID, note: 'It broke' })).not.toHaveProperty('edited');
    expect(withTitle({ title: 'Ford' }, { title: 'Bridge' })).toEqual({ title: 'Bridge' });
    expect(withTitle({ title: 'Ford' }, undefined)).toEqual({ title: 'Ford' });
  });

  it('is removed only once the report has it', () => {
    const open = new Set(['paused']);
    expect(spentNotes(['paused', 'reported', 'waiting'], { open, reported: new Set(['reported', 'paused']), keepsReports: true })).toEqual(['reported']);
    expect(spentNotes(['paused', 'waiting'], { open, reported: new Set(), keepsReports: false })).toEqual(['waiting']);
  });
});
