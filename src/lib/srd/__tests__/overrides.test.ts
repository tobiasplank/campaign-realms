/**
 * SRD overlay (phase I1): parsing stored overrides, merging them into SRD
 * entries and merging edited one-language mechanics into the full data.
 */
import { describe, expect, it } from 'vitest';
import { applySrdOverride, overrideChangesEntry, overriddenFacts, imageFormat, mergeEditedData, mergeLocalizedText, parseSrdImage, parseSrdOverride, srdImagePath, type SrdOverride } from '../overrides';

const PATH = 'monster/goblin-warrior/0198c3f0-1234-7abc-8def-0123456789ab.webp';
const row = (patch: Record<string, unknown> = {}) => ({
  kind: 'monster',
  slug: 'goblin-warrior',
  name: null,
  description: null,
  data: null,
  image: null,
  revision: 1,
  updated_at: '2026-12-14T10:00:00Z',
  ...patch,
});
const entry = {
  name: { en: 'Goblin Warrior', de: 'Goblin-Krieger' },
  description: { en: 'A small goblinoid.', de: '' },
  data: { size: 'small', actions: [{ name: { en: 'Scimitar', de: 'Krummsäbel' } }] },
};

describe('parseSrdImage', () => {
  it('accepts a stored image with crops and credit', () => {
    const image = parseSrdImage({ path: PATH, width: 800, height: 1000, crops: { avatar: { x: 0.1, y: 0.1, width: 0.5, height: 0.4 } }, credit: '  Jane Doe, CC BY 4.0 ' });
    expect(image).toEqual({ path: PATH, width: 800, height: 1000, crops: { avatar: { x: 0.1, y: 0.1, width: 0.5, height: 0.4 } }, credit: 'Jane Doe, CC BY 4.0' });
  });

  it('rejects unknown keys, foreign paths and odd sizes', () => {
    expect(parseSrdImage({ path: PATH, width: 800, height: 1000, url: 'x' })).toBeNull();
    expect(parseSrdImage({ path: '../secret.webp', width: 800, height: 1000 })).toBeNull();
    expect(parseSrdImage({ path: 'monster/goblin/x.png', width: 800, height: 1000 })).toBeNull();
    expect(parseSrdImage({ path: PATH, width: 0, height: 1000 })).toBeNull();
    expect(parseSrdImage({ path: PATH, width: 800, height: 1000, credit: 'x'.repeat(201) })).toBeNull();
  });

  it('builds paths it accepts', () => {
    expect(parseSrdImage({ path: srdImagePath('item', 'scimitar', '0198c3f0-1234-7abc-8def-0123456789ab', 'jpg'), width: 1, height: 1 })).not.toBeNull();
  });
});

describe('parseSrdOverride', () => {
  it('reads a row with partial texts', () => {
    const override = parseSrdOverride(row({ name: { de: 'Goblinkrieger' }, image: { path: PATH, width: 10, height: 10 } }));
    expect(override?.name).toEqual({ de: 'Goblinkrieger' });
    expect(override?.image?.path).toBe(PATH);
  });

  it('drops malformed rows', () => {
    expect(parseSrdOverride(row({ kind: 'npc' }))).toBeNull();
    expect(parseSrdOverride(row({ slug: 'Not A Slug' }))).toBeNull();
    expect(parseSrdOverride(row({ name: { de: 5 } }))).toBeNull();
    expect(parseSrdOverride(row({ data: [1, 2] }))).toBeNull();
    expect(parseSrdOverride(row({ image: { path: 'x' } }))).toBeNull();
    expect(parseSrdOverride(row({ revision: 0 }))).toBeNull();
    expect(parseSrdOverride(row({ updated_at: 5 }))).toBeNull();
    expect(parseSrdOverride({ kind: 'monster', slug: 'goblin-warrior', revision: 1, updated_at: '' })).toBeNull();
    expect(parseSrdOverride('row')).toBeNull();
  });
});

describe('applySrdOverride', () => {
  const override = (patch: Partial<SrdOverride>): SrdOverride => ({ kind: 'monster', slug: 'goblin-warrior', name: null, description: null, data: null, image: null, revision: 1, updatedAt: '', ...patch });

  it('leaves entries without an override untouched', () => {
    expect(applySrdOverride(entry, undefined)).toEqual({ ...entry, modified: false, image: null });
  });

  it('replaces only the languages the override holds and marks the change', () => {
    const result = applySrdOverride(entry, override({ name: { de: 'Goblinkrieger' } }));
    expect(result.name).toEqual({ en: 'Goblin Warrior', de: 'Goblinkrieger' });
    expect(result.modified).toBe(true);
  });

  it('does not mark an image-only override as changed', () => {
    const image = { path: PATH, width: 10, height: 10 };
    const result = applySrdOverride(entry, override({ image }));
    expect(result.modified).toBe(false);
    expect(result.image).toEqual(image);
  });

  it('replaces the mechanics', () => {
    const data = { size: 'medium' };
    expect(applySrdOverride(entry, override({ data })).data).toEqual(data);
  });
});

describe('mergeLocalizedText', () => {
  it('ignores empty override strings', () => {
    expect(mergeLocalizedText({ en: 'A', de: 'B' }, { de: '  ' })).toEqual({ en: 'A', de: 'B' });
  });
});

describe('mergeEditedData', () => {
  it('keeps the other languages of edited strings', () => {
    const edited = { size: 'medium', actions: [{ name: { de: 'Säbel' } }, { name: { de: 'Neu' } }] };
    expect(mergeEditedData(entry.data, edited)).toEqual({ size: 'medium', actions: [{ name: { en: 'Scimitar', de: 'Säbel' } }, { name: { de: 'Neu' } }] });
  });

  it('drops keys the edited data no longer has', () => {
    expect(mergeEditedData({ a: 1, b: 2 }, { a: 3 })).toEqual({ a: 3 });
  });
});

describe('imageFormat', () => {
  const bytes = (...values: number[]) => new Uint8Array(values);
  const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));

  it('recognizes WebP and JPEG by their content', () => {
    expect(imageFormat(bytes(...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP')))).toBe('webp');
    expect(imageFormat(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('jpg');
  });

  it('rejects anything else', () => {
    expect(imageFormat(bytes(0x89, 0x50, 0x4e, 0x47))).toBeNull();
    expect(imageFormat(bytes(...ascii('<svg onload=x>')))).toBeNull();
    expect(imageFormat(bytes())).toBeNull();
  });
});

describe('override facts in lists (audit WP-07)', () => {
  it('takes level, school and challenge rating from the override data', () => {
    expect(overriddenFacts({ level: 3, school: 'evocation' }, { level: 4, school: 'abjuration' })).toEqual({ level: 4, school: 'abjuration' });
    expect(overriddenFacts({ challengeRating: 1 }, { challengeRating: 0.5 })).toEqual({ challengeRating: 0.5 });
    expect(overriddenFacts({ level: 3 }, null)).toEqual({ level: 3 });
    expect(overriddenFacts({ level: 3 }, { level: 'x' })).toEqual({ level: 3 });
  });

  it('marks an entry as changed only when texts or data are overridden', () => {
    expect(overrideChangesEntry(undefined)).toBe(false);
    expect(overrideChangesEntry(parseSrdOverride(row({ image: { path: PATH, width: 10, height: 10 } }))!)).toBe(false);
    expect(overrideChangesEntry(parseSrdOverride(row({ name: { en: 'Goblin Captain' } }))!)).toBe(true);
  });
});
