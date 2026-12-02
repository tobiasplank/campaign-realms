/**
 * Maps a campaigns row from the generated Supabase types to the domain type.
 */
import type { Campaign, Tables } from '../../types/database.types';
import { parseCampaignModules } from './modules';

export const toCampaign = (row: Tables<'campaigns'>): Campaign => ({
  ...row,
  modules: parseCampaignModules(row.modules),
});
