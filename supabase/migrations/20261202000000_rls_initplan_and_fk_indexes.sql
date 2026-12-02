-- ==============================================================================
-- Migration: 20261202000000_rls_initplan_and_fk_indexes.sql
-- Description: Performance fixes reported by the Supabase advisors.
--   1. Wrap auth.uid() in (select ...) so RLS policies evaluate it once per
--      statement instead of once per row (lint 0003_auth_rls_initplan).
--   2. Add a covering index for user_recovery_codes.user_id
--      (lint 0001_unindexed_foreign_keys); the RLS policy filters on it.
-- ==============================================================================

BEGIN;

-- 1. profiles: insert own profile
DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile"
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = id);

-- 2. profiles: update own profile
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = id)
  WITH CHECK ((select auth.uid()) = id);

-- 3. user_recovery_codes: owner-only access
--    Restricted to the authenticated role (previously PUBLIC) and given an
--    explicit WITH CHECK; anon never matched anyway since auth.uid() is NULL.
DROP POLICY IF EXISTS "Users can only manage their own recovery codes" ON public.user_recovery_codes;
CREATE POLICY "Users can only manage their own recovery codes"
  ON public.user_recovery_codes
  FOR ALL
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

-- 4. Covering index for the user_recovery_codes.user_id foreign key
CREATE INDEX IF NOT EXISTS idx_user_recovery_codes_user_id
  ON public.user_recovery_codes (user_id);

COMMIT;
