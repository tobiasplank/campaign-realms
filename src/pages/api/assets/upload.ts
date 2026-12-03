import type { APIRoute } from 'astro';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../lib/supabase';
import { json } from '../../../lib/http';
import { t, resolveLocale } from '../../../i18n';
import { isAllowedAssetBucket, type AllowedAssetBucket } from '../../../lib/assets';
import {
  mediaUnavailableResponse,
  newMediaPath,
  quotaExceededResponse,
  uploadMedia,
} from '../../../lib/storage/media';

interface BucketConfig {
  maxBytes: number;
  allowedMimes: string[];
  /** Files in this bucket always belong to a campaign */
  campaignRequired: boolean;
}

const BUCKET_CONFIGS: Record<AllowedAssetBucket, BucketConfig> = {
  'campaign-thumbnails': {
    maxBytes: 1024 * 1024,
    allowedMimes: ['image/webp', 'image/jpeg'],
    campaignRequired: false,
  },
  // Encrypted portraits are opaque bytes (application/octet-stream).
  'character-avatars': {
    maxBytes: 512 * 1024,
    allowedMimes: ['image/webp', 'image/jpeg', 'application/octet-stream'],
    campaignRequired: false,
  },
  'campaign-assets-secure': {
    maxBytes: 10 * 1024 * 1024,
    allowedMimes: ['image/webp', 'image/jpeg', 'application/octet-stream'],
    campaignRequired: true,
  },
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const EXTENSIONS: Record<string, string> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'application/octet-stream': 'bin',
};

/**
 * Generic upload into one of the asset buckets. Form fields: `file`,
 * `bucket`, optional `campaignId` (charges the file to that campaign; only
 * owner, co-owner and DM may add campaign media).
 */
export const POST: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: t('storage.signInRequired', {}, locale) }, 401);

  const service = createSupabaseServiceClient();
  if (!service) return mediaUnavailableResponse(locale);

  try {
    const formData = await context.request.formData();
    const file = formData.get('file');
    const bucket = formData.get('bucket')?.toString() ?? '';
    const campaignField = formData.get('campaignId')?.toString() ?? '';
    const campaignId = UUID.test(campaignField) ? campaignField : null;

    if (!(file instanceof File)) return json({ success: false, error: t('storage.noFile', {}, locale) }, 400);
    if (!isAllowedAssetBucket(bucket)) return json({ success: false, error: t('storage.invalidBucket', {}, locale) }, 400);

    const config = BUCKET_CONFIGS[bucket];
    if (config.campaignRequired && !campaignId) {
      return json({ success: false, error: t('storage.campaignRequired', {}, locale) }, 400);
    }
    if (!config.allowedMimes.includes(file.type)) return json({ success: false, error: t('storage.invalidType', {}, locale) }, 400);
    if (file.size > config.maxBytes) return json({ success: false, error: t('storage.fileTooLarge', {}, locale) }, 400);

    const path = newMediaPath(user.id, EXTENSIONS[file.type]);
    const result = await uploadMedia(service, {
      userId: user.id,
      bucket,
      path,
      body: new Uint8Array(await file.arrayBuffer()),
      contentType: file.type,
      campaignId,
    });
    if (!result.ok) {
      if (result.reason === 'quota') return quotaExceededResponse(result.quota, locale);
      if (result.reason === 'forbidden') return json({ success: false, error: t('storage.forbidden', {}, locale) }, 403);
      console.warn(`[assets/upload] Upload to '${bucket}' failed:`, result.message);
      return json({ success: false, error: t('storage.uploadFailed', {}, locale) }, 500);
    }

    return json({
      success: true,
      bucket,
      path,
      url: `/api/assets/${bucket}/${path}`,
      size: file.size,
      contentType: file.type,
    });
  } catch (err) {
    console.error('[assets/upload] Request failed:', err);
    return json({ success: false, error: t('storage.uploadFailed', {}, locale) }, 500);
  }
};
