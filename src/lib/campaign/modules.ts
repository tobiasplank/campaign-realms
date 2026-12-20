/**
 * Campaign modules: single definition of the optional campaign features,
 * their icon and their i18n keys. Used by the dashboard, the workspace
 * ribbon, the campaign wizard and the admin console.
 */
import type { CampaignModules, Json } from '../../types/database.types';
import type { IconName } from '../icons/registry.generated';

export type CampaignModuleId = keyof CampaignModules;

/** Fixed campaign areas the ribbon links to (not modules) */
export type RibbonArea = 'overview' | 'players' | 'logs' | 'codex' | 'encounters' | 'journal' | 'world' | 'planning' | 'quests' | 'shops' | 'content' | 'settings';

/** Icon of each ribbon area; the module header of the area page shows the same one */
export const RIBBON_AREA_ICONS: Record<RibbonArea, IconName> = {
  overview: 'layout-dashboard',
  players: 'users',
  logs: 'scroll-text',
  codex: 'book-open',
  encounters: 'swords',
  journal: 'notebook',
  world: 'globe',
  planning: 'list-checks',
  quests: 'scroll-text',
  shops: 'store',
  content: 'book-open',
  settings: 'settings',
};

/**
 * Thematic icon of each area (own icons, src/lib/icons/custom.mjs), shown in
 * the medallion of the area's module header (plan 20261219, phase 5).
 */
export const AREA_EMBLEMS: Record<RibbonArea, IconName> = {
  overview: 'area-overview',
  players: 'area-players',
  logs: 'area-logs',
  codex: 'area-codex',
  encounters: 'area-encounters',
  journal: 'area-journal',
  world: 'area-world',
  planning: 'area-planning',
  quests: 'area-quests',
  shops: 'area-shops',
  content: 'area-content',
  settings: 'area-settings',
};

export const DEFAULT_CAMPAIGN_MODULES: CampaignModules = {
  battlemaps: true,
  audio: true,
  codex: true,
  handouts: true,
  encounters: true,
  journal: true,
  planning: true,
  quests: true,
  shops: true,
};

export interface CampaignModuleDefinition {
  id: CampaignModuleId;
  icon: IconName;
  /** i18n key of the display name */
  nameKey: string;
  /** i18n key of the description */
  descriptionKey: string;
  /**
   * False for modules that are planned but not built yet. Their flags stay
   * in CampaignModules (stored values remain valid), but no UI offers them;
   * setting this to true brings a module back everywhere.
   */
  available: boolean;
}

export const CAMPAIGN_MODULES: CampaignModuleDefinition[] = (
  [
    ['battlemaps', 'map', false],
    ['audio', 'music', false],
    ['codex', 'book-open', true],
    ['handouts', 'key', false],
    ['encounters', 'swords', true],
    ['journal', 'notebook', true],
    ['planning', 'list-checks', true],
    ['quests', 'scroll-text', true],
    ['shops', 'store', true],
  ] as const
).map(([id, icon, available]) => ({
  id,
  icon,
  nameKey: `campaignWizard.modules.${id}.name`,
  descriptionKey: `campaignWizard.modules.${id}.desc`,
  available,
}));

/** Modules the UI offers (wizard, settings, admin, previews) */
export const AVAILABLE_CAMPAIGN_MODULES = CAMPAIGN_MODULES.filter((module) => module.available);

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

/**
 * Module switches from a request body applied on `base` (audit WP-11): an
 * object with known module ids and boolean values only, else null.
 */
export function parseModulesInput(value: unknown, base: CampaignModules): CampaignModules | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const modules = { ...base };
  for (const [key, flag] of Object.entries(value)) {
    if (!(key in DEFAULT_CAMPAIGN_MODULES) || typeof flag !== 'boolean') return null;
    modules[key as CampaignModuleId] = flag;
  }
  return modules;
}
