import { describe, expect, it } from 'vitest';
import { ART, AUTH_SCENES, BANNER_PRESETS, artSrcSet, artUrl, bannerPresetOf } from '../art';

describe('default artwork', () => {
  it('has a built image for every scene, banner and empty list in use', () => {
    for (const id of [...AUTH_SCENES, ...BANNER_PRESETS, 'leer-kampagnen', 'leer-charaktere', 'leer-encounter', 'leer-quests', 'leer-codex', 'leer-journal'] as const) {
      expect(ART[id]).toBeDefined();
    }
  });

  it('recognises only the stable URL of a preset banner', () => {
    expect(bannerPresetOf(artUrl('banner-wald'))).toBe('banner-wald');
    expect(bannerPresetOf('/art/banner-wald-640.webp')).toBeNull();
    expect(bannerPresetOf('/art/leer-quests.webp')).toBeNull();
    expect(bannerPresetOf('/art/banner-nirgends.webp')).toBeNull();
    expect(bannerPresetOf('https://example.test/art/banner-wald.webp')).toBeNull();
    expect(bannerPresetOf('/api/assets/campaign-thumbnails/x.webp')).toBeNull();
    expect(bannerPresetOf(null)).toBeNull();
  });

  it('lists every width, versioned', () => {
    const set = artSrcSet('banner-eis', 'avif');
    expect(set.split(', ')).toHaveLength(ART['banner-eis'].widths.length);
    expect(set).toContain(`/art/banner-eis-640.avif?v=${ART['banner-eis'].v} 640w`);
  });
});
