import type { APIRoute } from 'astro';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../lib/supabase';

export const POST: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);

  // 1. Authenticate user
  const {
    data: { user: currentUser },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !currentUser) {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Unauthenticated. Please sign in to upload campaign media.',
      }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const formData = await context.request.formData();
    const file = formData.get('file') || formData.get('thumbnail');

    if (!file || !(file instanceof File)) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'No image file provided in request.',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 2. Validate MIME type (WebP preferred, JPEG supported as legacy fallback)
    const validMimes = ['image/webp', 'image/jpeg'];
    if (!validMimes.includes(file.type)) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Invalid file type. Only WebP and JPEG images are allowed.',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 3. Validate size limit (max 1 MB according to Planning 004 storage spec)
    const MAX_THUMBNAIL_BYTES = 1024 * 1024; // 1 MB
    if (file.size > MAX_THUMBNAIL_BYTES) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'File size exceeds 1MB limit for campaign thumbnails.',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 4. Determine storage path
    const extension = file.type === 'image/webp' ? 'webp' : 'jpg';
    const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
    const storagePath = `${currentUser.id}/${uniqueSuffix}.${extension}`;

    // 5. Upload main image to Supabase Storage
    const buffer = Buffer.from(await file.arrayBuffer());
    const serviceClient = createSupabaseServiceClient();
    const storageClient = serviceClient || supabase;

    let { error: uploadError } = await storageClient.storage
      .from('campaign-thumbnails')
      .upload(storagePath, buffer, {
        contentType: file.type,
        upsert: true,
      });

    // Fallback: If bucket does not exist and service client is available, attempt auto-creation and retry
    if (uploadError && uploadError.message?.toLowerCase().includes('not found') && serviceClient) {
      try {
        await serviceClient.storage.createBucket('campaign-thumbnails', {
          public: false,
          fileSizeLimit: MAX_THUMBNAIL_BYTES,
          allowedMimeTypes: validMimes,
        });
        const retryResult = await serviceClient.storage
          .from('campaign-thumbnails')
          .upload(storagePath, buffer, {
            contentType: file.type,
            upsert: true,
          });
        uploadError = retryResult.error;
      } catch (bucketCreateErr) {
        console.warn('Auto-create bucket attempt failed:', bucketCreateErr);
      }
    }

    if (uploadError) {
      // In dev or mocked environments where storage bucket might not be pre-created,
      // return a graceful fallback data URL or informative error
      console.warn('Supabase storage upload error:', uploadError.message);
      return new Response(
        JSON.stringify({
          success: false,
          error: `Storage upload failed: ${uploadError.message}`,
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const assetUrl = `/api/assets/campaign-thumbnails/${storagePath}`;

    // Optional 6: Check for optional dual-variant preview thumbnail in payload
    let previewAssetUrl: string | undefined = undefined;
    const previewFile = formData.get('preview') || formData.get('thumb');
    if (previewFile && previewFile instanceof File && validMimes.includes(previewFile.type)) {
      const previewExt = previewFile.type === 'image/webp' ? 'webp' : 'jpg';
      const previewPath = `${currentUser.id}/${uniqueSuffix}-thumb.${previewExt}`;
      const previewBuffer = Buffer.from(await previewFile.arrayBuffer());
      
      const { error: previewUploadError } = await storageClient.storage
        .from('campaign-thumbnails')
        .upload(previewPath, previewBuffer, {
          contentType: previewFile.type,
          upsert: true,
        });

      if (!previewUploadError) {
        previewAssetUrl = `/api/assets/campaign-thumbnails/${previewPath}`;
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        url: assetUrl,
        thumbnailUrl: previewAssetUrl || assetUrl,
        path: storagePath,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || 'Failed to process image upload.',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
