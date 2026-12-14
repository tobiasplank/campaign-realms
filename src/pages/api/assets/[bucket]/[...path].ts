export const prerender = false;

import type { APIRoute } from 'astro';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../../lib/supabase';
import { isAllowedAssetBucket, isReadableAssetBucket } from '../../../../lib/assets';
import { json } from '../../../../lib/http';
import { t, resolveLocale } from '../../../../i18n';
import { deleteMedia, mediaUnavailableResponse, mediaWithPreview } from '../../../../lib/storage/media';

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
        message: 'Authentication required. Please log in to access CampaignRealms assets.',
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
        message: `Unsupported or invalid asset bucket '${bucket}'.`,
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
        message: 'Asset path is missing.',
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
        message: 'Invalid path sequence detected.',
      }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  try {
    // 4. Access check: thumbnails for every signed-in user, other files only
    //    for their uploader, owning user or owning campaign's members. Without
    //    the service role the storage policies apply the same rule.
    const serviceClient = createSupabaseServiceClient();
    const storageClient = serviceClient || supabase;

    if (serviceClient) {
      const { data: allowed } = await serviceClient.rpc('can_read_media', {
        p_user_id: user.id,
        p_bucket_id: bucket,
        p_object_path: normalizedPath,
      });
      if (!allowed) {
        return new Response(
          JSON.stringify({
            error: 'not_found',
            message: 'The requested asset does not exist or could not be retrieved.',
          }),
          { status: 404, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    const { data: blob, error: downloadError } = await storageClient.storage
      .from(bucket)
      .download(normalizedPath);

    if (downloadError || !blob) {
      return new Response(
        JSON.stringify({
          error: 'not_found',
          message: 'The requested asset does not exist or could not be retrieved.',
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
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        error: 'internal_error',
        message: err?.message || 'Failed to stream asset.',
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

/**
 * Deletes a file (and its preview variant) and releases its quota. Allowed
 * for the uploader, the owning user and DM roles of the owning campaign.
 */
export const DELETE: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: t('storage.signInRequired', {}, locale) }, 401);

  const service = createSupabaseServiceClient();
  if (!service) return mediaUnavailableResponse(locale);

  const { bucket, path: rawPath } = context.params;
  const path = (rawPath ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!bucket || !isAllowedAssetBucket(bucket) || !path || path.includes('..')) {
    return json({ success: false, error: t('storage.notFound', {}, locale) }, 404);
  }

  const { data: allowed } = await service.rpc('can_delete_media', {
    p_user_id: user.id,
    p_bucket_id: bucket,
    p_object_path: path,
  });
  if (!allowed) return json({ success: false, error: t('storage.notFound', {}, locale) }, 404);

  await deleteMedia(service, bucket, await mediaWithPreview(service, bucket, path));
  return json({ success: true });
};
