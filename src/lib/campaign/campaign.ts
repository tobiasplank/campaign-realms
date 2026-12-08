/**
 * Maps a campaigns row from the generated Supabase types to the domain type.
 */
import { CAMPAIGN_IMAGE_USES, parseImageCrops } from '../images/crop';
import { toMessageRetentionMode, type Campaign, type Tables } from '../../types/database.types';
import { parseCampaignModules } from './modules';
import { parseCharacterRules } from './rules';

export const toCampaign = (row: Tables<'campaigns'>): Campaign => ({
  ...row,
  modules: parseCampaignModules(row.modules),
  character_rules: parseCharacterRules(row.character_rules),
  message_retention_mode: toMessageRetentionMode(row.message_retention_mode),
  log_retention_mode: toMessageRetentionMode(row.log_retention_mode),
  thumbnail_crops: parseImageCrops(row.thumbnail_crops, CAMPAIGN_IMAGE_USES),
});
