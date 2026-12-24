/**
 * Server-side media handling (plan section 8.5).
 *
 * Every file is reserved in `media_objects` before it is uploaded, so the
 * quota trigger can reject it; a failed upload releases the reservation.
 * Uploads and deletions run with the service role only; the browser can't
 * write to the buckets directly.
 */
import { type Locale, translate } from '../../i18n';
import { json } from '../http';
import type { createSupabaseServiceClient } from '../supabase';
import { isAllowedAssetBucket, type AllowedAssetBucket, type USER_AVATAR_BUCKET } from '../assets';
import { allPages } from '../api/paging';
import { isRateLimitError, parseQuotaError, type QuotaKind } from './quota';

export type ServiceClient = NonNullable<ReturnType<typeof createSupabaseServiceClient>>;

export interface MediaUpload {
  userId: string;
  bucket: AllowedAssetBucket | typeof USER_AVATAR_BUCKET;
  path: string;
  body: Uint8Array;
  contentType: string;
  /** Charged to this campaign (DM roles only); otherwise to the user */
  campaignId?: string | null;
}

export type MediaResult =
  | { ok: true }
  | { ok: false; reason: 'quota'; quota: QuotaKind }
  | { ok: false; reason: 'forbidden' | 'failed'; message: string };

export async function uploadMedia(service: ServiceClient, upload: MediaUpload): Promise<MediaResult> {
  const { error: reserveError } = await service.rpc('reserve_media', {
    p_user_id: upload.userId,
    p_bucket_id: upload.bucket,
    p_object_path: upload.path,
    p_byte_size: upload.body.byteLength,
    p_campaign_id: upload.campaignId ?? undefined,
  });
  if (reserveError) {
    const quota = parseQuotaError(reserveError);
    if (quota) return { ok: false, reason: 'quota', quota };
    if (reserveError.code === '42501') return { ok: false, reason: 'forbidden', message: reserveError.message };
    return { ok: false, reason: 'failed', message: reserveError.message };
  }

  const { error: uploadError } = await service.storage
    .from(upload.bucket)
    .upload(upload.path, upload.body, { contentType: upload.contentType, upsert: false });
  if (uploadError) {
    await service.rpc('release_media', { p_bucket_id: upload.bucket, p_object_path: upload.path });
    return { ok: false, reason: 'failed', message: uploadError.message };
  }

  await service.rpc('confirm_media', { p_bucket_id: upload.bucket, p_object_path: upload.path });
  return { ok: true };
}

/** Files one request to the storage service deletes; a campaign's maps can have thousands */
const DELETE_CHUNK = 100;

/** Deletes files and releases their quota; missing files are ignored. False when some files stayed. */
export async function deleteMedia(service: ServiceClient, bucket: AllowedAssetBucket | typeof USER_AVATAR_BUCKET, paths: string[]): Promise<boolean> {
  let complete = true;
  for (let start = 0; start < paths.length; start += DELETE_CHUNK) {
    const chunk = paths.slice(start, start + DELETE_CHUNK);
    const { error } = await service.storage.from(bucket).remove(chunk);
    if (error) {
      // Rows stay; the nightly reconcile removes them once the files are gone.
      console.warn(`[media] Deleting ${chunk.length} file(s) from '${bucket}' failed:`, error.name);
      complete = false;
      continue;
    }
    await Promise.all(chunk.map((path) => service.rpc('release_media', { p_bucket_id: bucket, p_object_path: path })));
  }
  return complete;
}

export type MediaGroups = Map<AllowedAssetBucket, string[]>;

/** The stored files of a campaign by bucket; read before the campaign row is deleted (the cascade removes the media rows) */
export async function campaignMedia(service: ServiceClient, campaignId: string): Promise<MediaGroups> {
  const rows = await allPages('media', (from, to) =>
    service.from('media_objects').select('bucket_id, object_path').eq('subject_type', 'campaign').eq('subject_id', campaignId).order('id').range(from, to),
  );
  const byBucket: MediaGroups = new Map();
  for (const row of rows ?? []) {
    const bucket = row.bucket_id;
    if (!isAllowedAssetBucket(bucket)) continue;
    byBucket.set(bucket, [...(byBucket.get(bucket) ?? []), row.object_path]);
  }
  return byBucket;
}

/** Deletes files listed by `campaignMedia` */
export async function deleteMediaGroups(service: ServiceClient, groups: MediaGroups): Promise<void> {
  await Promise.all([...groups].map(([bucket, paths]) => deleteMedia(service, bucket, paths)));
}

/** A file and its preview variant (`<stem>-thumb.<ext>`), as stored by the thumbnail upload */
export async function mediaWithPreview(service: ServiceClient, bucket: AllowedAssetBucket, path: string): Promise<string[]> {
  const stem = path.replace(/\.[a-z0-9]+$/, '');
  const { data } = await service
    .from('media_objects')
    .select('object_path')
    .eq('bucket_id', bucket)
    .like('object_path', `${stem}-thumb.%`);
  return [path, ...(data ?? []).map((row) => row.object_path)];
}

/** Unique object path below the uploader's folder */
export function newMediaPath(userId: string, extension: string, suffix = ''): string {
  return `${userId}/${crypto.randomUUID()}${suffix}.${extension}`;
}

/** 413 with a translated message naming the exceeded quota */
export const quotaExceededResponse = (quota: QuotaKind, locale: Locale): Response =>
  json({ success: false, code: 'quota_exceeded', quota, error: translate(locale, `storage.quotaExceeded.${quota}`) }, 413);

export const rateLimitedResponse = (locale: Locale): Response =>
  json({ success: false, code: 'rate_limited', error: translate(locale, 'storage.rateLimited') }, 429);

/** Maps a database error to 413 / 429, or null when it is neither */
export function limitErrorResponse(
  error: { code?: string | null; message?: string | null; details?: string | null } | null | undefined,
  locale: Locale,
): Response | null {
  const quota = parseQuotaError(error);
  if (quota) return quotaExceededResponse(quota, locale);
  if (isRateLimitError(error)) return rateLimitedResponse(locale);
  return null;
}

export const mediaUnavailableResponse = (locale: Locale): Response =>
  json({ success: false, code: 'media_unavailable', error: translate(locale, 'storage.mediaUnavailable') }, 503);
