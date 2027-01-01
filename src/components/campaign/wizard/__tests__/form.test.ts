import { describe, expect, it } from 'vitest';
import { artUrl, bannerPresetOf } from '../../../../lib/art';
import { draftBanner, parseDraft, toInitialData, toPayload } from '../form';

const defaults = toInitialData('de');

describe('the draft of a new campaign', () => {
  it('comes back as it was written', () => {
    const data = { ...defaults, title: 'Grey Harbour', description: 'A light went out.', languages: ['de', 'en'], thumbnail: { url: '/art/banner-coast.webp', crops: {} }, spellsAfterRest: true, supplies: { ammunition: false, food: true } };
    expect(parseDraft(JSON.stringify(data), defaults)).toEqual(data);
  });

  it('is nothing without readable text', () => {
    for (const raw of [null, '', 'no json', '[]', '7']) expect(parseDraft(raw, defaults)).toBeNull();
  });

  it('falls back part by part', () => {
    const draft = parseDraft(JSON.stringify({ title: 'Kept', languages: [1], rules: { unknown: true }, units: 'cubits', approval: 'never', spellsAfterRest: 'yes', supplies: { ammunition: false }, thumbnail: 'x' }), defaults);
    expect(draft).toEqual({ ...defaults, title: 'Kept' });
  });
});

describe('what is sent', () => {
  it('trims the words and sends no crop without a picture', () => {
    const payload = toPayload({ ...defaults, title: '  Grey Harbour ', description: '  ', thumbnail: { url: '', crops: {} } });
    expect(payload.title).toBe('Grey Harbour');
    expect(payload.description).toBeNull();
    expect(payload.thumbnail_url).toBeNull();
    expect(payload.thumbnail_crops).toEqual({});
  });
});

describe('draftBanner', () => {
  it('keeps the banner of a draft that is taken up again', () => {
    expect(draftBanner(JSON.stringify({ title: 'Kept', given: 'banner-coast' }), () => 0)).toBe('banner-coast');
  });

  it('chooses a new one where none is kept', () => {
    for (const raw of [null, 'no json', '[]', '{}', '{"given":"banner-nowhere"}']) expect(bannerPresetOf(artUrl(draftBanner(raw, () => 0.99)))).not.toBeNull();
  });
});
