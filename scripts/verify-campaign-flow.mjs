// @ts-check
import assert from 'node:assert';
import { en } from '../src/i18n/en.ts';
import { de } from '../src/i18n/de.ts';
import { canManageCampaign, isCampaignDm, isCampaignOwner, hasCampaignPermission, isPlatformAdmin, canCreateCampaign, canCreateCharacter } from '../src/lib/rbac.ts';

console.log('Starting Campaign Creation Wizard & DM Workspace Verification...');

// 1. Verify i18n Consistency
console.log('1. Verifying i18n dictionary structure & completeness...');
assert(en.campaignWizard, 'EN campaignWizard translation must exist');
assert(de.campaignWizard, 'DE campaignWizard translation must exist');
assert(en.dmWorkspace, 'EN dmWorkspace translation must exist');
assert(de.dmWorkspace, 'DE dmWorkspace translation must exist');
assert(en.campaignWorkspace, 'EN campaignWorkspace translation must exist');
assert(de.campaignWorkspace, 'DE campaignWorkspace translation must exist');
assert(en.admin.metricsSection, 'EN admin metricsSection must exist');
assert(de.admin.metricsSection, 'DE admin metricsSection must exist');
assert(en.dashboard.adminBannerTitle, 'EN dashboard adminBannerTitle must exist');
assert(de.dashboard.adminBannerTitle, 'DE dashboard adminBannerTitle must exist');
assert(en.dashboard.adminCampaignsNotice, 'EN dashboard adminCampaignsNotice must exist');
assert(de.dashboard.adminCampaignsNotice, 'DE dashboard adminCampaignsNotice must exist');
assert(en.dashboard.adminCharactersNotice, 'EN dashboard adminCharactersNotice must exist');
assert(de.dashboard.adminCharactersNotice, 'DE dashboard adminCharactersNotice must exist');

assert.strictEqual(en.campaignWizard.steps.basicInfo, 'Basic Info');
assert.strictEqual(de.campaignWizard.steps.basicInfo, 'Basis-Informationen');
assert.strictEqual(en.campaignWizard.modules.battlemaps.name, 'Grid & Battlemaps');
assert.strictEqual(de.campaignWizard.modules.battlemaps.name, 'Grid & Battlemaps');
assert(de.campaignWizard.modules.handouts.desc.length > 10);
assert(en.dmWorkspace.sidebar.tabs.allChat, 'All Chat must exist in EN');
assert(de.dmWorkspace.sidebar.tabs.allChat, 'All Chat must exist in DE');

// 003-1 Role & Board terms
assert.strictEqual(en.roles.owner, 'Owner');
assert.strictEqual(de.roles.owner, 'Eigentümer');
assert.strictEqual(en.roles.dm, 'Dungeon Master');
assert.strictEqual(de.roles.dm, 'Spielleiter');
assert.strictEqual(en.roles.player, 'Player');
assert.strictEqual(de.roles.player, 'Spieler');
assert.strictEqual(en.nav.campaignRole, 'Campaign Role');
assert.strictEqual(de.nav.campaignRole, 'Kampagnen-Rolle');
assert.strictEqual(en.campaignWorkspace.topBar.boardTitle, 'Campaign Board');
assert.strictEqual(de.campaignWorkspace.topBar.boardTitle, 'Kampagnen-Board');

// Modules & Status i18n
assert.strictEqual(en.campaignCreation.modules.battlemaps.name, 'Grid & Battlemaps');
assert.strictEqual(de.campaignCreation.modules.battlemaps.name, 'Grid & Battlemaps');
assert.strictEqual(en.campaignWorkspace.moduleStatus.online, 'Online');
assert.strictEqual(de.campaignWorkspace.moduleStatus.online, 'Online');
assert.strictEqual(en.campaignWorkspace.moduleStatus.disabled, 'Disabled');
assert.strictEqual(de.campaignWorkspace.moduleStatus.disabled, 'Deaktiviert');
assert.strictEqual(en.campaignWorkspace.moduleStatus.pendingLaunch, 'Pending Launch');
assert.strictEqual(de.campaignWorkspace.moduleStatus.pendingLaunch, 'In Vorbereitung');

// Wizard Deletion & TOC i18n
assert.strictEqual(en.campaignWizard.steps.deletion, 'Delete Campaign');
assert.strictEqual(de.campaignWizard.steps.deletion, 'Kampagne löschen');
assert.strictEqual(en.campaignWizard.deletion.navLabel, 'Deletion');
assert.strictEqual(de.campaignWizard.deletion.navLabel, 'Löschung');
assert(en.campaignWizard.deletion.warning.length > 20);
assert(de.campaignWizard.deletion.warning.length > 20);
assert(en.campaignWizard.deletion.confirmPrompt.length > 10);
assert(de.campaignWizard.deletion.confirmPrompt.length > 10);

// Module Config & WIP Preview i18n
assert(en.campaignWizard.moduleConfig.wipBadge, 'EN wipBadge must exist');
assert(de.campaignWizard.moduleConfig.wipBadge, 'DE wipBadge must exist');
assert(en.campaignWizard.moduleConfig.battlemaps.setting1Title, 'EN battlemaps setting1Title must exist');
assert(de.campaignWizard.moduleConfig.battlemaps.setting1Title, 'DE battlemaps setting1Title must exist');
console.log('  [ok] i18n keys for wizard & Campaign Board verified.');

// 2. Verify RBAC Permissions
console.log('2. Verifying RBAC permission rules...');
assert.strictEqual(canManageCampaign('owner'), true, 'Owner can manage campaign');
assert.strictEqual(canManageCampaign('co_owner'), true, 'Co-owner can manage campaign');
assert.strictEqual(canManageCampaign('dm'), false, 'DM cannot manage campaign root settings');
assert.strictEqual(canManageCampaign('player'), false, 'Player cannot manage campaign settings');
assert.strictEqual(canManageCampaign('guest'), false, 'Guest cannot manage campaign settings');

assert.strictEqual(isCampaignDm('owner'), true, 'Owner has DM powers');
assert.strictEqual(isCampaignDm('co_owner'), true, 'Co-owner has DM powers');
assert.strictEqual(isCampaignDm('dm'), true, 'DM has DM powers');
assert.strictEqual(isCampaignDm('player'), false, 'Player is not DM');

assert.strictEqual(hasCampaignPermission('owner', 'manage_modules'), true);
assert.strictEqual(hasCampaignPermission('co_owner', 'manage_modules'), true);
assert.strictEqual(hasCampaignPermission('dm', 'manage_modules'), false);
assert.strictEqual(hasCampaignPermission('player', 'party_chat'), true);

// Owner-only deletion assertion
assert.strictEqual(isCampaignOwner('owner'), true, 'Only owner can delete campaign');
assert.strictEqual(isCampaignOwner('co_owner'), false, 'Co-owner cannot delete campaign');
assert.strictEqual(isCampaignOwner('dm'), false, 'DM cannot delete campaign');
assert.strictEqual(isCampaignOwner('player'), false, 'Player cannot delete campaign');

// Admin restriction assertions (Admins do not play or create campaigns/characters)
assert.strictEqual(isPlatformAdmin({ isAdmin: true }), true);
assert.strictEqual(isPlatformAdmin({ isAdmin: false }), false);
assert.strictEqual(canCreateCampaign({ isAdmin: true }), false, 'Admin cannot create campaigns');
assert.strictEqual(canCreateCampaign({ isAdmin: false }), true, 'Player can create campaigns');
assert.strictEqual(canCreateCharacter({ isAdmin: true }), false, 'Admin cannot create characters');
assert.strictEqual(canCreateCharacter({ isAdmin: false }), true, 'Player can create characters');
console.log('  [ok] RBAC hierarchy, admin restrictions, and permission gates verified.');

// 3. Verify Campaign Title & Module Validation logic
console.log('3. Verifying payload validation boundary tests...');

/** @param {unknown} title */
function validateTitle(title) {
  const trimmed = typeof title === 'string' ? title.trim() : '';
  if (!trimmed || trimmed.length < 3 || trimmed.length > 60) {
    return false;
  }
  return true;
}

assert.strictEqual(validateTitle(''), false, 'Empty title fails');
assert.strictEqual(validateTitle('  ab  '), false, 'Title under 3 chars fails');
assert.strictEqual(validateTitle('The Lost Mine'), true, 'Valid title passes');
assert.strictEqual(validateTitle('A'.repeat(60)), true, '60 char title passes');
assert.strictEqual(validateTitle('A'.repeat(61)), false, '61 char title fails');

/** @param {any} input */
function normalizeModules(input) {
  return {
    battlemaps: typeof input?.battlemaps === 'boolean' ? input.battlemaps : true,
    audio: typeof input?.audio === 'boolean' ? input.audio : true,
    codex: typeof input?.codex === 'boolean' ? input.codex : true,
    handouts: typeof input?.handouts === 'boolean' ? input.handouts : true,
  };
}

const defaultMods = normalizeModules(undefined);
assert.deepStrictEqual(defaultMods, {
  battlemaps: true,
  audio: true,
  codex: true,
  handouts: true,
}, 'Default modules are all enabled');

const customMods = normalizeModules({ audio: false, codex: true });
assert.deepStrictEqual(customMods, {
  battlemaps: true,
  audio: false,
  codex: true,
  handouts: true,
}, 'Custom modules reflect overrides');
console.log('  [ok] Boundary and module normalization checks passed.');

console.log('All verification tests passed successfully!');
