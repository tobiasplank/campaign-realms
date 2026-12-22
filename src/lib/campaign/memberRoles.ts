/**
 * Who may give a campaign member which role (plan
 * documentation/20261219_plan_ui_feedback_round.md, 2.2). The database
 * enforces the coarse rule (owner and co-owners update roles, the owner role
 * only moves by an ownership transfer); this adds the finer one from
 * src/lib/rbac.ts: only the owner names co-owners, and co-owners don't
 * change each other or themselves.
 *
 * The consequences run in the database (triggers on campaign_members): a
 * member leaving the DM roles loses the DM key and the DM key is renewed the
 * next time a DM opens the campaign; a new DM role receives the DM key from
 * the next DM who opens it. Characters stay where they are.
 */
import type { CampaignRole } from '../../types/database.types';
import { hasCampaignRight, isCampaignDm } from '../rbac';

/** Roles a member can be given here, strongest first (never 'owner') */
export const ASSIGNABLE_ROLES = ['co_owner', 'dm', 'player', 'guest'] as const satisfies readonly CampaignRole[];
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

export const isAssignableRole = (value: unknown): value is AssignableRole => ASSIGNABLE_ROLES.some((role) => role === value);

/**
 * Roles `actor` may give a member who holds `target`; empty when the actor
 * may not change that member at all. Includes the member's current role.
 */
export function assignableRoles(actor: { id: string; role: CampaignRole }, target: { id: string; role: CampaignRole }): AssignableRole[] {
  if (!hasCampaignRight(actor.role, 'manage_members')) return [];
  if (target.role === 'owner' || target.id === actor.id) return [];
  const namesCoOwners = hasCampaignRight(actor.role, 'assign_co_owner');
  if (target.role === 'co_owner' && !namesCoOwners) return [];
  const appointsDms = hasCampaignRight(actor.role, 'appoint_dms');
  // Appointing and removing DMs is one right: without it a DM keeps the role
  if (isCampaignDm(target.role) && !appointsDms) return [];
  return ASSIGNABLE_ROLES.filter((role) => (role === 'co_owner' ? namesCoOwners : role !== 'dm' || appointsDms));
}

/** What a change means, for the confirmation text */
export type RoleChangeEffect = 'gains-dm' | 'loses-dm' | 'stays-dm' | 'becomes-guest' | 'becomes-player';

export function roleChangeEffect(from: CampaignRole, to: AssignableRole): RoleChangeEffect {
  const wasDm = isCampaignDm(from);
  const isDm = isCampaignDm(to);
  if (!wasDm && isDm) return 'gains-dm';
  if (wasDm && !isDm) return 'loses-dm';
  if (wasDm && isDm) return 'stays-dm';
  return to === 'guest' ? 'becomes-guest' : 'becomes-player';
}
