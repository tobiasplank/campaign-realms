/**
 * The versioned parts of the application (plan
 * 20261221_plan_next_stage/01_versioning.md, section 2): what they are called
 * and which files belong to them. The pull request check reads this list to
 * find the parts a change touches; a campaign module or ribbon area without a
 * part fails `pnpm check`.
 *
 * The longest matching path decides, so a file or folder inside another
 * part's folder can be listed on its own. Paths ending with `/` are folders.
 * Only types are imported: the build scripts load this file with Node.
 */
import type { CampaignModuleId, RibbonArea } from '../campaign/modules';

/** Members see modules, areas and characters; core and tools only appear in the admin console (decision D9) */
export const PART_GROUPS = ['modules', 'areas', 'characters', 'core', 'tools'] as const;
export type PartGroup = (typeof PART_GROUPS)[number];

interface PartDefinition {
  group: PartGroup;
  /** i18n key of the display name */
  nameKey: `versions.parts.${string}`;
  paths: readonly string[];
}

const CAMPAIGN = 'src/pages/campaigns/[publicId]';
const CAMPAIGN_API = 'src/pages/api/campaigns/[id]';

export const PARTS = {
  codex: {
    group: 'modules',
    nameKey: 'versions.parts.codex',
    paths: [
      'src/components/codex/',
      'src/components/mentions/',
      'src/lib/mentions/',
      'src/lib/textFragments/',
      'src/lib/wiki/',
      `${CAMPAIGN}/codex.astro`,
      `${CAMPAIGN_API}/wiki-editors.ts`,
      `${CAMPAIGN_API}/wiki-reads.ts`,
    ],
  },
  encounters: {
    group: 'modules',
    nameKey: 'versions.parts.encounters',
    paths: [
      'src/components/encounters/',
      'src/lib/encounters/',
      `${CAMPAIGN}/encounters.astro`,
      `${CAMPAIGN}/encounters/`,
      `${CAMPAIGN}/fight.astro`,
      `${CAMPAIGN_API}/encounter-settings.ts`,
      `${CAMPAIGN_API}/encounters.ts`,
    ],
  },
  journal: {
    group: 'modules',
    nameKey: 'versions.parts.journal',
    paths: [
      'src/components/campaign/cockpit/CockpitNotes.tsx',
      'src/components/journal/',
      'src/lib/journal/',
      'src/pages/api/journal/',
      `${CAMPAIGN}/journal.astro`,
      `${CAMPAIGN_API}/journal.ts`,
    ],
  },
  planning: {
    group: 'modules',
    nameKey: 'versions.parts.planning',
    paths: [
      'src/components/campaign/cockpit/CockpitPlan.tsx',
      'src/components/planning/',
      'src/lib/planning/',
      `${CAMPAIGN}/planning.astro`,
      `${CAMPAIGN_API}/planning-live.ts`,
    ],
  },
  quests: {
    group: 'modules',
    nameKey: 'versions.parts.quests',
    paths: [
      'src/components/paper/',
      'src/components/quests/',
      'src/lib/paper/',
      'src/lib/quests/',
      'src/styles/paper.css',
      'src/styles/quests.css',
      `${CAMPAIGN}/quests.astro`,
      `${CAMPAIGN_API}/quest-acceptances.ts`,
      `${CAMPAIGN_API}/quest-status.ts`,
    ],
  },
  shops: {
    group: 'modules',
    nameKey: 'versions.parts.shops',
    paths: ['src/components/shops/', 'src/lib/shops/', `${CAMPAIGN}/shops.astro`, `${CAMPAIGN_API}/shop-event.ts`],
  },
  dashboard: {
    group: 'areas',
    nameKey: 'versions.parts.dashboard',
    paths: [
      'src/components/campaign/CampaignCard.astro',
      'src/components/campaign/dashboard/',
      'src/components/campaign/welcome/',
      'src/components/campaign/wizard/',
      'src/components/campaign/workspace/',
      'src/layouts/CampaignAreaLayout.astro',
      'src/layouts/CampaignWorkspaceLayout.astro',
      'src/lib/campaign/campaign.ts',
      'src/lib/campaign/dashboard.ts',
      'src/lib/campaign/modules.ts',
      'src/lib/campaign/readiness.ts',
      'src/lib/campaign/sessionTimer.ts',
      'src/lib/campaign/sessionsClient.ts',
      'src/lib/campaign/units.ts',
      'src/lib/campaign/wizard.ts',
      'src/pages/api/campaigns/create.ts',
      'src/pages/api/campaigns/mine.ts',
      'src/pages/api/campaigns/upload-thumbnail.ts',
      'src/pages/campaigns/new.astro',
      'src/pages/dashboard.astro',
      `${CAMPAIGN}/index.astro`,
      `${CAMPAIGN}/settings.astro`,
      `${CAMPAIGN}/welcome.astro`,
      `${CAMPAIGN_API}/dashboard.ts`,
      `${CAMPAIGN_API}/sessions.ts`,
      `${CAMPAIGN_API}/settings.ts`,
    ],
  },
  players: {
    group: 'areas',
    nameKey: 'versions.parts.players',
    paths: [
      'src/components/campaign/crowns/',
      'src/components/campaign/invites/',
      'src/components/campaign/players/',
      'src/components/campaign/workspace/CampaignCharacters.tsx',
      'src/components/campaign/workspace/CampaignNpcs.tsx',
      'src/components/campaign/workspace/CampaignParties.tsx',
      'src/lib/campaign/characterCards.ts',
      'src/lib/campaign/crownRequests.ts',
      'src/lib/campaign/crowns.ts',
      'src/lib/campaign/invites.ts',
      'src/lib/campaign/memberRoles.ts',
      'src/lib/campaign/parties.ts',
      'src/lib/campaign/players.ts',
      'src/lib/campaign/roles.ts',
      'src/lib/campaign/roster.ts',
      'src/lib/npcs/',
      'src/lib/rbac.ts',
      'src/lib/ui/invite-redeem.ts',
      'src/pages/api/invites/',
      'src/pages/campaigns/join.astro',
      'src/pages/join/',
      `${CAMPAIGN}/players/`,
      `${CAMPAIGN_API}/characters.ts`,
      `${CAMPAIGN_API}/invites/`,
      `${CAMPAIGN_API}/crowns.ts`,
      `${CAMPAIGN_API}/members.ts`,
      `${CAMPAIGN_API}/npcs/`,
      `${CAMPAIGN_API}/owner.ts`,
      `${CAMPAIGN_API}/parties.ts`,
      `${CAMPAIGN_API}/proposals.ts`,
      `${CAMPAIGN_API}/roster.ts`,
    ],
  },
  world: {
    group: 'areas',
    nameKey: 'versions.parts.world',
    paths: [
      'src/components/calendar/',
      'src/components/campaign/cockpit/CockpitWhereabouts.tsx',
      'src/components/world/',
      'src/lib/calendar/',
      'src/lib/world/',
      `${CAMPAIGN}/world.astro`,
    ],
  },
  logs: {
    group: 'areas',
    nameKey: 'versions.parts.logs',
    paths: ['src/components/campaign/logs/', 'src/lib/campaign/logs.ts', `${CAMPAIGN}/logs.astro`, `${CAMPAIGN_API}/logs/`],
  },
  content: {
    group: 'areas',
    nameKey: 'versions.parts.content',
    paths: [
      'src/components/catalog/',
      'src/components/content/',
      'src/lib/campaignContent/',
      'src/lib/catalog/',
      'src/pages/api/catalog/',
      'src/pages/catalog.astro',
      `${CAMPAIGN}/content/`,
      `${CAMPAIGN_API}/content/`,
      `${CAMPAIGN_API}/unlock-recipients.ts`,
    ],
  },
  streams: {
    group: 'areas',
    nameKey: 'versions.parts.streams',
    paths: [
      'src/components/campaign/cockpit/',
      'src/components/campaign/streams/',
      'src/components/play/RollLogButton.tsx',
      'src/components/play/RollStream.tsx',
      'src/components/play/useRollLog.ts',
      'src/lib/campaign/chat.ts',
      'src/lib/campaign/messages.ts',
      'src/lib/campaign/rollStream.ts',
      'src/lib/play/diceTray.ts',
      'src/lib/play/rollLog.ts',
      `${CAMPAIGN_API}/messages.ts`,
    ],
  },
  'character-sheet': {
    group: 'characters',
    nameKey: 'versions.parts.character-sheet',
    paths: [
      'src/components/character/',
      'src/components/play/',
      'src/lib/campaign/advancementStore.ts',
      'src/lib/campaign/advancements.ts',
      'src/lib/campaign/xpGifts.ts',
      'src/lib/characters/',
      'src/lib/companions/',
      'src/lib/play/',
      'src/lib/sheetSearch/',
      'src/pages/api/characters/',
      'src/pages/characters/',
      `${CAMPAIGN}/characters/`,
      `${CAMPAIGN_API}/advancement-notify.ts`,
    ],
  },
  'character-wizard': {
    group: 'characters',
    nameKey: 'versions.parts.character-wizard',
    paths: [
      'src/components/character/PremadeGallery.tsx',
      'src/components/character/conform/',
      'src/components/character/levelUp/',
      'src/components/character/wizard/',
      'src/data/premade/',
      'src/lib/campaign/rules.ts',
      'src/lib/characters/draftCampaign.ts',
      'src/lib/characters/wizardChecklist.ts',
      'src/lib/premade/',
      'src/pages/characters/[publicId]/conform.astro',
      'src/pages/characters/[publicId]/edit.astro',
      'src/pages/characters/[publicId]/level-up.astro',
      'src/pages/characters/new.astro',
      'src/pages/characters/premade.astro',
    ],
  },
  inventory: {
    group: 'characters',
    nameKey: 'versions.parts.inventory',
    paths: [
      'src/components/campaign/conditions/',
      'src/components/campaign/currency/',
      'src/components/campaign/distribution/',
      'src/components/campaign/shared/',
      'src/components/character/trades/',
      'src/components/character/useGiftBooking.ts',
      'src/components/character/useInventoryLedger.ts',
      'src/components/character/useItemCare.ts',
      'src/components/character/useRepairOffers.ts',
      'src/lib/campaign/currency.ts',
      'src/lib/campaign/currencyStore.ts',
      'src/lib/campaign/distribution.ts',
      'src/lib/campaign/inventory.ts',
      'src/lib/campaign/inventoryEntryCheck.ts',
      'src/lib/campaign/inventoryStore.ts',
      'src/lib/campaign/inventoryWire.ts',
      'src/lib/campaign/offerPicker.ts',
      'src/lib/campaign/startingEquipment.ts',
      'src/lib/campaign/tradeWire.ts',
      'src/lib/campaign/trades.ts',
      'src/lib/campaign/transferChecks.ts',
      'src/lib/items/',
      `${CAMPAIGN}/players/distribute.astro`,
      `${CAMPAIGN_API}/inventory.ts`,
      `${CAMPAIGN_API}/repair-offers.ts`,
      `${CAMPAIGN_API}/trades.ts`,
    ],
  },
  'rules-engine': {
    group: 'core',
    nameKey: 'versions.parts.rules-engine',
    paths: ['src/lib/rules/'],
  },
  'srd-content': {
    group: 'core',
    nameKey: 'versions.parts.srd-content',
    paths: [
      'src/components/admin/AdminSrdContent.tsx',
      'src/data/srd/',
      'src/data/trinkets.json',
      'src/lib/srd/',
      'src/pages/api/admin/srd.ts',
      'src/pages/api/srd/',
    ],
  },
  encryption: {
    group: 'core',
    nameKey: 'versions.parts.encryption',
    paths: [
      'src/components/campaign/workspace/AudienceAutomat.tsx',
      'src/components/campaign/workspace/CampaignKeyStatus.tsx',
      'src/components/campaign/workspace/KeyFingerprints.tsx',
      'src/components/identity/',
      'src/components/settings/KeyVaultSettingsTab.astro',
      'src/components/settings/OwnFingerprint.tsx',
      'src/components/settings/RecoverySeedRenewal.tsx',
      'src/lib/campaign/keys.ts',
      'src/lib/campaign/memberKeys.ts',
      'src/lib/crypto/',
      'src/pages/api/crypto/',
      `${CAMPAIGN_API}/keys.ts`,
      `${CAMPAIGN_API}/member-keys.ts`,
    ],
  },
  realtime: {
    group: 'core',
    nameKey: 'versions.parts.realtime',
    paths: ['src/lib/realtime/', 'src/pages/api/events.ts'],
  },
  accounts: {
    group: 'core',
    nameKey: 'versions.parts.accounts',
    paths: [
      'src/components/admin/',
      'src/components/auth/',
      'src/components/feedback/',
      'src/components/legal/',
      'src/components/releases/',
      'src/components/settings/',
      'src/layouts/AuthLayout.astro',
      'src/layouts/LegalLayout.astro',
      'src/legal/',
      'src/lib/audit.ts',
      'src/lib/auth/',
      'src/lib/feedback/',
      'src/lib/legal/',
      'src/lib/mail/',
      'src/lib/mfa/',
      'src/lib/notifications/',
      'src/lib/preferences.ts',
      'src/lib/releases/',
      'src/lib/settings.ts',
      'src/lib/storage/',
      'src/pages/admin.astro',
      'src/pages/api/admin/',
      'src/pages/api/auth/',
      'src/pages/api/bug-reports.ts',
      'src/pages/api/feedback.ts',
      'src/pages/api/notifications.ts',
      'src/pages/api/user/',
      'src/pages/imprint.astro',
      'src/pages/login.astro',
      'src/pages/login/',
      'src/pages/maintenance.astro',
      'src/pages/onboarding/',
      'src/pages/privacy.astro',
      'src/pages/register.astro',
      'src/pages/register/',
      'src/pages/versions.astro',
    ],
  },
  'design-system': {
    group: 'core',
    nameKey: 'versions.parts.design-system',
    paths: [
      'public/',
      'src/components/base/',
      'src/components/navigation/',
      'src/layouts/',
      'src/lib/appearance.ts',
      'src/lib/art/',
      'src/lib/icons/',
      'src/lib/images/',
      'src/lib/ui/',
      'src/pages/404.astro',
      'src/pages/dev/',
      'src/pages/index.astro',
      'src/styles/frames.generated.css',
      'src/styles/frames/',
    ],
  },
  assistant: {
    group: 'tools',
    nameKey: 'versions.parts.assistant',
    paths: [
      'mcp/',
      'src/components/campaign/assistant/',
      'src/components/settings/AssistantAccountSection.astro',
      'src/lib/campaign/assistant.ts',
      'src/lib/textImport/',
      'src/pages/assistant.astro',
      `${CAMPAIGN_API}/assistant.ts`,
    ],
  },
} as const satisfies Record<string, PartDefinition>;

export type PartId = keyof typeof PARTS;

const isPartId = (value: string): value is PartId => Object.hasOwn(PARTS, value);
export const PART_IDS: readonly PartId[] = Object.keys(PARTS).filter(isPartId);

/** Files every part uses; they count for the part that causes the change and need no entry of their own */
export const SHARED_PATHS: readonly string[] = [
  'src/data/releases/',
  'src/data/version-history.json',
  'src/data/versions.json',
  'src/env.d.ts',
  'src/i18n/',
  'src/lib/__tests__/',
  'src/lib/api/',
  'src/lib/assets.ts',
  'src/lib/campaign/__tests__/',
  'src/lib/http.ts',
  'src/lib/securityHeaders.ts',
  'src/lib/supabase.ts',
  'src/lib/validate.ts',
  'src/lib/versions/',
  'src/middleware.ts',
  'src/pages/api/assets/',
  'src/styles/global.css',
  'src/types/',
];

/** Part of each campaign module; null while the module is planned and has no usable state */
export const MODULE_PARTS: Record<CampaignModuleId, PartId | null> = {
  audio: null,
  battlemaps: null,
  codex: 'codex',
  encounters: 'encounters',
  handouts: null,
  journal: 'journal',
  planning: 'planning',
  quests: 'quests',
  shops: 'shops',
};

/** Part of each area the ribbon links to; the settings wizard belongs to the campaign's own pages */
export const AREA_PARTS: Record<RibbonArea, PartId> = {
  overview: 'dashboard',
  players: 'players',
  logs: 'logs',
  codex: 'codex',
  encounters: 'encounters',
  journal: 'journal',
  world: 'world',
  planning: 'planning',
  quests: 'quests',
  shops: 'shops',
  content: 'content',
  settings: 'dashboard',
};

const OWNERS: readonly { path: string; owner: PartId | 'shared' }[] = [
  ...PART_IDS.flatMap((id) => PARTS[id].paths.map((path) => ({ path, owner: id }))),
  ...SHARED_PATHS.map((path) => ({ path, owner: 'shared' as const })),
].sort((a, b) => b.path.length - a.path.length);

/** The part a repository file belongs to, `shared`, or null for files outside the application (scripts, database, configuration) */
export const ownerOf = (file: string): PartId | 'shared' | null =>
  OWNERS.find(({ path }) => (path.endsWith('/') ? file.startsWith(path) : file === path))?.owner ?? null;
