/**
 * Campaign modules: single definition of the optional campaign features,
 * their icon and their i18n keys. Used by the dashboard, the campaign
 * menu, the campaign wizard and the admin console.
 */
import type { CampaignModules, Json } from '../../types/database.types';
import type { ArtId } from '../art/manifest.generated';
import type { IconName } from '../icons/registry.generated';

export type CampaignModuleId = keyof CampaignModules;

/** The areas of a campaign, each an entry of its menu (navigation.ts); `character` is the reader's own one */
export type CampaignArea =
  | 'overview'
  | 'character'
  | 'encounters'
  | 'table'
  | 'maps'
  | 'pictures'
  | 'quests'
  | 'journal'
  | 'documents'
  | 'shops'
  | 'planning'
  | 'world'
  | 'codex'
  | 'calendar'
  | 'characters'
  | 'npcs'
  | 'distribution'
  | 'members'
  | 'logs'
  | 'content'
  | 'settings';

/** The symbol of each area (own icons: src/lib/icons/custom.mjs), the same in the menu and on its page */
export const AREA_EMBLEMS: Record<CampaignArea, IconName> = {
  overview: 'area-overview',
  character: 'user',
  encounters: 'area-encounters',
  table: 'monitor',
  maps: 'area-maps',
  pictures: 'image',
  quests: 'area-quests',
  journal: 'area-journal',
  documents: 'area-documents',
  shops: 'area-shops',
  planning: 'area-planning',
  world: 'area-world',
  codex: 'area-codex',
  calendar: 'calendar',
  characters: 'area-players',
  npcs: 'users',
  distribution: 'package',
  members: 'user-check',
  logs: 'area-logs',
  content: 'area-content',
  settings: 'area-settings',
};

/** The painting behind the head of an area's page (ModuleHeader.astro); the overview shows the campaign's own cover */
export const AREA_PICTURES: Partial<Record<CampaignArea, ArtId>> = {
  encounters: 'event-combat',
  table: 'place-game-table',
  maps: 'place-map-table',
  pictures: 'place-easel',
  quests: 'place-notice-board',
  journal: 'place-writing-desk',
  documents: 'place-letters',
  shops: 'place-shop',
  planning: 'place-writing-desk',
  world: 'place-map-table',
  codex: 'place-library',
  calendar: 'place-observatory',
  characters: 'place-hearth',
  npcs: 'place-hearth',
  distribution: 'place-game-table',
  members: 'place-hearth',
  logs: 'place-writing-desk',
  content: 'place-library',
  settings: 'place-study',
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
  presentation: true,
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
    ['battlemaps', 'map', true],
    ['audio', 'music', false],
    ['codex', 'book-open', true],
    ['handouts', 'mail', true],
    ['encounters', 'swords', true],
    ['journal', 'notebook', true],
    ['planning', 'list-checks', true],
    ['quests', 'scroll-text', true],
    ['shops', 'store', true],
    ['presentation', 'eye', true],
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
