import { describe, expect, it } from 'vitest';
import { ART_CATALOG as SOURCE, ART_ORIGINS, ART_WORDS } from '../art/catalog.mjs';
import { ART_CATALOG, AUTH_SCENES, BANNER_PRESETS, artFor, artSrcSet, artUrl, bannerPresetOf, entryArt, fallbackBanner, isArtId, artThumbUrl, portraitArt, speciesPortraits } from '../art';

describe('default artwork', () => {
  it('names every slot once, in English words', () => {
    const ids = SOURCE.map(([id]) => id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[a-z]+(-[a-z0-9]+)*$/);
      for (const word of id.split('-').filter((part: string) => !/^\d+$/.test(part))) expect(ART_WORDS).toContain(word);
    }
    expect(Object.keys(ART_CATALOG)).toEqual(ids);
  });

  it('tells painted slots from empty ones', () => {
    expect(isArtId('empty-quests')).toBe(true);
    expect(isArtId('empty-quest')).toBe(false);
    expect(isArtId(42)).toBe(false);
    for (const id of AUTH_SCENES) expect(artFor(id)).not.toBeNull();
    for (const id of BANNER_PRESETS) expect(artFor(id)).not.toBeNull();
  });

  it('names the origin of every painted picture', () => {
    for (const id of Object.keys(ART_CATALOG)) {
      if (isArtId(id) && artFor(id)) expect(ART_ORIGINS.some((origin) => origin.ids.includes(id))).toBe(true);
    }
  });

  it('recognises only the stable URL of a painted preset banner', () => {
    for (const preset of BANNER_PRESETS) expect(bannerPresetOf(artUrl(preset))).toBe(preset);
    if (!artFor('banner-forest')) expect(bannerPresetOf(artUrl('banner-forest'))).toBeNull();
    expect(bannerPresetOf('/art/banner-forest-640.webp')).toBeNull();
    expect(bannerPresetOf('/art/empty-quests.webp')).toBeNull();
    expect(bannerPresetOf('https://example.test/art/banner-forest.webp')).toBeNull();
    expect(bannerPresetOf('/api/assets/campaign-thumbnails/x.webp')).toBeNull();
    expect(bannerPresetOf(null)).toBeNull();
  });

  it('gives a campaign without a cover the same painted banner every time', () => {
    const banner = fallbackBanner('y73hj5bsbn');
    expect(banner).toBe(fallbackBanner('y73hj5bsbn'));
    if (BANNER_PRESETS.length > 0) {
      expect(BANNER_PRESETS).toContain(banner);
      const seen = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].map((seed) => fallbackBanner(seed)));
      expect(seen.size).toBeGreaterThan(1);
    } else expect(banner).toBeNull();
  });

  it('lists every width of a painted picture, versioned, and nothing for an empty slot', () => {
    for (const id of AUTH_SCENES) {
      const image = artFor(id);
      if (!image) continue;
      const set = artSrcSet(id, 'avif');
      expect(set.split(', ')).toHaveLength(image.widths.length);
      expect(set).toContain(`/art/${id}-${image.widths[0]}.avif?v=${image.v} ${image.widths[0]}w`);
    }
    if (!artFor('event-victory')) expect(artSrcSet('event-victory', 'webp')).toBe('');
  });

  it('finds the picture of an SRD class, never of campaign content or another kind', () => {
    if (artFor('class-wizard')) expect(entryArt('class', 'srd:class:wizard')).toBe('class-wizard');
    expect(entryArt('class', 'srd:species:wizard')).toBeNull();
    expect(entryArt('species', 'srd:class:wizard')).toBeNull();
    expect(entryArt('class', 'srd:class:artificer')).toBeNull();
    expect(entryArt('class', 'campaign:0190f7a0-0000-7000-8000-000000000001@1')).toBeNull();
    expect(entryArt('class', 'wizard')).toBeNull();
    if (artFor('species-half-elf')) expect(entryArt('species', 'srd:species:srd51-half-elf')).toBe('species-half-elf');
  });

  it('offers the painted portraits of an SRD species', () => {
    const dwarf = speciesPortraits('srd:species:dwarf');
    for (const id of dwarf) expect(id).toMatch(/^species-dwarf(-[23])?$/);
    if (artFor('species-dwarf')) expect(dwarf[0]).toBe('species-dwarf');
    expect(speciesPortraits('srd:class:wizard')).toEqual([]);
    expect(speciesPortraits('campaign:0190f7a0-0000-7000-8000-000000000001@1')).toEqual([]);
    expect(portraitArt('class-wizard')).toBeNull();
    expect(portraitArt('species-unknown')).toBeNull();
    expect(portraitArt(undefined)).toBeNull();
    if (artFor('species-dwarf')) {
      expect(portraitArt('species-dwarf')).toBe('species-dwarf');
      expect(artThumbUrl('species-dwarf')).toMatch(/^\/art\/species-dwarf-256\.webp\?v=/);
    }
  });
});
