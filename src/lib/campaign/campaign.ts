/**
 * Maps a campaigns row from the generated Supabase types to the domain type.
 */
import { toMessageRetentionMode, type Campaign, type Tables } from '../../types/database.types';
import { parseCampaignModules } from './modules';
import { parseCharacterRules } from './rules';

export const toCampaign = (row: Tables<'campaigns'>): Campaign => ({
  ...row,
  modules: parseCampaignModules(row.modules),
  character_rules: parseCharacterRules(row.character_rules),
  message_retention_mode: toMessageRetentionMode(row.message_retention_mode),
});
