-- ==============================================================================
-- Migration: Asset Pipeline & Client-Side WebP Compression Storage Buckets
-- Description:
--   1. Configures 'campaign-thumbnails' with 1MB limit & WebP/JPEG MIME types
--   2. Configures 'character-avatars' with 512KB limit & WebP/JPEG MIME types
--   3. Configures 'campaign-assets-secure' with 10MB limit (private E2EE/maps)
--   4. Configures RLS policies on storage.objects for secure user asset management
-- ==============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'storage') THEN

    -- 1. Campaign Thumbnails Bucket (max 1 MB, WebP / JPEG)
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'campaign-thumbnails',
      'campaign-thumbnails',
      true,
      1048576, -- 1 MB limit
      ARRAY['image/webp', 'image/jpeg']
    )
    ON CONFLICT (id) DO UPDATE SET
      public = true,
      file_size_limit = 1048576,
      allowed_mime_types = ARRAY['image/webp', 'image/jpeg'];

    -- 2. Character Avatars Bucket (max 512 KB, WebP / JPEG)
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'character-avatars',
      'character-avatars',
      true,
      524288, -- 512 KB limit
      ARRAY['image/webp', 'image/jpeg']
    )
    ON CONFLICT (id) DO UPDATE SET
      public = true,
      file_size_limit = 524288,
      allowed_mime_types = ARRAY['image/webp', 'image/jpeg'];

    -- 3. Campaign Assets Secure Bucket (Private, max 10 MB, WebP / Octet-Stream for E2EE)
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'campaign-assets-secure',
      'campaign-assets-secure',
      false,
      10485760, -- 10 MB limit
      ARRAY['image/webp', 'image/jpeg', 'application/octet-stream']
    )
    ON CONFLICT (id) DO UPDATE SET
      public = false,
      file_size_limit = 10485760,
      allowed_mime_types = ARRAY['image/webp', 'image/jpeg', 'application/octet-stream'];

    -- 4. Storage Policies on storage.objects
    -- Note: RLS is already enabled by default on storage.objects in Supabase.
    -- Calling "ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY" fails with ERROR 42501 (must be owner of table objects),
    -- because storage.objects is owned by supabase_storage_admin.

    -- SELECT POLICIES
    -- Note: Public buckets (campaign-thumbnails, character-avatars) do NOT need public SELECT policies
    -- on storage.objects for public URL image viewing (handled directly by Supabase Storage CDN).
    -- A broad SELECT policy on storage.objects exposes file listing to anonymous users.
    -- Instead, we restrict SELECT on storage.objects to authenticated users viewing their own files.
    DROP POLICY IF EXISTS "Public read access for campaign thumbnails" ON storage.objects;
    DROP POLICY IF EXISTS "Users can view own campaign thumbnails" ON storage.objects;
    CREATE POLICY "Users can view own campaign thumbnails"
    ON storage.objects FOR SELECT
    TO authenticated
    USING (
      bucket_id = 'campaign-thumbnails' AND
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

    DROP POLICY IF EXISTS "Public read access for character avatars" ON storage.objects;
    DROP POLICY IF EXISTS "Users can view own character avatars" ON storage.objects;
    CREATE POLICY "Users can view own character avatars"
    ON storage.objects FOR SELECT
    TO authenticated
    USING (
      bucket_id = 'character-avatars' AND
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

    -- Authenticated read for secure assets (private bucket, restricted to owner's folder or campaign)
    DROP POLICY IF EXISTS "Authenticated read access for secure assets" ON storage.objects;
    CREATE POLICY "Authenticated read access for secure assets"
    ON storage.objects FOR SELECT
    TO authenticated
    USING (
      bucket_id = 'campaign-assets-secure' AND
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

    -- INSERT POLICIES (Users upload into their own user folder: [user_id]/filename.webp)
    DROP POLICY IF EXISTS "Authenticated users can upload campaign thumbnails" ON storage.objects;
    CREATE POLICY "Authenticated users can upload campaign thumbnails"
    ON storage.objects FOR INSERT
    TO authenticated
    WITH CHECK (
      bucket_id = 'campaign-thumbnails' AND
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

    DROP POLICY IF EXISTS "Authenticated users can upload character avatars" ON storage.objects;
    CREATE POLICY "Authenticated users can upload character avatars"
    ON storage.objects FOR INSERT
    TO authenticated
    WITH CHECK (
      bucket_id = 'character-avatars' AND
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

    DROP POLICY IF EXISTS "Authenticated users can upload secure assets" ON storage.objects;
    CREATE POLICY "Authenticated users can upload secure assets"
    ON storage.objects FOR INSERT
    TO authenticated
    WITH CHECK (
      bucket_id = 'campaign-assets-secure' AND
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

    -- UPDATE POLICIES (Required for upsert support in own folder)
    DROP POLICY IF EXISTS "Users can update their uploaded thumbnails" ON storage.objects;
    CREATE POLICY "Users can update their uploaded thumbnails"
    ON storage.objects FOR UPDATE
    TO authenticated
    USING (
      bucket_id = 'campaign-thumbnails' AND
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
    )
    WITH CHECK (
      bucket_id = 'campaign-thumbnails' AND
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

    DROP POLICY IF EXISTS "Users can update their character avatars" ON storage.objects;
    CREATE POLICY "Users can update their character avatars"
    ON storage.objects FOR UPDATE
    TO authenticated
    USING (
      bucket_id = 'character-avatars' AND
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
    )
    WITH CHECK (
      bucket_id = 'character-avatars' AND
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

    DROP POLICY IF EXISTS "Users can update their secure assets" ON storage.objects;
    CREATE POLICY "Users can update their secure assets"
    ON storage.objects FOR UPDATE
    TO authenticated
    USING (
      bucket_id = 'campaign-assets-secure' AND
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
    )
    WITH CHECK (
      bucket_id = 'campaign-assets-secure' AND
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

    -- DELETE POLICIES (Users can only delete files in their own folder)
    DROP POLICY IF EXISTS "Users can delete their uploaded thumbnails" ON storage.objects;
    CREATE POLICY "Users can delete their uploaded thumbnails"
    ON storage.objects FOR DELETE
    TO authenticated
    USING (
      bucket_id = 'campaign-thumbnails' AND
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

    DROP POLICY IF EXISTS "Users can delete their character avatars" ON storage.objects;
    CREATE POLICY "Users can delete their character avatars"
    ON storage.objects FOR DELETE
    TO authenticated
    USING (
      bucket_id = 'character-avatars' AND
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

    DROP POLICY IF EXISTS "Users can delete their secure assets" ON storage.objects;
    CREATE POLICY "Users can delete their secure assets"
    ON storage.objects FOR DELETE
    TO authenticated
    USING (
      bucket_id = 'campaign-assets-secure' AND
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
