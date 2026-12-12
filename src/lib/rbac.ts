import type { CampaignRole } from '../types/database.types';

export type { CampaignRole };

export type CampaignAction =
  | 'delete_campaign'
  | 'archive_campaign'
  | 'manage_settings'
  | 'manage_members'
  | 'assign_dm'
  | 'assign_co_owner'
  | 'manage_modules'
  | 'manage_encounters'
  | 'manage_npcs'
  | 'manage_maps'
  | 'view_dm_notes'
  | 'view_player_character_sheets'
  | 'participate_session'
  | 'link_character'
  | 'party_chat'
  | 'roll_dice'
  | 'view_public_logs'
  | 'view_campaign_overview';

export const ROLE_HIERARCHY: Record<CampaignRole, number> = {
  owner: 1,
  co_owner: 2,
  dm: 3,
  player: 4,
  guest: 5,
};

export const CAMPAIGN_ROLE_PERMISSIONS: Record<CampaignRole, readonly CampaignAction[]> = {
  owner: [
    'delete_campaign',
    'archive_campaign',
    'manage_settings',
    'manage_members',
    'assign_dm',
    'assign_co_owner',
    'manage_modules',
    'manage_encounters',
    'manage_npcs',
    'manage_maps',
    'view_dm_notes',
    'view_player_character_sheets',
    'participate_session',
    'link_character',
    'party_chat',
    'roll_dice',
    'view_public_logs',
    'view_campaign_overview',
  ],
  co_owner: [
    'archive_campaign',
    'manage_settings',
    'manage_members',
    'assign_dm',
    'manage_modules',
    'manage_encounters',
    'manage_npcs',
    'manage_maps',
    'view_dm_notes',
    'view_player_character_sheets',
    'participate_session',
    'link_character',
    'party_chat',
    'roll_dice',
    'view_public_logs',
    'view_campaign_overview',
  ],
  dm: [
    'manage_encounters',
    'manage_npcs',
    'manage_maps',
    'view_dm_notes',
    'view_player_character_sheets',
    'participate_session',
    'link_character',
    'party_chat',
    'roll_dice',
    'view_public_logs',
    'view_campaign_overview',
  ],
  player: [
    'participate_session',
    'link_character',
    'party_chat',
    'roll_dice',
    'view_public_logs',
    'view_campaign_overview',
  ],
  guest: [
    'view_public_logs',
    'view_campaign_overview',
  ],
} as const;

/**
 * Checks if a given campaign role possesses a specific action permission.
 */
export function hasCampaignPermission(
  role: CampaignRole | null | undefined,
  action: CampaignAction
): boolean {
  if (!role) return false;
  const permissions = CAMPAIGN_ROLE_PERMISSIONS[role];
  return permissions ? permissions.includes(action) : false;
}

/**
 * Returns true if the role can modify general campaign settings and module options (owner or co_owner).
 */
export function canManageCampaign(role: CampaignRole | null | undefined): boolean {
  return role === 'owner' || role === 'co_owner';
}

/**
 * Returns true if the role is the primary campaign owner.
 */
export function isCampaignOwner(role: CampaignRole | null | undefined): boolean {
  return role === 'owner';
}

/**
 * Returns true if the role has game master powers in the campaign (owner, co_owner, or dm).
 */
export function isCampaignDm(role: CampaignRole | null | undefined): boolean {
  return role === 'owner' || role === 'co_owner' || role === 'dm';
}

/**
 * Returns true if the user has global platform administrator status.
 */
/** Roles that may bring characters into a campaign (guests watch only) */
export function canBringCharacters(role: CampaignRole | null | undefined): boolean {
  return role === 'owner' || role === 'co_owner' || role === 'dm' || role === 'player';
}

export function isPlatformAdmin(user: { isAdmin?: boolean } | null | undefined): boolean {
  return Boolean(user && user.isAdmin === true);
}

/**
 * Returns true if the user is allowed to create campaigns (regular authenticated users, not global admins).
 */
export function canCreateCampaign(user: { isAdmin?: boolean } | null | undefined): boolean {
  if (!user) return false;
  return !user.isAdmin;
}

/**
 * Returns true if the user is allowed to create characters (regular authenticated users, not global admins).
 */
export function canCreateCharacter(user: { isAdmin?: boolean } | null | undefined): boolean {
  if (!user) return false;
  return !user.isAdmin;
}

/**
 * Returns true if the user account is globally banned.
 */
export function isUserBanned(user: { isBanned?: boolean } | null | undefined): boolean {
  return Boolean(user && user.isBanned === true);
}

/**
 * Returns numeric hierarchy weight (1 = highest, 5 = lowest).
 */
export function getRoleHierarchy(role: CampaignRole): number {
  return ROLE_HIERARCHY[role] ?? 99;
}

/**
 * Evaluates whether an actor role can modify or reassign another member's role.
 * - Owner can reassign any role except creating a second owner.
 * - Co-owner can manage DMs, Players, and Guests, but cannot touch Owner or Co-owners.
 */
export function canModifyMemberRole(
  actorRole: CampaignRole,
  targetCurrentRole: CampaignRole,
  targetNewRole: CampaignRole
): boolean {
  // If target is owner, no one (not even co-owner) can change their role through member management
  if (targetCurrentRole === 'owner') {
    return false;
  }

  // Only owner can assign owner role (transfer of ownership is a separate flow)
  if (targetNewRole === 'owner') {
    return false;
  }

  // Owner can manage all other roles
  if (actorRole === 'owner') {
    return true;
  }

  // Co-owner can only manage roles strictly below co-owner (dm, player, guest)
  if (actorRole === 'co_owner') {
    if (targetCurrentRole === 'co_owner' || targetNewRole === 'co_owner') {
      return false;
    }
    return true;
  }

  return false;
}
