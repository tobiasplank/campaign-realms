-- ==============================================================================
-- Migration: 20261202100000_fix_campaign_rls_recursion.sql
-- Description: Fixes "infinite recursion detected in policy for relation
--   campaign_members" (42P17). The policies on campaign_members queried
--   campaign_members itself (directly and via campaigns), so every
--   RLS-protected read of campaigns or campaign_members failed for
--   authenticated users.
--
--   Membership checks move into SECURITY DEFINER helper functions in the
--   non-exposed schema "private". They run without RLS, which breaks the
--   recursion, and can only be used inside policies: the schema is not part
--   of the Data API (config.toml [api].schemas) and anon has no access.
--   Every helper evaluates auth.uid() itself, so a caller can only ask
--   about campaigns from their own perspective, except is_user_in_campaign,
--   which answers a yes/no question about another user (needed to check
--   key and shard recipients) and only for campaigns the caller belongs to.
-- ==============================================================================

BEGIN;

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

-- True if the current user owns the campaign or is listed in campaign_members.
CREATE OR REPLACE FUNCTION private.is_campaign_member(p_campaign_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.campaigns c
    WHERE c.id = p_campaign_id
      AND c.owner_id = (SELECT auth.uid())
  ) OR EXISTS (
    SELECT 1 FROM public.campaign_members m
    WHERE m.campaign_id = p_campaign_id
      AND m.user_id = (SELECT auth.uid())
  );
$$;

-- True if the current user holds one of the given roles in the campaign.
-- The campaign owner (campaigns.owner_id) counts as role 'owner'.
CREATE OR REPLACE FUNCTION private.has_campaign_role(p_campaign_id uuid, p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (
    'owner' = ANY (p_roles) AND EXISTS (
      SELECT 1 FROM public.campaigns c
      WHERE c.id = p_campaign_id
        AND c.owner_id = (SELECT auth.uid())
    )
  ) OR EXISTS (
    SELECT 1 FROM public.campaign_members m
    WHERE m.campaign_id = p_campaign_id
      AND m.user_id = (SELECT auth.uid())
      AND m.role = ANY (p_roles)
  );
$$;

-- True if p_user_id belongs to the campaign (owner or member). Only answers
-- for campaigns the current user belongs to; returns false otherwise.
CREATE OR REPLACE FUNCTION private.is_user_in_campaign(p_campaign_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.is_campaign_member(p_campaign_id) AND (
    EXISTS (
      SELECT 1 FROM public.campaigns c
      WHERE c.id = p_campaign_id
        AND c.owner_id = p_user_id
    ) OR EXISTS (
      SELECT 1 FROM public.campaign_members m
      WHERE m.campaign_id = p_campaign_id
        AND m.user_id = p_user_id
    )
  );
$$;

REVOKE ALL ON FUNCTION private.is_campaign_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.has_campaign_role(uuid, text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_user_in_campaign(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_campaign_member(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.has_campaign_role(uuid, text[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_user_in_campaign(uuid, uuid) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- campaigns
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Members can view active campaigns" ON public.campaigns;
CREATE POLICY "Members can view active campaigns"
  ON public.campaigns
  FOR SELECT
  TO authenticated
  USING (
    (is_suspended = false OR (SELECT auth.uid()) = owner_id)
    AND private.is_campaign_member(id)
  );

DROP POLICY IF EXISTS "Owners and Co-Owners can update campaigns" ON public.campaigns;
CREATE POLICY "Owners and Co-Owners can update campaigns"
  ON public.campaigns
  FOR UPDATE
  TO authenticated
  USING (private.has_campaign_role(id, ARRAY['owner', 'co_owner']))
  WITH CHECK (private.has_campaign_role(id, ARRAY['owner', 'co_owner']));

-- ------------------------------------------------------------------------------
-- campaign_members
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Members can view campaign roster" ON public.campaign_members;
CREATE POLICY "Members can view campaign roster"
  ON public.campaign_members
  FOR SELECT
  TO authenticated
  USING (private.is_campaign_member(campaign_id));

DROP POLICY IF EXISTS "Owners and co-owners can add members" ON public.campaign_members;
CREATE POLICY "Owners and co-owners can add members"
  ON public.campaign_members
  FOR INSERT
  TO authenticated
  WITH CHECK (private.has_campaign_role(campaign_id, ARRAY['owner', 'co_owner']));

DROP POLICY IF EXISTS "Owners and co-owners can update member roles" ON public.campaign_members;
CREATE POLICY "Owners and co-owners can update member roles"
  ON public.campaign_members
  FOR UPDATE
  TO authenticated
  USING (private.has_campaign_role(campaign_id, ARRAY['owner', 'co_owner']))
  WITH CHECK (private.has_campaign_role(campaign_id, ARRAY['owner', 'co_owner']));

DROP POLICY IF EXISTS "Members can leave or owners can remove" ON public.campaign_members;
CREATE POLICY "Members can leave or owners can remove"
  ON public.campaign_members
  FOR DELETE
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR private.has_campaign_role(campaign_id, ARRAY['owner', 'co_owner'])
  );

COMMIT;
