/**
 * POST /api/campaigns/upload-thumbnail: stores a campaign cover through the
 * media quota ([SEC-9]).
 */
import type { APIRoute } from 'astro';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../lib/supabase';
import { json, readFormBody } from '../../../lib/http';
import { resolveLocale, translate } from '../../../i18n';
import {
  mediaUnavailableResponse,
  newMediaPath,
  quotaExceededResponse,
  uploadMedia,
} from '../../../lib/storage/media';
import { errorCode } from '../../../lib/api/errors';

const BUCKET = 'campaign-thumbnails';
const VALID_MIMES = ['image/webp', 'image/jpeg'];
const MAX_THUMBNAIL_BYTES = 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const extensionOf = (mime: string) => (mime === 'image/webp' ? 'webp' : 'jpg');

/**
 * Campaign cover upload (full size plus optional preview variant).
 * `?campaign=<uuid>` charges the files to that campaign (settings mode);
 * without it they are charged to the user until the campaign is created.
 */
export const POST: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: translate(locale, 'storage.signInRequired') }, 401);

  const service = createSupabaseServiceClient();
  if (!service) return mediaUnavailableResponse(locale);

  const campaignParam = context.url.searchParams.get('campaign');
  const campaignId = campaignParam && UUID.test(campaignParam) ? campaignParam : null;

  try {
    // Capped before parsing: cover and preview plus room for the form fields
    const form = await readFormBody(context.request, 2 * MAX_THUMBNAIL_BYTES + 64 * 1024);
    if (!form.ok) {
      return json({ success: false, error: translate(locale, form.status === 413 ? 'storage.fileTooLarge' : 'storage.noFile') }, form.status);
    }
    const formData = form.form;
    const file = formData.get('file') || formData.get('thumbnail');
    if (!(file instanceof File)) return json({ success: false, error: translate(locale, 'storage.noFile') }, 400);
    if (!VALID_MIMES.includes(file.type)) return json({ success: false, error: translate(locale, 'storage.invalidType') }, 400);
    if (file.size > MAX_THUMBNAIL_BYTES) return json({ success: false, error: translate(locale, 'storage.fileTooLarge') }, 400);

    const path = newMediaPath(user.id, extensionOf(file.type));
    const result = await uploadMedia(service, {
      userId: user.id,
      bucket: BUCKET,
      path,
      body: new Uint8Array(await file.arrayBuffer()),
      contentType: file.type,
      campaignId,
    });
    if (!result.ok) {
      if (result.reason === 'quota') return quotaExceededResponse(result.quota, locale);
      if (result.reason === 'forbidden') return json({ success: false, error: translate(locale, 'storage.forbidden') }, 403);
      console.warn('[upload-thumbnail] Upload failed:', errorCode(result));
      return json({ success: false, error: translate(locale, 'storage.uploadFailed') }, 500);
    }

    const url = `/api/assets/${BUCKET}/${path}`;
    let thumbnailUrl = url;

    // Optional preview variant next to the main file: `<stem>-thumb.<ext>`
    const preview = formData.get('preview') || formData.get('thumb');
    if (preview instanceof File && VALID_MIMES.includes(preview.type) && preview.size <= MAX_THUMBNAIL_BYTES) {
      const previewPath = `${path.replace(/\.[a-z0-9]+$/, '')}-thumb.${extensionOf(preview.type)}`;
      const previewResult = await uploadMedia(service, {
        userId: user.id,
        bucket: BUCKET,
        path: previewPath,
        body: new Uint8Array(await preview.arrayBuffer()),
        contentType: preview.type,
        campaignId,
      });
      if (previewResult.ok) thumbnailUrl = `/api/assets/${BUCKET}/${previewPath}`;
    }

    return json({ success: true, url, thumbnailUrl, path });
  } catch (err) {
    console.error('[upload-thumbnail] Request failed:', errorCode(err));
    return json({ success: false, error: translate(locale, 'storage.uploadFailed') }, 500);
  }
};
