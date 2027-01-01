/**
 * GET/POST/DELETE /api/assets/<bucket>/<path>: serves, keeps or deletes a
 * stored file after can_read_media / can_delete_media ([SEC-9]).
 */
export const prerender = false;

import type { APIContext, APIRoute } from 'astro';
import { errorCode, logApiError } from '../../../../lib/api/errors';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../../lib/supabase';
import { isAllowedAssetBucket, isReadableAssetBucket } from '../../../../lib/assets';
import { json } from '../../../../lib/http';
import { translate } from '../../../../i18n';
import { deleteMedia, mediaUnavailableResponse, mediaWithPreview } from '../../../../lib/storage/media';
import { readUserPreferences } from '../../../../lib/preferences';

/** The storage says so with the status 404, or with 400 and the code 404 in its answer */
const isMissingFile = (error: object): boolean => ('status' in error && error.status === 404) || ('statusCode' in error && String(error.statusCode) === '404');

/**
 * Authenticated Asset Proxy endpoint.
 * Intercepts requests to /api/assets/[bucket]/[...path] and strictly enforces
 * that only authenticated users possessing a valid session cookie can load assets
 * from private Supabase Storage buckets.
 */
export const GET: APIRoute = async (context) => {
  // 1. Authenticate user via Astro locals (middleware) or server Supabase client
  const supabase = createSupabaseServerClient(context);
  let user = context.locals.user;

  if (!user) {
    try {
      const {
        data: { user: authUser },
        error: authError,
      } = await supabase.auth.getUser();

      if (!authError && authUser) {
        user = {
          id: authUser.id,
          email: authUser.email,
          preferences: readUserPreferences(authUser.user_metadata),
          unseenReleases: [],
        };
      }
    } catch {
      user = null;
    }
  }

  // Reject unauthenticated requests immediately
  if (!user) {
    return new Response(
      JSON.stringify({
        error: 'unauthorized',
        message: context.locals.t('api.unauthenticated'),
      }),
      {
        status: 401,
        headers: {
          'Content-Type': 'application/json',
          'WWW-Authenticate': 'Cookie',
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      }
    );
  }

  // 2. Validate bucket parameter
  const { bucket, path: rawPath } = context.params;

  if (!bucket || !isReadableAssetBucket(bucket)) {
    return new Response(
      JSON.stringify({
        error: 'bad_request',
        message: context.locals.t('api.assets.invalidBucket'),
      }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  // 3. Validate and sanitize object path
  if (!rawPath) {
    return new Response(
      JSON.stringify({
        error: 'bad_request',
        message: context.locals.t('api.assets.pathMissing'),
      }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  const normalizedPath = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');

  if (normalizedPath.includes('..') || normalizedPath.startsWith('/')) {
    return new Response(
      JSON.stringify({
        error: 'bad_request',
        message: context.locals.t('api.assets.invalidPath'),
      }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  try {
    // 4. Access check: covers and SRD images for every signed-in user, other
    //    files only for their uploader, owning user or owning campaign's
    //    members. Files are read only with the service role after this check;
    //    the buckets have no read policies for signed-in users (audit WP-13).
    const serviceClient = createSupabaseServiceClient();
    if (!serviceClient) return mediaUnavailableResponse(context.locals.locale);
    const storageClient = serviceClient;

    const { data: allowed, error: accessError } = await serviceClient.rpc('can_read_media', {
      p_user_id: user.id,
      p_bucket_id: bucket,
      p_object_path: normalizedPath,
    });
    // "Not found" only where it is true: callers give up a file for good then
    if (accessError) throw accessError;
    if (!allowed) {
      return new Response(
        JSON.stringify({
          error: 'not_found',
          message: context.locals.t('api.assets.notFound'),
        }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const { data: blob, error: downloadError } = await storageClient.storage
      .from(bucket)
      .download(normalizedPath);
    if (downloadError && !isMissingFile(downloadError)) throw downloadError;

    if (downloadError || !blob) {
      return new Response(
        JSON.stringify({
          error: 'not_found',
          message: context.locals.t('api.assets.notFound'),
        }),
        {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    // 5. Deduce appropriate MIME type
    let contentType = blob.type;
    if (!contentType || contentType === 'application/octet-stream') {
      const lower = normalizedPath.toLowerCase();
      if (lower.endsWith('.webp')) contentType = 'image/webp';
      else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) contentType = 'image/jpeg';
      else if (lower.endsWith('.png')) contentType = 'image/png';
      else if (lower.endsWith('.svg')) contentType = 'image/svg+xml';
      else if (lower.endsWith('.enc')) contentType = 'application/octet-stream';
      else contentType = 'image/webp';
    }

    const arrayBuffer = await blob.arrayBuffer();

    return new Response(arrayBuffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': arrayBuffer.byteLength.toString(),
        'Cache-Control': 'private, max-age=3600, stale-while-revalidate=86400',
        'Content-Disposition': 'inline',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    console.error('[Assets] Unexpected error:', errorCode(err));
    return new Response(
      JSON.stringify({
        error: 'internal_error',
        message: context.locals.t('api.assets.failed'),
      }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
};

export const HEAD: APIRoute = async (context) => {
  const getResponse = await GET(context);
  return new Response(null, {
    status: getResponse.status,
    headers: getResponse.headers,
  });
};

/** Signed-in user and the file a request names, or the answer to send instead */
async function fileRequest(context: APIContext) {
  const { locale } = context.locals;
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: translate(locale, 'storage.signInRequired') }, 401);

  const service = createSupabaseServiceClient();
  if (!service) return mediaUnavailableResponse(locale);

  const { bucket, path: rawPath } = context.params;
  const path = (rawPath ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!bucket || !isAllowedAssetBucket(bucket) || !path || path.includes('..')) {
    return json({ success: false, error: translate(locale, 'storage.notFound') }, 404);
  }
  return { service, userId: user.id, bucket, path };
}

/** A file a DM put back into the campaign: it no longer goes when the protection after a take-over ends */
export const POST: APIRoute = async (context) => {
  const request = await fileRequest(context);
  if (request instanceof Response) return request;
  const { service, userId, bucket, path } = request;
  const { error } = await service.rpc('put_media_aside', { p_user_id: userId, p_bucket_id: bucket, p_object_paths: await mediaWithPreview(service, bucket, path), p_unused: false });
  if (error) logApiError('assets', 'Keeping a file failed', error);
  return error ? json({ success: false, error: translate(context.locals.locale, 'api.serverError') }, 500) : json({ success: true });
};

/**
 * Deletes a file (and its preview variant) and releases its quota. Allowed
 * for the uploader, the owning user and DM roles of the owning campaign.
 */
export const DELETE: APIRoute = async (context) => {
  const request = await fileRequest(context);
  if (request instanceof Response) return request;
  const { service, userId, bucket, path } = request;
  const { locale } = context.locals;

  const { data: allowed } = await service.rpc('can_delete_media', {
    p_user_id: userId,
    p_bucket_id: bucket,
    p_object_path: path,
  });
  const files = await mediaWithPreview(service, bucket, path);
  if (!allowed) {
    // After a take-over files of others stay for a while; what is no longer needed goes then
    const { data: aside } = await service.rpc('put_media_aside', { p_user_id: userId, p_bucket_id: bucket, p_object_paths: files, p_unused: true });
    return aside ? json({ success: true }) : json({ success: false, error: translate(locale, 'storage.notFound') }, 404);
  }

  await deleteMedia(service, bucket, files);
  return json({ success: true });
};
