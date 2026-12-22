/**
 * Who may give a campaign member which role and who may remove or leave
 * (plan documentation/20261221_plan_next_stage/03_roles.md, sections 2 and
 * 3). The database enforces the same rules; this decides what the member
 * list offers.
 *
 * The consequences run in the database (triggers on campaign_members): a
 * member leaving the DM role loses the DM key and the DM key is renewed the
 * next time a DM opens the campaign; a new DM receives the DM key from the
 * next DM who opens it. Characters stay where they are.
 */
import type { CampaignRole } from '../../types/database.types';
import { hasCampaignRight, isCampaignDm } from '../rbac';

/** Roles a member can be given here, strongest first (the owner is a DM with the gold crown) */
export const ASSIGNABLE_ROLES = ['dm', 'player', 'guest'] as const satisfies readonly CampaignRole[];
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

export const isAssignableRole = (value: unknown): value is AssignableRole => ASSIGNABLE_ROLES.some((role) => role === value);

interface MemberRef {
  id: string;
  role: CampaignRole;
}

/** Whether `actor` may change or remove `target` at all: never the owner, never oneself, DMs only by who appoints them */
function mayManage(actor: MemberRef, target: MemberRef): boolean {
  if (!hasCampaignRight(actor.role, 'manage_members')) return false;
  if (target.role === 'owner' || target.id === actor.id) return false;
  return !isCampaignDm(target.role) || hasCampaignRight(actor.role, 'appoint_dms');
}

/**
 * Roles `actor` may give a member who holds `target`; empty when the actor
 * may not change that member at all. Includes the member's current role.
 */
export function assignableRoles(actor: MemberRef, target: MemberRef): AssignableRole[] {
  if (!mayManage(actor, target)) return [];
  const appointsDms = hasCampaignRight(actor.role, 'appoint_dms');
  return ASSIGNABLE_ROLES.filter((role) => role !== 'dm' || appointsDms);
}

/** Whether `actor` may remove this member from the campaign */
export const mayRemoveMember = (actor: MemberRef, target: MemberRef): boolean => mayManage(actor, target);

/** Whether this member may leave by themselves: the owner only with a silver crown to pass on to */
export const mayLeaveCampaign = (role: CampaignRole, hasDeputy: boolean): boolean => role !== 'owner' || hasDeputy;

/** What a change means, for the confirmation text */
export type RoleChangeEffect = 'gains-dm' | 'loses-dm' | 'becomes-guest' | 'becomes-player';

export function roleChangeEffect(from: CampaignRole, to: AssignableRole): RoleChangeEffect {
  if (isCampaignDm(to)) return 'gains-dm';
  if (isCampaignDm(from)) return 'loses-dm';
  return to === 'guest' ? 'becomes-guest' : 'becomes-player';
}
