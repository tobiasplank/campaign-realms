-- ==============================================================================
-- Migration: 20261204141000_character_rules_check_for_service_role.sql
--   Fix for phase 8f: the check constraint campaigns_character_rules_valid
--   calls private.valid_character_rules, which only `authenticated` could
--   execute. Campaign creation writes with the service role
--   (src/pages/api/campaigns/create.ts) and failed with "permission denied
--   for function valid_character_rules".
-- ==============================================================================

grant execute on function private.valid_character_rules(jsonb) to service_role;
