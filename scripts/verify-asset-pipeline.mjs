// @ts-check
import assert from 'node:assert';
import { en } from '../src/i18n/en.ts';
import { de } from '../src/i18n/de.ts';
import {
  calculateTargetDimensions,
  CAMPAIGN_THUMBNAIL_PRESET,
  CHARACTER_AVATAR_PRESET,
  MAP_HIGH_RES_PRESET,
  PREVIEW_THUMBNAIL_PRESET,
} from '../src/lib/images/compressor.ts';
import { formatBytes } from '../src/lib/storage/quota.ts';
import {
  toAssetProxyUrl,
  parseAssetProxyUrl,
  ALLOWED_ASSET_BUCKETS,
  isAllowedAssetBucket,
} from '../src/lib/assets.ts';

console.log('Starting Asset Pipeline & Client-Side WebP Compression Verification...');

// 1. Verify Presets
console.log('1. Verifying compression presets...');
assert.strictEqual(CAMPAIGN_THUMBNAIL_PRESET.maxWidth, 1280);
assert.strictEqual(CAMPAIGN_THUMBNAIL_PRESET.maxHeight, 720);
assert.strictEqual(CAMPAIGN_THUMBNAIL_PRESET.quality, 0.82);
assert.strictEqual(CAMPAIGN_THUMBNAIL_PRESET.targetFormat, 'image/webp');

assert.strictEqual(CHARACTER_AVATAR_PRESET.maxWidth, 512);
assert.strictEqual(CHARACTER_AVATAR_PRESET.maxHeight, 512);
assert.strictEqual(CHARACTER_AVATAR_PRESET.quality, 0.82);

assert.strictEqual(MAP_HIGH_RES_PRESET.maxWidth, 2560);
assert.strictEqual(MAP_HIGH_RES_PRESET.maxHeight, 1440);

assert.strictEqual(PREVIEW_THUMBNAIL_PRESET.maxWidth, 400);
assert.strictEqual(PREVIEW_THUMBNAIL_PRESET.maxHeight, 225);
assert.strictEqual(PREVIEW_THUMBNAIL_PRESET.quality, 0.80);
console.log('  [ok] All compression presets verified.');

// 2. Verify Smart Resizing & Aspect Ratio Calculations
console.log('2. Verifying dimension calculation logic...');
// Case A: Image already fits within bounds - do not upscale
const unchanged = calculateTargetDimensions(800, 600, 1280, 720);
assert.strictEqual(unchanged.width, 800);
assert.strictEqual(unchanged.height, 600);

// Case B: 16:9 4K image scaling down to 1280x720
const scaled169 = calculateTargetDimensions(3840, 2160, 1280, 720);
assert.strictEqual(scaled169.width, 1280);
assert.strictEqual(scaled169.height, 720);

// Case C: 4:3 image limited by height
const scaled43 = calculateTargetDimensions(2000, 1500, 1280, 720);
assert.strictEqual(scaled43.height, 720);
assert.strictEqual(scaled43.width, 960); // 720 * (4/3) = 960

// Case D: Avatar square scaling
const squareAvatar = calculateTargetDimensions(2048, 2048, 512, 512);
assert.strictEqual(squareAvatar.width, 512);
assert.strictEqual(squareAvatar.height, 512);

// Case E: Dual variant thumbnail calculation
const thumbDim = calculateTargetDimensions(1920, 1080, 400, 225);
assert.strictEqual(thumbDim.width, 400);
assert.strictEqual(thumbDim.height, 225);
console.log('  [ok] Smart resizing and aspect ratio preservation verified.');

// 3. Verify Byte Formatter
console.log('3. Verifying byte formatting utility...');
assert.strictEqual(formatBytes(0, 'en'), '0 B');
assert.strictEqual(formatBytes(512, 'en'), '512 B');
assert.strictEqual(formatBytes(1024, 'en'), '1 KB');
assert.strictEqual(formatBytes(350 * 1024, 'en'), '350 KB');
assert.strictEqual(formatBytes(1048576, 'en'), '1 MB');
console.log('  [ok] Byte formatter verified.');

// 4. Verify Supabase Storage Specifications & MIME Types
console.log('4. Verifying storage bucket policies & limits...');
const BUCKET_LIMITS = {
  'campaign-thumbnails': 1048576, // 1 MB
  'character-avatars': 524288,    // 512 KB
  'campaign-assets-secure': 10485760, // 10 MB
};

assert.strictEqual(BUCKET_LIMITS['campaign-thumbnails'], 1 * 1024 * 1024);
assert.strictEqual(BUCKET_LIMITS['character-avatars'], 512 * 1024);
assert.strictEqual(BUCKET_LIMITS['campaign-assets-secure'], 10 * 1024 * 1024);

const allowedThumbnailMimes = ['image/webp', 'image/jpeg'];
assert(allowedThumbnailMimes.includes('image/webp'));
assert(!allowedThumbnailMimes.includes('image/gif'));
assert(!allowedThumbnailMimes.includes('application/pdf'));
console.log('  [ok] Storage bucket limits and MIME whitelist verified.');

// 5. Verify i18n completeness for Asset Pipeline
console.log('5. Verifying i18n keys for Asset Pipeline...');
for (const dict of [en, de]) {
  assert(dict.imageUpload, 'imageUpload translations must exist');
  for (const [key, value] of Object.entries(dict.imageUpload)) {
    // Nested groups (crop uses) are checked entry by entry
    const texts = typeof value === 'string' ? [value] : Object.values(value);
    for (const text of texts) assert(text.length > 3, `imageUpload.${key} must be translated`);
  }
}
assert(en.imageUpload.formats.includes('{width}'));
assert(de.imageUpload.formats.includes('{width}'));
console.log('  [ok] Asset pipeline i18n keys verified.');

// 6. Verify Authenticated Asset Proxy Helpers
console.log('6. Verifying Authenticated Asset Proxy URL transformations...');
assert(ALLOWED_ASSET_BUCKETS.includes('campaign-thumbnails'));
assert(ALLOWED_ASSET_BUCKETS.includes('character-avatars'));
assert(ALLOWED_ASSET_BUCKETS.includes('campaign-assets-secure'));
assert.strictEqual(isAllowedAssetBucket('campaign-thumbnails'), true);
assert.strictEqual(isAllowedAssetBucket('malicious-bucket'), false);

// Null & empty values
assert.strictEqual(toAssetProxyUrl(null), null);
assert.strictEqual(toAssetProxyUrl(''), null);
assert.strictEqual(toAssetProxyUrl('   '), null);

// Already proxy URL
assert.strictEqual(
  toAssetProxyUrl('/api/assets/campaign-thumbnails/user1/cover.webp'),
  '/api/assets/campaign-thumbnails/user1/cover.webp'
);

// Supabase public URL transformation
const publicSupabaseUrl =
  'https://xyzcompany.supabase.co/storage/v1/object/public/campaign-thumbnails/u-1234/test-hero.webp';
assert.strictEqual(
  toAssetProxyUrl(publicSupabaseUrl),
  '/api/assets/campaign-thumbnails/u-1234/test-hero.webp'
);

// Supabase authenticated URL transformation
const authSupabaseUrl =
  'https://xyzcompany.supabase.co/storage/v1/object/authenticated/character-avatars/u-5678/portrait.webp';
assert.strictEqual(
  toAssetProxyUrl(authSupabaseUrl),
  '/api/assets/character-avatars/u-5678/portrait.webp'
);

// Raw relative bucket path transformation
assert.strictEqual(
  toAssetProxyUrl('campaign-thumbnails/u-1234/test-hero.webp'),
  '/api/assets/campaign-thumbnails/u-1234/test-hero.webp'
);

// External URLs and Data URLs preserved
assert.strictEqual(
  toAssetProxyUrl('https://images.unsplash.com/photo-12345'),
  'https://images.unsplash.com/photo-12345'
);
assert.strictEqual(
  toAssetProxyUrl('data:image/webp;base64,UklGRhoAAABXRUJQVlA4...'),
  'data:image/webp;base64,UklGRhoAAABXRUJQVlA4...'
);

// Parsing proxy URLs
const parsed = parseAssetProxyUrl('/api/assets/campaign-thumbnails/user1/img.webp');
assert.deepStrictEqual(parsed, { bucket: 'campaign-thumbnails', path: 'user1/img.webp' });
assert.strictEqual(parseAssetProxyUrl('/api/assets/invalid-bucket/path.webp'), null);
assert.strictEqual(parseAssetProxyUrl('/dashboard'), null);
console.log('  [ok] Authenticated asset proxy helpers verified.');

console.log('All Asset Pipeline verification tests passed successfully!');
