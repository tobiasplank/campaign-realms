-- ==============================================================================
-- Migration: Campaign Modules & Cover Storage Bucket
-- Description:
--   1. Adds modules JSONB column to public.campaigns with default core modules
--   2. Sets up campaign-thumbnails storage bucket with RLS policies
-- ==============================================================================

-- 1. Add modules JSONB column to public.campaigns
ALTER TABLE public.campaigns 
ADD COLUMN IF NOT EXISTS modules JSONB NOT NULL DEFAULT '{"battlemaps": true, "audio": true, "codex": true, "handouts": true}'::jsonb;

-- Index for searching or filtering enabled modules
CREATE INDEX IF NOT EXISTS idx_campaigns_modules ON public.campaigns USING gin (modules);

-- 2. Create Storage Bucket for Campaign Thumbnails (if storage schema exists)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'storage') THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'campaign-thumbnails',
      'campaign-thumbnails',
      true,
      5242880, -- 5 MB limit
      ARRAY['image/webp', 'image/jpeg', 'image/png']
    )
    ON CONFLICT (id) DO NOTHING;

    -- Note: RLS is already enabled by default on storage.objects in Supabase.
    -- Do not call ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY as storage.objects is owned by supabase_storage_admin.

    -- View policy: Authenticated users can list/view their own thumbnails in storage.objects
    -- Note: Public URL access does not require a SELECT policy on storage.objects.
    DROP POLICY IF EXISTS "Public read access for campaign thumbnails" ON storage.objects;
    DROP POLICY IF EXISTS "Users can view own campaign thumbnails" ON storage.objects;
    CREATE POLICY "Users can view own campaign thumbnails"
    ON storage.objects FOR SELECT
    TO authenticated
    USING (
      bucket_id = 'campaign-thumbnails' AND
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

    -- Insert policy: Authenticated users can upload thumbnails into their own user folder
    DROP POLICY IF EXISTS "Authenticated users can upload campaign thumbnails" ON storage.objects;
    CREATE POLICY "Authenticated users can upload campaign thumbnails"
    ON storage.objects FOR INSERT
    TO authenticated
    WITH CHECK (
      bucket_id = 'campaign-thumbnails' AND
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

    -- Update policy: Users can update their uploaded thumbnails in their own user folder
    DROP POLICY IF EXISTS "Users can update their uploaded thumbnails" ON storage.objects;
    CREATE POLICY "Users can update their uploaded thumbnails"
    ON storage.objects FOR UPDATE
    TO authenticated
    USING (
      bucket_id = 'campaign-thumbnails' AND
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

    -- Delete policy: Users can delete their uploaded thumbnails in their own user folder
    DROP POLICY IF EXISTS "Users can delete their uploaded thumbnails" ON storage.objects;
    CREATE POLICY "Users can delete their uploaded thumbnails"
    ON storage.objects FOR DELETE
    TO authenticated
    USING (
      bucket_id = 'campaign-thumbnails' AND
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );
  END IF;
END $$;

-- 3. Notify PostgREST to reload its schema cache immediately
NOTIFY pgrst, 'reload schema';
