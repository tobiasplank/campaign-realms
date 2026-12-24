/**
 * Asset pipeline utilities for CampaignRealms.
 * Provides helper functions for transforming and validating asset proxy URLs.
 */

export const ALLOWED_ASSET_BUCKETS = [
  'campaign-thumbnails',
  'character-avatars',
  'campaign-assets-secure',
  'campaign-maps',
] as const;

export type AllowedAssetBucket = (typeof ALLOWED_ASSET_BUCKETS)[number];

export function isAllowedAssetBucket(bucket: string): bucket is AllowedAssetBucket {
  return (ALLOWED_ASSET_BUCKETS as readonly string[]).includes(bucket);
}

/** Locked picture files of maps (plan 09, phase 2); the bucket decides that they count against the campaign's map storage */
export const MAP_BUCKET = 'campaign-maps' satisfies AllowedAssetBucket;

/** SRD images (phase I1): written only by the admin route, read by every signed-in user */
export const SRD_IMAGE_BUCKET = 'srd-images';

/** Profile pictures of users: written only by /api/user/avatar, read by every signed-in user */
export const USER_AVATAR_BUCKET = 'user-avatars';

/** Proxy URL prefix of a user's own profile pictures */
export const userAvatarPrefix = (userId: string) => `/api/assets/${USER_AVATAR_BUCKET}/${userId}/`;

/** Screenshots of the release notes: written only by the admin route, read by every signed-in user */
export const RELEASE_IMAGE_BUCKET = 'release-images';

/** Buckets the asset proxy serves: the upload buckets, SRD images, profile pictures and release note screenshots */
export function isReadableAssetBucket(bucket: string): boolean {
  return isAllowedAssetBucket(bucket) || bucket === SRD_IMAGE_BUCKET || bucket === USER_AVATAR_BUCKET || bucket === RELEASE_IMAGE_BUCKET;
}

/** Proxy URL of an SRD image */
export const srdImageUrl = (path: string) => `/api/assets/${SRD_IMAGE_BUCKET}/${path}`;

/**
 * Normalizes an asset path or URL into an authenticated asset proxy URL (/api/assets/[bucket]/[path]).
 * - Already proxied URLs (/api/assets/...) are returned unchanged.
 * - Legacy public or authenticated Supabase storage URLs are converted to proxy URLs.
 * - Raw bucket paths (e.g. campaign-thumbnails/user/file.webp) are converted.
 * - Data URLs and external URLs are preserved as-is.
 */
export function toAssetProxyUrl(urlOrPath: string | null | undefined): string | null {
  if (!urlOrPath) return null;
  const trimmed = urlOrPath.trim();
  if (!trimmed) return null;

  // 1. Data URLs and blob URLs remain untouched
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return trimmed;
  }

  // 2. Already an internal asset proxy URL
  if (trimmed.startsWith('/api/assets/')) {
    return trimmed;
  }

  // 3. Match Supabase Storage URLs (e.g. https://<project>.supabase.co/storage/v1/object/(public|authenticated|sign)/<bucket>/<path>)
  const supabasePattern = /storage\/v1\/object\/(?:public|authenticated|sign)\/([^/]+)\/(.+)$/;
  const match = trimmed.match(supabasePattern);
  if (match) {
    const bucket = match[1];
    const objectPath = match[2];
    if (isAllowedAssetBucket(bucket)) {
      return `/api/assets/${bucket}/${objectPath}`;
    }
  }

  // 4. Match raw bucket relative paths (e.g. campaign-thumbnails/uuid/timestamp.webp)
  for (const bucket of ALLOWED_ASSET_BUCKETS) {
    if (trimmed.startsWith(`${bucket}/`)) {
      const subPath = trimmed.slice(bucket.length + 1);
      return `/api/assets/${bucket}/${subPath}`;
    }
  }

  // 5. Default fallback: if it's an external URL (http/https), return as-is
  return trimmed;
}

/**
 * Parses a proxy URL into bucket and path components if valid.
 */
export function parseAssetProxyUrl(url: string): { bucket: AllowedAssetBucket; path: string } | null {
  if (!url || !url.startsWith('/api/assets/')) return null;
  const parts = url.slice('/api/assets/'.length).split('/');
  const bucket = parts[0];
  const path = parts.slice(1).join('/');

  if (isAllowedAssetBucket(bucket) && path.length > 0) {
    return { bucket, path };
  }
  return null;
}
