-- ==============================================================================
-- Migration: 20261202110000_e2ee_policy_hardening.sql
-- Description: Follow-up to 20261122000000_e2ee_and_vaults.sql.
--   1. Rename policies to English (project convention: code in English).
--   2. Membership checks use the private.* helpers from
--      20261202100000_fix_campaign_rls_recursion.sql.
--   3. campaign_keys: a key may only be distributed to a user who belongs to
--      the campaign (previously any user_id was accepted).
--   4. campaign_social_recovery_shards: one SELECT policy instead of two
--      permissive ones; trustees must belong to the campaign.
--   5. Covering indexes for unindexed foreign keys.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Plain renames (logic unchanged)
-- ------------------------------------------------------------------------------
ALTER POLICY "Nutzer verwalten ausschliesslich eigene Key Vaults"
  ON public.user_key_vaults
  RENAME TO "Users manage their own key vaults";

ALTER POLICY "Nutzer laden eigene Kampagnenschluessel"
  ON public.campaign_keys
  RENAME TO "Users can read their own campaign keys";

ALTER POLICY "Nutzer koennen eigene Schluessel aktualisieren"
  ON public.campaign_keys
  RENAME TO "Users can update their own campaign keys";

ALTER POLICY "Nutzer steuern eigene Social Recovery Einstellungen"
  ON public.campaign_social_recovery_settings
  RENAME TO "Users manage their own social recovery settings";

ALTER POLICY "Nutzer verwaltet eigene Handshakes"
  ON public.device_handshake_requests
  RENAME TO "Users manage their own device handshakes";

-- ------------------------------------------------------------------------------
-- 2. campaign_keys: distribute only to campaign members
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Mitglieder duerfen Schluessel fuer Mitspieler eintragen" ON public.campaign_keys;
DROP POLICY IF EXISTS "Members can distribute keys to campaign members" ON public.campaign_keys;
CREATE POLICY "Members can distribute keys to campaign members"
  ON public.campaign_keys
  FOR INSERT
  TO authenticated
  WITH CHECK (private.is_user_in_campaign(campaign_id, user_id));

-- ------------------------------------------------------------------------------
-- 3. campaign_messages
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Kampagnenmitglieder sehen Nachrichten" ON public.campaign_messages;
DROP POLICY IF EXISTS "Campaign members can read messages" ON public.campaign_messages;
CREATE POLICY "Campaign members can read messages"
  ON public.campaign_messages
  FOR SELECT
  TO authenticated
  USING (private.is_campaign_member(campaign_id));

DROP POLICY IF EXISTS "Kampagnenmitglieder koennen Nachrichten senden" ON public.campaign_messages;
DROP POLICY IF EXISTS "Campaign members can send messages" ON public.campaign_messages;
CREATE POLICY "Campaign members can send messages"
  ON public.campaign_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    sender_id = (SELECT auth.uid())
    AND private.is_campaign_member(campaign_id)
  );

-- ------------------------------------------------------------------------------
-- 4. campaign_secrets
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Spielleiter und Owner verwalten Geheimnisse" ON public.campaign_secrets;
DROP POLICY IF EXISTS "Owners, co-owners and DMs manage secrets" ON public.campaign_secrets;
CREATE POLICY "Owners, co-owners and DMs manage secrets"
  ON public.campaign_secrets
  FOR ALL
  TO authenticated
  USING (private.has_campaign_role(campaign_id, ARRAY['owner', 'co_owner', 'dm']))
  WITH CHECK (private.has_campaign_role(campaign_id, ARRAY['owner', 'co_owner', 'dm']));

-- ------------------------------------------------------------------------------
-- 5. campaign_social_recovery_shards
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Owner verwaltet eigene Shards" ON public.campaign_social_recovery_shards;
DROP POLICY IF EXISTS "Treuhaender duerfen ihnen zugewiesene Shards lesen" ON public.campaign_social_recovery_shards;

DROP POLICY IF EXISTS "Owners and trustees can read shards" ON public.campaign_social_recovery_shards;
CREATE POLICY "Owners and trustees can read shards"
  ON public.campaign_social_recovery_shards
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) IN (owner_user_id, trustee_user_id));

DROP POLICY IF EXISTS "Owners can create shards for campaign members" ON public.campaign_social_recovery_shards;
CREATE POLICY "Owners can create shards for campaign members"
  ON public.campaign_social_recovery_shards
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = owner_user_id
    AND private.is_user_in_campaign(campaign_id, trustee_user_id)
  );

DROP POLICY IF EXISTS "Owners can update their shards" ON public.campaign_social_recovery_shards;
CREATE POLICY "Owners can update their shards"
  ON public.campaign_social_recovery_shards
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = owner_user_id)
  WITH CHECK (
    (SELECT auth.uid()) = owner_user_id
    AND private.is_user_in_campaign(campaign_id, trustee_user_id)
  );

DROP POLICY IF EXISTS "Owners can delete their shards" ON public.campaign_social_recovery_shards;
CREATE POLICY "Owners can delete their shards"
  ON public.campaign_social_recovery_shards
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = owner_user_id);

-- ------------------------------------------------------------------------------
-- 6. Covering indexes for foreign keys
--    (campaign_id columns that lead a UNIQUE constraint are already covered)
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_campaign_keys_user_id
  ON public.campaign_keys (user_id);
CREATE INDEX IF NOT EXISTS idx_campaign_messages_campaign_created
  ON public.campaign_messages (campaign_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_campaign_messages_sender_id
  ON public.campaign_messages (sender_id);
CREATE INDEX IF NOT EXISTS idx_campaign_secrets_campaign_id
  ON public.campaign_secrets (campaign_id);
CREATE INDEX IF NOT EXISTS idx_campaign_secrets_creator_id
  ON public.campaign_secrets (creator_id);
CREATE INDEX IF NOT EXISTS idx_campaign_social_recovery_settings_user_id
  ON public.campaign_social_recovery_settings (user_id);
CREATE INDEX IF NOT EXISTS idx_campaign_social_recovery_shards_owner_user_id
  ON public.campaign_social_recovery_shards (owner_user_id);
CREATE INDEX IF NOT EXISTS idx_campaign_social_recovery_shards_trustee_user_id
  ON public.campaign_social_recovery_shards (trustee_user_id);
CREATE INDEX IF NOT EXISTS idx_device_handshake_requests_user_id
  ON public.device_handshake_requests (user_id);
CREATE INDEX IF NOT EXISTS idx_system_settings_updated_by
  ON public.system_settings (updated_by);

COMMIT;

NOTIFY pgrst, 'reload schema';
