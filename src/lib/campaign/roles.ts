/**
 * Presentation data for campaign roles (icon and i18n key).
 * Permissions live in src/lib/rbac.ts.
 */
import type { CampaignRole, InviteRole } from '../../types/database.types';
import { DM_ROLES } from '../rbac';
import type { IconName } from '../icons/registry.generated';

export const CAMPAIGN_ROLE_ICONS: Record<CampaignRole, IconName> = {
  owner: 'crown',
  co_owner: 'swords',
  dm: 'shield',
  player: 'dices',
  guest: 'eye',
};

/** i18n key of a role's display name, e.g. roles.co_owner */
export const roleNameKey = (role: CampaignRole): string => `roles.${role}`;

const CAMPAIGN_ROLES: readonly CampaignRole[] = ['owner', 'co_owner', 'dm', 'player', 'guest'];
const INVITE_ROLE_VALUES: readonly InviteRole[] = ['dm', 'player', 'guest'];

/**
 * Narrows a role read from the database (text column with a CHECK constraint)
 * to CampaignRole; returns null for anything unexpected.
 */
export const toCampaignRole = (value: unknown): CampaignRole | null => CAMPAIGN_ROLES.find((role) => role === value) ?? null;

/**
 * The role of a member. `campaigns.owner_id` decides who the owner is; the
 * member row gives every other role. Null: not a member.
 */
export const campaignRoleOf = (ownerId: string, userId: string, memberRole: unknown): CampaignRole | null => (ownerId === userId ? 'owner' : toCampaignRole(memberRole));

/** Same as toCampaignRole for roles an invite can grant; falls back to 'player'. */
export const toInviteRole = (value: unknown): InviteRole => INVITE_ROLE_VALUES.find((role) => role === value) ?? 'player';

/** Roles a new owner can be chosen from: they already hold the DM key */
export const TRANSFER_TARGET_ROLES: readonly CampaignRole[] = DM_ROLES.filter((role) => role !== 'owner');

/** Roles the previous owner can keep after a transfer */
export const TRANSFER_PREVIOUS_ROLES = ['co_owner', 'dm', 'player', 'guest'] as const satisfies readonly CampaignRole[];
export type TransferPreviousRole = (typeof TRANSFER_PREVIOUS_ROLES)[number];
