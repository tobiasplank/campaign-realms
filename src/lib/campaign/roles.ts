/**
 * Presentation data for campaign roles (icon and i18n key).
 * Permissions live in src/lib/rbac.ts.
 */
import type { CampaignRole, InviteRole } from '../../types/database.types';
import type { IconName } from '../icons/registry.generated';

export const CAMPAIGN_ROLE_ICONS: Record<CampaignRole, IconName> = {
  owner: 'shield',
  dm: 'shield',
  player: 'dices',
  guest: 'eye',
};

/**
 * The role as members read it: the owner is a DM like the others; the crown
 * shows only in the member list and the settings (`crowns.*`).
 */
export const shownRole = (role: CampaignRole): Exclude<CampaignRole, 'owner'> => (role === 'owner' ? 'dm' : role);

/** i18n key of a role's display name, e.g. roles.player */
export const roleNameKey = (role: CampaignRole): string => `roles.${shownRole(role)}`;

const CAMPAIGN_ROLES: readonly CampaignRole[] = ['owner', 'dm', 'player', 'guest'];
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

/** Roles the previous owner can keep after passing the gold crown on */
export const TRANSFER_PREVIOUS_ROLES = ['dm', 'player', 'guest'] as const satisfies readonly CampaignRole[];
export type TransferPreviousRole = (typeof TRANSFER_PREVIOUS_ROLES)[number];
export const isTransferPreviousRole = (value: unknown): value is TransferPreviousRole => TRANSFER_PREVIOUS_ROLES.some((role) => role === value);
