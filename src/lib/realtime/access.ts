/**
 * What the campaign's stream says about the reader's own access: they are no
 * member any more, or have another role. Shared by the route (events.ts), the
 * stream's client (client.ts) and the page that drops its content
 * (AccessLost.astro).
 */
import { toCampaignRole } from '../campaign/roles';
import { isCampaignDm } from '../rbac';
import type { CampaignRole } from '../../types/database.types';
import { objectWith } from '../validate';

/** Set on the refusal of a campaign's stream when the account is no member; other refusals share its status (403) */
export const NO_MEMBER_HEADER = 'X-Realm-No-Member';

/** Window event fired when the membership of a watched campaign ended: `{ campaign }` */
export const REVOKED_EVENT = 'realm:campaign-revoked';
/** Window event with the reader's role, at every start of the stream and after every change: `{ campaign, role }` */
export const ROLE_EVENT = 'realm:campaign-role';

/** Strict parser of the stream's `role` event */
export function parseRoleSignal(value: unknown): CampaignRole | null {
  const signal = objectWith(value, ['role']);
  return signal ? toCampaignRole(signal.role) : null;
}

/** Whether a page made for `shown` holds what someone with the role `now` must not read */
export const showsTooMuch = (shown: CampaignRole, now: CampaignRole): boolean => isCampaignDm(shown) && !isCampaignDm(now);

let leaving = false;
/** The member gives the access up on this page, which then says so itself and leaves */
export async function givingUpAccess<T>(work: () => Promise<T>): Promise<T> {
  leaving = true;
  try {
    return await work();
  } catch (err) {
    leaving = false;
    throw err;
  }
}
export const givesUpAccess = (): boolean => leaving;
