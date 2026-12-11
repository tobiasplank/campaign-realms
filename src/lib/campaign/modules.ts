/**
 * Campaign modules: single definition of the optional campaign features,
 * their icon and their i18n keys. Used by the dashboard, the workspace
 * ribbon, the campaign wizard and the admin console.
 */
import type { CampaignModules, Json } from '../../types/database.types';
import type { IconName } from '../icons/registry.generated';

export type CampaignModuleId = keyof CampaignModules;

/** Fixed campaign areas the ribbon links to (not modules) */
export type RibbonArea = 'overview' | 'players' | 'logs' | 'codex' | 'encounters' | 'content' | 'settings';

export const DEFAULT_CAMPAIGN_MODULES: CampaignModules = {
  battlemaps: true,
  audio: true,
  codex: true,
  handouts: true,
  encounters: true,
};

export interface CampaignModuleDefinition {
  id: CampaignModuleId;
  icon: IconName;
  /** i18n key of the display name */
  nameKey: string;
  /** i18n key of the description */
  descriptionKey: string;
}

export const CAMPAIGN_MODULES: CampaignModuleDefinition[] = (
  [
    ['battlemaps', 'map'],
    ['audio', 'music'],
    ['codex', 'book-open'],
    ['handouts', 'key'],
    ['encounters', 'swords'],
  ] as const
).map(([id, icon]) => ({
  id,
  icon,
  nameKey: `campaignWizard.modules.${id}.name`,
  descriptionKey: `campaignWizard.modules.${id}.desc`,
}));

export const CAMPAIGN_MODULE_ICONS: Record<CampaignModuleId, IconName> = Object.fromEntries(
  CAMPAIGN_MODULES.map((module) => [module.id, module.icon])
) as Record<CampaignModuleId, IconName>;

/**
 * Reads the campaigns.modules jsonb column into CampaignModules. Unknown keys
 * are dropped and missing or non-boolean flags fall back to the defaults.
 */
export function parseCampaignModules(value: Json | null | undefined): CampaignModules {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const modules = { ...DEFAULT_CAMPAIGN_MODULES };
  for (const id of Object.keys(modules) as CampaignModuleId[]) {
    const flag = source[id];
    if (typeof flag === 'boolean') modules[id] = flag;
  }
  return modules;
}
