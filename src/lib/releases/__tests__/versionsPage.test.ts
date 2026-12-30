/** The versions page (plan 20261221_plan_next_stage/01_versioning.md, phase 3) */
import { describe, expect, it } from 'vitest';
import type { ReleaseNote } from '../notes';
import { noteSteps, placeInVersion, versionsPage } from '../versionsPage';
import type { HistoricVersion } from '../../versions/history';

const text = (value: string) => ({ en: value, de: value });
const note = (id: string, version: string | null, area: ReleaseNote['area'], highlight = false): ReleaseNote => ({ id, version, area, highlight, audience: 'all', slides: [{ title: text(id), points: [text('point')] }] });
const row = (minor: number, online: boolean, parts: HistoricVersion['parts'] = {}): HistoricVersion => ({
  version: { major: 0, minor, patch: 0, stage: 'alpha' },
  date: '2026-12-20',
  commit: '',
  online,
  title: text(`Step ${minor}`),
  parts,
  points: online ? [text(`Point ${minor}`)] : [],
  art: null,
});
const history = [row(1, false), row(29, true, { shops: { major: 0, minor: 1, patch: 0, stage: 'alpha' } }), row(30, true)];
const built = [
  { version: '0.30.1-alpha', date: '2026-12-22', notes: [] },
  { version: '0.31.0-alpha', date: '2026-12-23', notes: [] },
];
const notes = [note('c', null, 'quests'), note('b', '0.31.0-alpha', 'inventory', true), note('a', '0.30.0-alpha', 'quests')];

describe('versionsPage', () => {
  it('lists versions with notes, then the older states, newest first', () => {
    const page = versionsPage(notes, built, history, null);
    expect(page.blocks.map((block) => block.version)).toEqual(['0.31.0-alpha', '0.30.0-alpha', '0.29.0-alpha']);
    expect(page.blocks[0]).toMatchObject({ highlights: [{ id: 'b' }], others: [{ id: 'c' }], history: null });
    expect(page.blocks[2].history).toEqual({ points: [text('Point 29')], art: null, areas: ['shops'] });
    expect(page.beginnings).toHaveLength(1);
  });

  it('narrows to one area and still offers every area', () => {
    const page = versionsPage(notes, built, history, 'quests');
    expect(page.blocks.map((block) => [block.version, block.highlights.length + block.others.length])).toEqual([['0.31.0-alpha', 1], ['0.30.0-alpha', 1]]);
    expect(page.beginnings).toEqual([]);
    expect([...page.areas].sort()).toEqual(['inventory', 'quests', 'shops']);
  });

  it('steps through every note of the page, large cards first, in one language', () => {
    const more: ReleaseNote = { ...note('b', '0.31.0-alpha', 'inventory', true), slides: [{ title: { en: 'Two', de: 'Zwei' }, points: [], details: { en: 'How', de: 'Wie' } }, { title: text('More'), points: [] }] };
    const steps = noteSteps(versionsPage([notes[0], more, notes[2]], built, history, null).blocks, 'de');
    expect(steps.map((step) => [step.noteId, step.title, step.version])).toEqual([['b', 'Zwei', '0.31.0-alpha'], ['b', 'More', '0.31.0-alpha'], ['c', 'c', '0.31.0-alpha'], ['a', 'a', '0.30.0-alpha']]);
    expect(steps[0].details).toBe('Wie');
    expect(steps[1]).not.toHaveProperty('details');
    // The count is that of the version
    expect(steps.map((_, index) => placeInVersion(steps, index))).toEqual([{ n: 1, total: 3 }, { n: 2, total: 3 }, { n: 3, total: 3 }, { n: 1, total: 1 }]);
  });
});
