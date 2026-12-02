-- ==============================================================================
-- Migration: 20261121000000_private_storage_buckets_and_rls.sql
-- Description: Sets all storage buckets (campaign-thumbnails, character-avatars,
--              campaign-assets-secure) to PRIVATE (public = false).
--              Establishes strict authenticated-only access policies on storage.objects.
--              Anonymous visitors without a valid session cannot access assets.
-- ==============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets') THEN

    -- 1. Ensure all buckets are PRIVATE (no anonymous public CDN access)
    UPDATE storage.buckets
    SET public = false
    WHERE id IN ('campaign-thumbnails', 'character-avatars', 'campaign-assets-secure');

    -- Insert or update bucket definitions with private flag
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'campaign-thumbnails',
      'campaign-thumbnails',
      false,
      1048576, -- 1 MB
      ARRAY['image/webp', 'image/jpeg']
    )
    ON CONFLICT (id) DO UPDATE SET
      public = false,
      file_size_limit = 1048576,
      allowed_mime_types = ARRAY['image/webp', 'image/jpeg'];

    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'character-avatars',
      'character-avatars',
      false,
      524288, -- 512 KB
      ARRAY['image/webp', 'image/jpeg']
    )
    ON CONFLICT (id) DO UPDATE SET
      public = false,
      file_size_limit = 524288,
      allowed_mime_types = ARRAY['image/webp', 'image/jpeg'];

    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'campaign-assets-secure',
      'campaign-assets-secure',
      false,
      10485760, -- 10 MB
      ARRAY['image/webp', 'image/jpeg', 'application/octet-stream']
    )
    ON CONFLICT (id) DO UPDATE SET
      public = false,
      file_size_limit = 10485760,
      allowed_mime_types = ARRAY['image/webp', 'image/jpeg', 'application/octet-stream'];

    -- 2. Drop old public listing / viewing policies
    DROP POLICY IF EXISTS "Public read access for campaign thumbnails" ON storage.objects;
    DROP POLICY IF EXISTS "Public read access for character avatars" ON storage.objects;

    -- 3. SELECT POLICIES: Only authenticated users can access assets
    DROP POLICY IF EXISTS "Authenticated users can view campaign thumbnails" ON storage.objects;
    DROP POLICY IF EXISTS "Users can view own campaign thumbnails" ON storage.objects;
    CREATE POLICY "Authenticated users can view campaign thumbnails"
    ON storage.objects FOR SELECT
    TO authenticated
    USING (bucket_id = 'campaign-thumbnails');

    DROP POLICY IF EXISTS "Authenticated users can view character avatars" ON storage.objects;
    DROP POLICY IF EXISTS "Users can view own character avatars" ON storage.objects;
    CREATE POLICY "Authenticated users can view character avatars"
    ON storage.objects FOR SELECT
    TO authenticated
    USING (bucket_id = 'character-avatars');

    DROP POLICY IF EXISTS "Authenticated read access for secure assets" ON storage.objects;
    CREATE POLICY "Authenticated read access for secure assets"
    ON storage.objects FOR SELECT
    TO authenticated
    USING (
      bucket_id = 'campaign-assets-secure' AND
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

    -- 4. INSERT POLICIES: Users upload into their own folder: [user_id]/filename.ext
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

    -- 5. UPDATE POLICIES (for upserts within user's own folder)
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

    -- 6. DELETE POLICIES (Users can only delete their own files)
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
