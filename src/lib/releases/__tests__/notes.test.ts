/**
 * Release notes (phase 7): parser, seen rules, dialog order, and every
 * shipped note file.
 */
import { describe, expect, it } from 'vitest';
import { INVALID_RELEASE_FILES, RELEASE_NOTES, noteIdOf } from '../catalog';
import { DIALOG_SLIDES_MAX, SEEN_MAX, markSeen, parseReleaseNote, readSeenReleases, readerSees, releaseDialog, unseenNotes, type ReleaseNote } from '../notes';

const text = (en: string, de = `${en} (de)`) => ({ en, de });
const slide = (title: string) => ({ title: text(title), body: text(`${title} body`) });
const raw = (overrides: Record<string, unknown> = {}) => ({ audience: 'all', highlight: false, slides: [slide('One')], ...overrides });

const note = (id: string, options: Partial<Pick<ReleaseNote, 'audience' | 'highlight'>> & { slides?: number } = {}): ReleaseNote => ({
  id,
  audience: options.audience ?? 'all',
  highlight: options.highlight ?? false,
  slides: Array.from({ length: options.slides ?? 1 }, (_, i) => ({ title: text(`${id} ${i}`), body: text('body') })),
});

describe('parseReleaseNote', () => {
  it('accepts a note with art and one with a picture and its description', () => {
    expect(parseReleaseNote('20261220-one', raw({ slides: [{ ...slide('A'), art: 'banner-forest' }] }))?.slides[0].art).toBe('banner-forest');
    const withImage = parseReleaseNote('20261220-two', raw({ slides: [{ ...slide('B'), image: '/releases/20261220-two/shot.webp', alt: text('A map') }] }));
    expect(withImage?.slides[0]).toMatchObject({ image: '/releases/20261220-two/shot.webp', alt: { en: 'A map' } });
  });

  it('rejects bad ids, unknown keys, missing languages and wrong values', () => {
    expect(parseReleaseNote('2026-12-20-one', raw())).toBeNull();
    expect(parseReleaseNote('20261220-One', raw())).toBeNull();
    expect(parseReleaseNote('20261220-one', raw({ extra: 1 }))).toBeNull();
    expect(parseReleaseNote('20261220-one', raw({ audience: 'admin' }))).toBeNull();
    expect(parseReleaseNote('20261220-one', raw({ highlight: 'yes' }))).toBeNull();
    expect(parseReleaseNote('20261220-one', raw({ slides: [] }))).toBeNull();
    expect(parseReleaseNote('20261220-one', raw({ slides: Array.from({ length: 5 }, () => slide('X')) }))).toBeNull();
    expect(parseReleaseNote('20261220-one', raw({ slides: [{ title: { en: 'Only English' }, body: text('b') }] }))).toBeNull();
    expect(parseReleaseNote('20261220-one', raw({ slides: [{ ...slide('A'), color: 'red' }] }))).toBeNull();
    expect(parseReleaseNote('20261220-one', raw({ slides: [{ ...slide('A'), art: 'no-such-art' }] }))).toBeNull();
    expect(parseReleaseNote('20261220-one', raw({ slides: [{ title: text('x'.repeat(81)), body: text('b') }] }))).toBeNull();
  });

  it('rejects pictures from elsewhere, without a description, or beside art', () => {
    const image = (src: string, extra: Record<string, unknown> = { alt: text('A map') }) => raw({ slides: [{ ...slide('A'), image: src, ...extra }] });
    expect(parseReleaseNote('20261220-one', image('https://example.test/shot.webp'))).toBeNull();
    expect(parseReleaseNote('20261220-one', image('/releases/../secret.webp'))).toBeNull();
    expect(parseReleaseNote('20261220-one', image('/releases/one/shot.webp', {}))).toBeNull();
    expect(parseReleaseNote('20261220-one', image('/releases/one/shot.webp', { alt: text('A map'), art: 'banner-forest' }))).toBeNull();
    expect(parseReleaseNote('20261220-one', raw({ slides: [{ ...slide('A'), alt: text('No picture') }] }))).toBeNull();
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
  it('puts highlights first and lists notes that no longer fit by title', () => {
    const notes = [note('20261201-a', { slides: 2 }), note('20261210-b', { highlight: true, slides: 3 }), note('20261220-c', { slides: 2 })];
    const dialog = releaseDialog(notes, 'de');
    expect(dialog.slides.map((s) => s.noteId)).toEqual(['20261210-b', '20261210-b', '20261210-b', '20261220-c', '20261220-c']);
    expect(dialog.slides.length).toBeLessThanOrEqual(DIALOG_SLIDES_MAX);
    expect(dialog.slides[0].title).toBe('20261210-b 0 (de)');
    expect(dialog.more).toEqual(['20261201-a 0 (de)']);
  });
});

describe('shipped note files', () => {
  it('all parse', () => {
    expect(INVALID_RELEASE_FILES).toEqual([]);
    expect(RELEASE_NOTES.length).toBeGreaterThan(0);
  });

  it('turns a file path into its id', () => {
    expect(noteIdOf('../../data/releases/20261220-quest-boards.json')).toBe('20261220-quest-boards');
  });
});
