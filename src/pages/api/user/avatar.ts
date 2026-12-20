/**
 * /api/user/avatar: the user's own profile picture (plan
 * documentation/20261219_plan_ui_feedback_round.md, 2.1).
 *
 * POST    multipart `file` (WebP/JPEG, square, cut in the browser): stores it
 *         in 'user-avatars' through the media quota, points
 *         profiles.avatar_url at it and removes the previous upload
 * DELETE  removes the picture; a sign-in provider's picture shows again
 *
 * The picture is public like the profile's name: every signed-in user may
 * read it (can_read_media), so members of shared campaigns see it.
 */
import type { APIRoute } from 'astro';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../lib/supabase';
import { json, readFormBody } from '../../../lib/http';
import { resolveLocale, translate } from '../../../i18n';
import { USER_AVATAR_BUCKET, userAvatarPrefix } from '../../../lib/assets';
import { deleteMedia, mediaUnavailableResponse, newMediaPath, quotaExceededResponse, uploadMedia } from '../../../lib/storage/media';
import { errorCode } from '../../../lib/api/errors';

const VALID_MIMES = ['image/webp', 'image/jpeg'];
/** Same as the bucket's file_size_limit (migration 20261220090000_user_avatars.sql) */
const MAX_AVATAR_BYTES = 256 * 1024;

type Service = NonNullable<ReturnType<typeof createSupabaseServiceClient>>;

/** Path inside the bucket of a URL that points at one of the user's own uploads, else null */
function ownUpload(url: string | null | undefined, userId: string): string | null {
  const prefix = userAvatarPrefix(userId);
  return url?.startsWith(prefix) ? url.slice(`/api/assets/${USER_AVATAR_BUCKET}/`.length) : null;
}

async function currentAvatar(service: Service, userId: string): Promise<string | null> {
  const { data } = await service.from('profiles').select('avatar_url').eq('id', userId).maybeSingle();
  return data?.avatar_url ?? null;
}

async function setAvatar(service: Service, userId: string, url: string | null) {
  return service.from('profiles').update({ avatar_url: url, updated_at: new Date().toISOString() }).eq('id', userId);
}

export const POST: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: translate(locale, 'storage.signInRequired') }, 401);

  const service = createSupabaseServiceClient();
  if (!service) return mediaUnavailableResponse(locale);

  try {
    const form = await readFormBody(context.request, MAX_AVATAR_BYTES + 16 * 1024);
    if (!form.ok) {
      return json({ success: false, error: translate(locale, form.status === 413 ? 'storage.fileTooLarge' : 'storage.noFile') }, form.status);
    }
    const file = form.form.get('file');
    if (!(file instanceof File)) return json({ success: false, error: translate(locale, 'storage.noFile') }, 400);
    if (!VALID_MIMES.includes(file.type)) return json({ success: false, error: translate(locale, 'storage.invalidType') }, 400);
    if (file.size > MAX_AVATAR_BYTES) return json({ success: false, error: translate(locale, 'storage.fileTooLarge') }, 400);

    const previous = ownUpload(await currentAvatar(service, user.id), user.id);
    const path = newMediaPath(user.id, file.type === 'image/webp' ? 'webp' : 'jpg');
    const result = await uploadMedia(service, {
      userId: user.id,
      bucket: USER_AVATAR_BUCKET,
      path,
      body: new Uint8Array(await file.arrayBuffer()),
      contentType: file.type,
    });
    if (!result.ok) {
      if (result.reason === 'quota') return quotaExceededResponse(result.quota, locale);
      console.warn('[user/avatar] Upload failed:', errorCode(result));
      return json({ success: false, error: translate(locale, 'storage.uploadFailed') }, 500);
    }

    const url = `/api/assets/${USER_AVATAR_BUCKET}/${path}`;
    const { error } = await setAvatar(service, user.id, url);
    if (error) {
      // The profile still points at the old picture: drop the new file again
      await deleteMedia(service, USER_AVATAR_BUCKET, [path]);
      console.warn('[user/avatar] Saving the profile failed:', errorCode(error));
      return json({ success: false, error: translate(locale, 'storage.uploadFailed') }, 500);
    }
    if (previous) await deleteMedia(service, USER_AVATAR_BUCKET, [previous]);
    return json({ success: true, url });
  } catch (err) {
    console.error('[user/avatar] Request failed:', errorCode(err));
    return json({ success: false, error: translate(locale, 'storage.uploadFailed') }, 500);
  }
};

export const DELETE: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: translate(locale, 'storage.signInRequired') }, 401);

  const service = createSupabaseServiceClient();
  if (!service) return mediaUnavailableResponse(locale);

  try {
    const previous = ownUpload(await currentAvatar(service, user.id), user.id);
    const { error } = await setAvatar(service, user.id, null);
    if (error) {
      console.warn('[user/avatar] Removing the picture failed:', errorCode(error));
      return json({ success: false, error: translate(locale, 'storage.uploadFailed') }, 500);
    }
    if (previous) await deleteMedia(service, USER_AVATAR_BUCKET, [previous]);
    return json({ success: true, url: null });
  } catch (err) {
    console.error('[user/avatar] Request failed:', errorCode(err));
    return json({ success: false, error: translate(locale, 'storage.uploadFailed') }, 500);
  }
};
