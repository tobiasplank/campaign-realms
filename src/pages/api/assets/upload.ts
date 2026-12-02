import type { APIRoute } from 'astro';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../lib/supabase';

interface BucketConfig {
  maxBytes: number;
  allowedMimes: string[];
  isPublic: boolean;
}

const BUCKET_CONFIGS: Record<string, BucketConfig> = {
  'campaign-thumbnails': {
    maxBytes: 1024 * 1024, // 1 MB
    allowedMimes: ['image/webp', 'image/jpeg'],
    isPublic: false,
  },
  'character-avatars': {
    maxBytes: 512 * 1024, // 512 KB
    allowedMimes: ['image/webp', 'image/jpeg'],
    isPublic: false,
  },
  'campaign-assets-secure': {
    maxBytes: 10 * 1024 * 1024, // 10 MB
    allowedMimes: ['image/webp', 'image/jpeg', 'application/octet-stream'],
    isPublic: false,
  },
};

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
        error: 'Unauthenticated. Please sign in to upload assets.',
      }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const formData = await context.request.formData();
    const file = formData.get('file');
    const bucket = (formData.get('bucket')?.toString() || 'campaign-thumbnails') as string;

    if (!file || !(file instanceof File)) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'No valid file provided in request.',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 2. Validate target bucket configuration
    const config = BUCKET_CONFIGS[bucket];
    if (!config) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Unsupported bucket '${bucket}'. Allowed buckets: ${Object.keys(BUCKET_CONFIGS).join(', ')}`,
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 3. Validate MIME type
    if (!config.allowedMimes.includes(file.type)) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Invalid file type '${file.type}'. Allowed types: ${config.allowedMimes.join(', ')}`,
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 4. Validate size limit
    if (file.size > config.maxBytes) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `File size (${(file.size / 1024).toFixed(0)} KB) exceeds bucket limit of ${(config.maxBytes / 1024).toFixed(0)} KB.`,
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 5. Determine storage path
    const extension = file.type === 'image/webp' ? 'webp' : file.type === 'application/octet-stream' ? 'enc' : 'jpg';
    const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
    const storagePath = `${currentUser.id}/${uniqueSuffix}.${extension}`;

    // 6. Upload to Supabase Storage
    const buffer = Buffer.from(await file.arrayBuffer());
    const serviceClient = createSupabaseServiceClient();
    const storageClient = serviceClient || supabase;

    let { error: uploadError } = await storageClient.storage
      .from(bucket)
      .upload(storagePath, buffer, {
        contentType: file.type,
        upsert: true,
      });

    // Fallback: If bucket does not exist and service client is available, attempt auto-creation and retry
    if (uploadError && uploadError.message?.toLowerCase().includes('not found') && serviceClient) {
      try {
        await serviceClient.storage.createBucket(bucket, {
          public: config.isPublic,
          fileSizeLimit: config.maxBytes,
          allowedMimeTypes: config.allowedMimes,
        });
        const retryResult = await serviceClient.storage
          .from(bucket)
          .upload(storagePath, buffer, {
            contentType: file.type,
            upsert: true,
          });
        uploadError = retryResult.error;
      } catch (bucketCreateErr) {
        console.warn(`Auto-create bucket '${bucket}' attempt failed:`, bucketCreateErr);
      }
    }

    if (uploadError) {
      console.warn(`Supabase storage upload error in bucket '${bucket}':`, uploadError.message);
      return new Response(
        JSON.stringify({
          success: false,
          error: `Storage upload failed: ${uploadError.message}`,
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Return authenticated asset proxy URL
    const fileUrl = `/api/assets/${bucket}/${storagePath}`;

    return new Response(
      JSON.stringify({
        success: true,
        bucket,
        path: storagePath,
        url: fileUrl,
        size: file.size,
        contentType: file.type,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || 'Failed to process asset upload.',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
