/**
 * Asset pipeline: compression presets, target dimensions, byte formatting,
 * the asset proxy URL helpers and the upload texts (moved from
 * scripts/verify-asset-pipeline.mjs, audit fix plan WP-22, F-A10-9).
 */
import { describe, expect, it } from 'vitest';
import { de } from '../../../i18n/de';
import { en } from '../../../i18n/en';
import {
  ALLOWED_ASSET_BUCKETS,
  isAllowedAssetBucket,
  parseAssetProxyUrl,
  toAssetProxyUrl,
} from '../../assets';
import { formatBytes } from '../../storage/quota';
import {
  calculateTargetDimensions,
  CAMPAIGN_THUMBNAIL_PRESET,
  CHARACTER_AVATAR_PRESET,
  MAP_HIGH_RES_PRESET,
  PREVIEW_THUMBNAIL_PRESET,
} from '../compressor';

describe('compression presets', () => {
  it('keep their sizes, quality and format', () => {
    expect(CAMPAIGN_THUMBNAIL_PRESET).toMatchObject({ maxWidth: 1280, maxHeight: 720, quality: 0.82, targetFormat: 'image/webp' });
    expect(CHARACTER_AVATAR_PRESET).toMatchObject({ maxWidth: 512, maxHeight: 512, quality: 0.82 });
    expect(MAP_HIGH_RES_PRESET).toMatchObject({ maxWidth: 2560, maxHeight: 1440 });
    expect(PREVIEW_THUMBNAIL_PRESET).toMatchObject({ maxWidth: 400, maxHeight: 225, quality: 0.8 });
  });
});

describe('calculateTargetDimensions', () => {
  it('never upscales', () => {
    expect(calculateTargetDimensions(800, 600, 1280, 720)).toEqual({ width: 800, height: 600 });
  });

  it('keeps the aspect ratio while fitting the bounds', () => {
    expect(calculateTargetDimensions(3840, 2160, 1280, 720)).toEqual({ width: 1280, height: 720 });
    expect(calculateTargetDimensions(2000, 1500, 1280, 720)).toEqual({ width: 960, height: 720 });
    expect(calculateTargetDimensions(2048, 2048, 512, 512)).toEqual({ width: 512, height: 512 });
    expect(calculateTargetDimensions(1920, 1080, 400, 225)).toEqual({ width: 400, height: 225 });
  });
});

describe('formatBytes', () => {
  it('uses binary steps', () => {
    expect(formatBytes(0, 'en')).toBe('0 B');
    expect(formatBytes(512, 'en')).toBe('512 B');
    expect(formatBytes(1024, 'en')).toBe('1 KB');
    expect(formatBytes(350 * 1024, 'en')).toBe('350 KB');
    expect(formatBytes(1048576, 'en')).toBe('1 MB');
  });
});

describe('upload texts', () => {
  it('are translated in every language', () => {
    for (const dict of [en, de]) {
      for (const value of Object.values(dict.imageUpload)) {
        const texts = typeof value === 'string' ? [value] : Object.values(value);
        for (const text of texts) expect(text.length).toBeGreaterThan(3);
      }
      expect(dict.imageUpload.formats).toContain('{width}');
    }
  });
});

describe('asset proxy helpers', () => {
  it('allow only the known buckets', () => {
    for (const bucket of ['campaign-thumbnails', 'character-avatars', 'campaign-assets-secure']) {
      expect(ALLOWED_ASSET_BUCKETS).toContain(bucket);
      expect(isAllowedAssetBucket(bucket)).toBe(true);
    }
    expect(isAllowedAssetBucket('malicious-bucket')).toBe(false);
    expect(isAllowedAssetBucket('__proto__')).toBe(false);
  });

  it('turn storage paths and URLs into proxy URLs', () => {
    expect(toAssetProxyUrl(null)).toBeNull();
    expect(toAssetProxyUrl('')).toBeNull();
    expect(toAssetProxyUrl('   ')).toBeNull();
    expect(toAssetProxyUrl('/api/assets/campaign-thumbnails/user1/cover.webp')).toBe('/api/assets/campaign-thumbnails/user1/cover.webp');
    expect(toAssetProxyUrl('https://xyzcompany.supabase.co/storage/v1/object/public/campaign-thumbnails/u-1234/test-hero.webp'))
      .toBe('/api/assets/campaign-thumbnails/u-1234/test-hero.webp');
    expect(toAssetProxyUrl('https://xyzcompany.supabase.co/storage/v1/object/authenticated/character-avatars/u-5678/portrait.webp'))
      .toBe('/api/assets/character-avatars/u-5678/portrait.webp');
    expect(toAssetProxyUrl('campaign-thumbnails/u-1234/test-hero.webp')).toBe('/api/assets/campaign-thumbnails/u-1234/test-hero.webp');
  });

  it('leave external and data URLs alone', () => {
    expect(toAssetProxyUrl('https://images.example.test/photo-12345')).toBe('https://images.example.test/photo-12345');
    expect(toAssetProxyUrl('data:image/webp;base64,UklGRhoAAABXRUJQVlA4')).toBe('data:image/webp;base64,UklGRhoAAABXRUJQVlA4');
  });

  it('parse only proxy URLs of allowed buckets', () => {
    expect(parseAssetProxyUrl('/api/assets/campaign-thumbnails/user1/img.webp')).toEqual({ bucket: 'campaign-thumbnails', path: 'user1/img.webp' });
    expect(parseAssetProxyUrl('/api/assets/invalid-bucket/path.webp')).toBeNull();
    expect(parseAssetProxyUrl('/dashboard')).toBeNull();
  });
});
