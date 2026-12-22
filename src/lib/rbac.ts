/**
 * Campaign roles and their permissions, and the platform admin gates.
 * Pure checks shared by pages, routes and islands; the database enforces
 * the same rules through RLS.
 */
import type { CampaignRole } from '../types/database.types';

export type { CampaignRole };

/**
 * What a member may do in a campaign: the one table of rights (plan
 * documentation/20261221_plan_next_stage/03_roles.md, section 2).
 */
export type CampaignRight =
  /** Delete the campaign with everything in it */
  | 'delete_campaign'
  /** Pass the gold crown on to another member */
  | 'transfer_ownership'
  /** Give another DM the silver crown and take it back */
  | 'assign_deputy'
  /** Appoint and remove DMs */
  | 'appoint_dms'
  /** Settings, modules, archive, the assistant switch */
  | 'manage_settings'
  /** Invite members, change roles of players and guests, remove them */
  | 'manage_members'
  /** Secrets, encounters, NPCs, planning and campaign content (the DM key) */
  | 'run_campaign'
  /** Hand out from the party storage and decide on withdrawals */
  | 'hand_out_storage'
  /** Accept quests for the party and appoint its deputy */
  | 'act_for_party'
  /** Own characters, rolls, chat and journal */
  | 'play'
  /** Read what the party may see */
  | 'read_campaign';

/** Everyone who can hold a right: the roles with the crowned DM as `owner`, and the leader of a party within that party */
export type RightHolder = CampaignRole | 'leader';

export const CAMPAIGN_RIGHTS: Record<CampaignRight, readonly RightHolder[]> = {
  delete_campaign: ['owner'],
  transfer_ownership: ['owner'],
  assign_deputy: ['owner'],
  appoint_dms: ['owner'],
  manage_settings: ['owner', 'dm'],
  manage_members: ['owner', 'dm'],
  run_campaign: ['owner', 'dm'],
  hand_out_storage: ['owner', 'dm', 'leader'],
  act_for_party: ['owner', 'dm', 'leader'],
  play: ['owner', 'dm', 'player'],
  read_campaign: ['owner', 'dm', 'player', 'guest'],
};

/** Order of the roles in lists, strongest first */
export const ROLE_HIERARCHY: Record<CampaignRole, number> = {
  owner: 1,
  dm: 2,
  player: 3,
  guest: 4,
};

/** What a member is besides their role */
export interface CampaignTags {
  /** `campaigns.owner_id` names this member, whatever the role column says */
  isOwner?: boolean;
  /** One of their characters leads the party the question is about */
  leadsParty?: boolean;
}

/** Whether a member with this role (and these tags) holds the right */
export function hasCampaignRight(role: CampaignRole | null | undefined, right: CampaignRight, tags: CampaignTags = {}): boolean {
  const holders = CAMPAIGN_RIGHTS[right];
  return (role ? holders.includes(role) : false) || (tags.isOwner === true && holders.includes('owner')) || (tags.leadsParty === true && holders.includes('leader'));
}

/** Settings and module options (every DM) */
export const canManageCampaign = (role: CampaignRole | null | undefined): boolean => hasCampaignRight(role, 'manage_settings');

/** The DM roles: they hold the DM key and see every secret */
export const isCampaignDm = (role: CampaignRole | null | undefined): boolean => hasCampaignRight(role, 'run_campaign');

/** Roles that may bring characters into a campaign (guests watch only) */
export const canBringCharacters = (role: CampaignRole | null | undefined): boolean => hasCampaignRight(role, 'play');

/** The DM roles, for database queries (rows only say `dm`) */
export const DM_ROLES: readonly CampaignRole[] = CAMPAIGN_RIGHTS.run_campaign.filter((holder) => holder !== 'leader');

/**
 * Returns true if the user has global platform administrator status.
 */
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
