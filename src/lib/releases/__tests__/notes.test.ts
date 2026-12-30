/**
 * Release notes (plans 20261219_plan_ui_feedback_round.md, phase 7, and
 * 20261221_plan_next_stage/01_versioning.md, phase 3): parsers, seen rules,
 * dialog order, and every shipped note file.
 */
import { describe, expect, it } from 'vitest';
import { INVALID_RELEASE_FILES, noteIdOf, ONLINE_NOTES, RELEASE_PROPOSALS } from '../catalog';
import {
  DETAILS_MAX,
  DIALOG_SLIDES_MAX,
  imageFor,
  imagePathsOf,
  markSeen,
  newNoteId,
  noteOf,
  parseNoteContent,
  parseOnlineNote,
  publishedNotes,
  readerSees,
  readSeenReleases,
  releaseDialog,
  SEEN_MAX,
  unseenNotes,
  type ReleaseNote,
} from '../notes';
import { parseWire } from '../../api/wire';
import { releaseDialogWire } from '../dialogWire';

const text = (en: string, de = `${en} (de)`) => ({ en, de });
const raw = (overrides: Record<string, unknown> = {}) => ({
  version: '0.31.0-alpha',
  audience: 'all',
  highlight: false,
  area: 'quests',
  title: text('Quests'),
  points: [text('One')],
  art: 'banner-forest',
  ...overrides,
});
const withImage = (image: unknown, more: Record<string, unknown> = { alt: text('A map') }) => {
  const { art: _art, ...rest } = raw();
  return { ...rest, image, ...more };
};
const UPLOAD = '/api/assets/release-images/20261222-a/0193.webp';

const note = (id: string, options: Partial<Pick<ReleaseNote, 'audience' | 'highlight'>> & { slides?: number } = {}): ReleaseNote => ({
  id,
  version: null,
  area: 'quests',
  audience: options.audience ?? 'all',
  highlight: options.highlight ?? false,
  slides: Array.from({ length: options.slides ?? 1 }, (_, i) => ({ title: text(`${id} ${i}`), points: [text('point')] })),
});

describe('parseNoteContent', () => {
  it('accepts a note with a painting and one with screenshots', () => {
    expect(parseNoteContent(raw())).toMatchObject({ art: 'banner-forest', version: '0.31.0-alpha' });
    expect(parseNoteContent(withImage({ de: UPLOAD, en: '/releases/20261222-a/shot-en.webp' }))?.image?.de).toBe(UPLOAD);
    expect(parseNoteContent(raw({ version: undefined }))?.version).toBeNull();
  });

  it('rejects unknown keys and values, gaps and texts that are too long', () => {
    for (const wrong of [
      { extra: 1 },
      { audience: 'admin' },
      { highlight: 'yes' },
      { area: 'realtime' },
      { version: '1' },
      { title: { en: 'Only English' } },
      { title: text('') },
      { title: text('x'.repeat(81)) },
      { points: [] },
      { points: [text('')] },
      { points: [text('x'.repeat(141))] },
      { points: Array.from({ length: 5 }, () => text('x')) },
      { art: 'no-such-art' },
      { art: undefined },
    ]) {
      expect(parseNoteContent(raw(wrong)), JSON.stringify(wrong)).toBeNull();
    }
  });

  it('takes an explanation in both languages, or none', () => {
    expect(parseNoteContent(raw())).not.toHaveProperty('details');
    expect(parseNoteContent(raw({ details: text('First.\n\nSecond.') }))?.details?.en).toBe('First.\n\nSecond.');
    expect(parseNoteContent(raw({ details: { en: 'Only English', de: '' } }))).toBeNull();
    expect(parseNoteContent(raw({ details: { en: 'Only English', de: '' } }), { draft: true })?.details?.de).toBe('');
    expect(parseNoteContent(raw({ details: text('x'.repeat(DETAILS_MAX + 1)) }))).toBeNull();
    expect(parseNoteContent(raw({ details: 'text' }), { draft: true })).toBeNull();
  });

  it('rejects pictures from elsewhere, without a description, or beside a painting', () => {
    expect(parseNoteContent(withImage({ en: 'https://example.test/shot.webp' }))).toBeNull();
    expect(parseNoteContent(withImage({ en: '/releases/../secret.webp' }))).toBeNull();
    expect(parseNoteContent(withImage({ en: '/api/assets/campaign-covers/a/b.webp' }))).toBeNull();
    expect(parseNoteContent(withImage({}))).toBeNull();
    expect(parseNoteContent(withImage({ en: UPLOAD }, {}))).toBeNull();
    expect(parseNoteContent(raw({ image: { en: UPLOAD }, alt: text('A map') }))).toBeNull();
    expect(parseNoteContent(raw({ alt: text('No picture') }))).toBeNull();
  });

  it('lets a draft have gaps, but nothing unknown', () => {
    const { art: _art, ...empty } = raw({ title: text('', ''), points: [text('', '')] });
    expect(parseNoteContent(empty)).toBeNull();
    expect(parseNoteContent(empty, { draft: true })).toMatchObject({ title: { en: '', de: '' } });
    expect(parseNoteContent({ ...empty, points: [] }, { draft: true })?.points).toEqual([]);
    expect(parseNoteContent({ ...empty, extra: 1 }, { draft: true })).toBeNull();
    expect(parseNoteContent({ ...empty, title: text('x'.repeat(81)) }, { draft: true })).toBeNull();
  });
});

describe('notes from before the admin console', () => {
  const online = (slide: Record<string, unknown> = {}) => ({ audience: 'all', highlight: false, area: 'quests', slides: [{ title: text('Old'), body: text('Long'), ...slide }] });

  it('keep their longer text', () => {
    expect(parseOnlineNote('20261220-one', online({ art: 'banner-forest' }), '0.30.0-alpha')).toMatchObject({ version: '0.30.0-alpha', slides: [{ points: [], art: 'banner-forest' }] });
    expect(parseOnlineNote('2026-12-20-one', online(), '0.30.0-alpha')).toBeNull();
    expect(parseOnlineNote('20261220-one', online({ color: 'red' }), '0.30.0-alpha')).toBeNull();
    expect(parseOnlineNote('20261220-one', { ...online(), slides: [] }, '0.30.0-alpha')).toBeNull();
  });

  it('give way to a published note with the same id', () => {
    const content = parseNoteContent(raw());
    const published = content ? [noteOf('20261220-b', content)] : [];
    const shown = publishedNotes([note('20261220-a'), note('20261220-b')], published);
    expect(shown.map(({ id, version }) => [id, version])).toEqual([['20261220-b', '0.31.0-alpha'], ['20261220-a', null]]);
  });
});

describe('ids and pictures', () => {
  it('build a free id from the day and the title', () => {
    expect(newNoteId('Schöne Quests, am Brett!', '2026-12-22', [])).toBe('20261222-schone-quests-am-brett');
    expect(newNoteId('Quests', '2026-12-22', ['20261222-quests', '20261222-quests-2'])).toBe('20261222-quests-3');
    expect(newNoteId('...', '2026-12-22', [])).toBeNull();
  });

  it('show the other language when a screenshot is missing and name only uploaded files', () => {
    expect(imageFor({ de: UPLOAD }, 'en')).toBe(UPLOAD);
    expect(imageFor(undefined, 'en')).toBeUndefined();
    expect(imagePathsOf({ image: { de: UPLOAD, en: '/releases/20261222-a/shot.webp' } })).toEqual(['20261222-a/0193.webp']);
  });
});

describe('seen notes', () => {
  const catalog = [note('20261201-old'), note('20261210-middle'), note('20261220-new')];

  it('reads only valid ids from the metadata', () => {
    expect(readSeenReleases({ releases: { seen: ['20261201-old', 5, 'bad id'] } })).toEqual(['20261201-old']);
    expect(readSeenReleases({ releases: 'x' })).toEqual([]);
    expect(readSeenReleases(null)).toEqual([]);
  });

  it('waits with unseen notes since the account was created, newest first', () => {
    expect(unseenNotes(catalog, [], '2026-11-01T10:00:00Z').map((n) => n.id)).toEqual(['20261220-new', '20261210-middle', '20261201-old']);
    expect(unseenNotes(catalog, ['20261220-new'], '2026-11-01T10:00:00Z').map((n) => n.id)).toEqual(['20261210-middle', '20261201-old']);
    // A new account doesn't get the history before it
    expect(unseenNotes(catalog, [], '2026-12-10T23:00:00Z').map((n) => n.id)).toEqual(['20261220-new', '20261210-middle']);
  });

  it('counts notes beyond the newest SEEN_MAX as seen', () => {
    const many = Array.from({ length: SEEN_MAX + 5 }, (_, i) => note(`2026${String(1000 + i).padStart(4, '0')}-n`));
    expect(unseenNotes(many, [], '2020-01-01T00:00:00Z')).toHaveLength(SEEN_MAX);
  });

  it('keeps only ids of the newest notes when marking', () => {
    expect(markSeen(catalog, ['20261201-old', '20991231-gone'], ['20261220-new'])).toEqual(['20261220-new', '20261201-old']);
  });
});

describe('readerSees', () => {
  it('shows DM notes to DM roles and player notes to players and members without a DM role', () => {
    expect(readerSees(note('20261220-a', { audience: 'dm' }), { dm: true, player: false })).toBe(true);
    expect(readerSees(note('20261220-a', { audience: 'dm' }), { dm: false, player: true })).toBe(false);
    expect(readerSees(note('20261220-a', { audience: 'player' }), { dm: true, player: false })).toBe(false);
    expect(readerSees(note('20261220-a', { audience: 'player' }), { dm: false, player: false })).toBe(true);
    expect(readerSees(note('20261220-a', { audience: 'player' }), { dm: true, player: true })).toBe(true);
  });
});

describe('releaseDialog', () => {
  it('puts highlights first and keeps notes that no longer fit whole for the list', () => {
    const notes = [note('20261201-a', { slides: 2 }), note('20261210-b', { highlight: true, slides: 3 }), note('20261220-c', { slides: 2 })];
    const dialog = releaseDialog(notes, 'de');
    expect(dialog.slides.map((s) => s.noteId)).toEqual(['20261210-b', '20261210-b', '20261210-b', '20261220-c', '20261220-c']);
    expect(dialog.slides.length).toBeLessThanOrEqual(DIALOG_SLIDES_MAX);
    expect(dialog.slides[0].title).toBe('20261210-b 0 (de)');
    expect(dialog.more.map((s) => [s.noteId, s.area, s.title])).toEqual([['20261201-a', 'quests', '20261201-a 0 (de)'], ['20261201-a', 'quests', '20261201-a 1 (de)']]);
    // The browser reads what the server answers, and nothing else
    const answer = JSON.parse(JSON.stringify({ success: true, ...dialog, unseen: [] }));
    expect(parseWire(releaseDialogWire, answer)).toMatchObject(dialog);
    expect(parseWire(releaseDialogWire, { ...answer, more: ['20261201-a'] })).toBeNull();
    expect(parseWire(releaseDialogWire, { ...answer, more: [{ ...answer.more[0], area: 'nowhere' }] })).toBeNull();
    expect(parseWire(releaseDialogWire, { ...answer, more: [{ ...answer.more[0], version: 'soon' }] })).toBeNull();
    expect(parseWire(releaseDialogWire, { ...answer, more: [{ ...answer.more[0], extra: 1 }] })).toBeNull();
  });
});

describe('shipped note files', () => {
  it('all parse', () => {
    expect(INVALID_RELEASE_FILES).toEqual([]);
    expect(ONLINE_NOTES.size).toBeGreaterThan(0);
  });

  it('bring the screenshots they name', () => {
    const files = Object.keys(import.meta.glob('/public/releases/*/*')).map((path) => path.replace('/public', ''));
    const named = [...RELEASE_PROPOSALS.values()].flatMap(({ image }) => Object.values(image ?? {}));
    expect(named.filter((path) => !files.includes(path))).toEqual([]);
  });

  it('turns a file path into its id', () => {
    expect(noteIdOf('../../data/releases/20261220-quest-boards.json')).toBe('20261220-quest-boards');
  });
});
