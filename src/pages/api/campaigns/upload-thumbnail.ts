/**
 * POST /api/campaigns/upload-thumbnail: stores a campaign cover through the
 * media quota ([SEC-9]).
 */
import type { APIRoute } from 'astro';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../lib/supabase';
import { json, readFormBody } from '../../../lib/http';
import { resolveLocale, translate } from '../../../i18n';
import {
  deleteMedia,
  mediaUnavailableResponse,
  newMediaPath,
  quotaExceededResponse,
  uploadMedia,
  type MediaResult,
} from '../../../lib/storage/media';
import { errorCode } from '../../../lib/api/errors';
import { COVER_BYTES_MAX } from '../../../lib/images/compressor';
import { LARGE_COVER_MARK, smallCoverPath } from '../../../lib/images/coverFiles';

const BUCKET = 'campaign-thumbnails';
const VALID_MIMES = ['image/webp', 'image/jpeg'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const extensionOf = (mime: string) => (mime === 'image/webp' ? 'webp' : 'jpg');

/**
 * Campaign cover upload: `file`, and `small` beside it where the cover is larger
 * than phones need. The name of the large file says that the small one is there
 * (coverFiles.ts), so either both are stored or none.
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
    // Capped before parsing: both files plus room for the form fields
    const form = await readFormBody(context.request, 2 * COVER_BYTES_MAX + 64 * 1024);
    if (!form.ok) {
      return json({ success: false, error: translate(locale, form.status === 413 ? 'storage.fileTooLarge' : 'storage.noFile') }, form.status);
    }
    const formData = form.form;
    const file = formData.get('file') || formData.get('thumbnail');
    if (!(file instanceof File)) return json({ success: false, error: translate(locale, 'storage.noFile') }, 400);
    if (!VALID_MIMES.includes(file.type)) return json({ success: false, error: translate(locale, 'storage.invalidType') }, 400);
    if (file.size > COVER_BYTES_MAX) return json({ success: false, error: translate(locale, 'storage.fileTooLarge') }, 400);

    const small = formData.get('small');
    if (small !== null) {
      if (!(small instanceof File) || small.type !== file.type) return json({ success: false, error: translate(locale, 'storage.invalidType') }, 400);
      if (small.size > COVER_BYTES_MAX) return json({ success: false, error: translate(locale, 'storage.fileTooLarge') }, 400);
    }

    const store = async (path: string, picture: File) =>
      uploadMedia(service, { userId: user.id, bucket: BUCKET, path, body: new Uint8Array(await picture.arrayBuffer()), contentType: picture.type, campaignId });
    const refused = (result: Exclude<MediaResult, { ok: true }>) => {
      if (result.reason === 'quota') return quotaExceededResponse(result.quota, locale);
      if (result.reason === 'forbidden') return json({ success: false, error: translate(locale, 'storage.forbidden') }, 403);
      console.warn('[upload-thumbnail] Upload failed:', errorCode(result));
      return json({ success: false, error: translate(locale, 'storage.uploadFailed') }, 500);
    };

    const path = newMediaPath(user.id, extensionOf(file.type), small ? LARGE_COVER_MARK : '');
    const result = await store(path, file);
    if (!result.ok) return refused(result);
    if (small) {
      const second = await store(smallCoverPath(path), small);
      if (!second.ok) {
        await deleteMedia(service, BUCKET, [path]);
        return refused(second);
      }
    }

    return json({ success: true, url: `/api/assets/${BUCKET}/${path}`, path });
  } catch (err) {
    console.error('[upload-thumbnail] Request failed:', errorCode(err));
    return json({ success: false, error: translate(locale, 'storage.uploadFailed') }, 500);
  }
};
