-- ==============================================================================
-- Migration: 20261122000000_e2ee_and_vaults.sql
-- Description: End-to-End Encryption (E2EE), Post-Quantum Key Vaults,
--              Campaign Key Distribution, Campaign-Granular Social Recovery,
--              and Device Handshake requests.
-- ==============================================================================

-- 1. Profiles: Add Hybrid Public Key Columns
ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS public_key_x25519 TEXT,
ADD COLUMN IF NOT EXISTS public_key_mlkem TEXT,
ADD COLUMN IF NOT EXISTS key_version INTEGER DEFAULT 1;

-- 2. User Key Vaults (Argon2id password, Passkey PRF, Recovery Seed, Blinded Escrow)
CREATE TABLE IF NOT EXISTS public.user_key_vaults (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  vault_type TEXT NOT NULL CHECK (vault_type IN ('password_argon2id', 'passkey_prf', 'recovery_seed', 'blinded_escrow')),
  encrypted_private_key TEXT NOT NULL,
  kdf_salt TEXT NOT NULL,
  kdf_iterations INTEGER DEFAULT 3,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(user_id, vault_type)
);

ALTER TABLE public.user_key_vaults ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Nutzer verwalten ausschliesslich eigene Key Vaults" ON public.user_key_vaults;
CREATE POLICY "Nutzer verwalten ausschliesslich eigene Key Vaults"
ON public.user_key_vaults FOR ALL
TO authenticated
USING ((SELECT auth.uid()) = user_id)
WITH CHECK ((SELECT auth.uid()) = user_id);

-- 3. Campaign Master Keys (Encrypted per member with Hybrid Public Key)
CREATE TABLE IF NOT EXISTS public.campaign_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID REFERENCES public.campaigns(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  encrypted_campaign_key TEXT NOT NULL,
  key_version INTEGER DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(campaign_id, user_id, key_version)
);

ALTER TABLE public.campaign_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Nutzer laden eigene Kampagnenschluessel" ON public.campaign_keys;
CREATE POLICY "Nutzer laden eigene Kampagnenschluessel"
ON public.campaign_keys FOR SELECT
TO authenticated
USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Mitglieder duerfen Schluessel fuer Mitspieler eintragen" ON public.campaign_keys;
CREATE POLICY "Mitglieder duerfen Schluessel fuer Mitspieler eintragen"
ON public.campaign_keys FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.campaign_members
    WHERE campaign_members.campaign_id = campaign_keys.campaign_id
    AND campaign_members.user_id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS "Nutzer koennen eigene Schluessel aktualisieren" ON public.campaign_keys;
CREATE POLICY "Nutzer koennen eigene Schluessel aktualisieren"
ON public.campaign_keys FOR UPDATE
TO authenticated
USING ((SELECT auth.uid()) = user_id)
WITH CHECK ((SELECT auth.uid()) = user_id);

-- 4. Campaign-Granular Social Recovery Settings
CREATE TABLE IF NOT EXISTS public.campaign_social_recovery_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID REFERENCES public.campaigns(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  is_enabled BOOLEAN DEFAULT false,
  threshold_k INTEGER DEFAULT 3,
  total_shards_n INTEGER DEFAULT 5,
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(campaign_id, user_id)
);

ALTER TABLE public.campaign_social_recovery_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Nutzer steuern eigene Social Recovery Einstellungen" ON public.campaign_social_recovery_settings;
CREATE POLICY "Nutzer steuern eigene Social Recovery Einstellungen"
ON public.campaign_social_recovery_settings FOR ALL
TO authenticated
USING ((SELECT auth.uid()) = user_id)
WITH CHECK ((SELECT auth.uid()) = user_id);

-- 5. Campaign Social Recovery Shards (Encrypted for trustees)
CREATE TABLE IF NOT EXISTS public.campaign_social_recovery_shards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID REFERENCES public.campaigns(id) ON DELETE CASCADE NOT NULL,
  owner_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  trustee_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  encrypted_shard TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(campaign_id, owner_user_id, trustee_user_id)
);

ALTER TABLE public.campaign_social_recovery_shards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owner verwaltet eigene Shards" ON public.campaign_social_recovery_shards;
CREATE POLICY "Owner verwaltet eigene Shards"
ON public.campaign_social_recovery_shards FOR ALL
TO authenticated
USING ((SELECT auth.uid()) = owner_user_id)
WITH CHECK ((SELECT auth.uid()) = owner_user_id);

DROP POLICY IF EXISTS "Treuhaender duerfen ihnen zugewiesene Shards lesen" ON public.campaign_social_recovery_shards;
CREATE POLICY "Treuhaender duerfen ihnen zugewiesene Shards lesen"
ON public.campaign_social_recovery_shards FOR SELECT
TO authenticated
USING ((SELECT auth.uid()) = trustee_user_id);

-- 6. Device Handshake Sessions (Multi-Device Verification)
CREATE TABLE IF NOT EXISTS public.device_handshake_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  ephemeral_public_key TEXT NOT NULL,
  encrypted_payload TEXT,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
  expires_at TIMESTAMPTZ DEFAULT (now() + interval '10 minutes'),
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.device_handshake_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Nutzer verwaltet eigene Handshakes" ON public.device_handshake_requests;
CREATE POLICY "Nutzer verwaltet eigene Handshakes"
ON public.device_handshake_requests FOR ALL
TO authenticated
USING ((SELECT auth.uid()) = user_id)
WITH CHECK ((SELECT auth.uid()) = user_id);

-- 7. Campaign Messages (E2EE Chat & Dice Rolls)
CREATE TABLE IF NOT EXISTS public.campaign_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID REFERENCES public.campaigns(id) ON DELETE CASCADE NOT NULL,
  sender_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  encrypted_content TEXT NOT NULL,
  iv TEXT NOT NULL,
  message_type TEXT DEFAULT 'chat' CHECK (message_type IN ('chat', 'roll', 'handout')),
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.campaign_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Kampagnenmitglieder sehen Nachrichten" ON public.campaign_messages;
CREATE POLICY "Kampagnenmitglieder sehen Nachrichten"
ON public.campaign_messages FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.campaign_members
    WHERE campaign_members.campaign_id = campaign_messages.campaign_id
    AND campaign_members.user_id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS "Kampagnenmitglieder koennen Nachrichten senden" ON public.campaign_messages;
CREATE POLICY "Kampagnenmitglieder koennen Nachrichten senden"
ON public.campaign_messages FOR INSERT
TO authenticated
WITH CHECK (
  sender_id = (SELECT auth.uid()) AND
  EXISTS (
    SELECT 1 FROM public.campaign_members
    WHERE campaign_members.campaign_id = campaign_messages.campaign_id
    AND campaign_members.user_id = (SELECT auth.uid())
  )
);

-- 8. Campaign Secrets (E2EE DM-Only Notes & Encounters)
CREATE TABLE IF NOT EXISTS public.campaign_secrets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID REFERENCES public.campaigns(id) ON DELETE CASCADE NOT NULL,
  creator_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  title TEXT NOT NULL,
  encrypted_content TEXT NOT NULL,
  iv TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.campaign_secrets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Spielleiter und Owner verwalten Geheimnisse" ON public.campaign_secrets;
CREATE POLICY "Spielleiter und Owner verwalten Geheimnisse"
ON public.campaign_secrets FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.campaign_members
    WHERE campaign_members.campaign_id = campaign_secrets.campaign_id
    AND campaign_members.user_id = (SELECT auth.uid())
    AND campaign_members.role IN ('owner', 'co_owner', 'dm')
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.campaign_members
    WHERE campaign_members.campaign_id = campaign_secrets.campaign_id
    AND campaign_members.user_id = (SELECT auth.uid())
    AND campaign_members.role IN ('owner', 'co_owner', 'dm')
  )
);

-- Notify PostgREST to reload schema
NOTIFY pgrst, 'reload schema';
