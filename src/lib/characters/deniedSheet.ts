/**
 * Why a member can't open a character's sheet in the campaign's view, so the
 * page can name the way out (feedback of 2026-12-28). Asked only once it is
 * certain that the sheet stays closed (sheetAccess.ts); owners never come
 * here, the page sends them to their own.
 */
import type { CampaignRecipientKind } from './wire';

export type DeniedSheet = 'unshared' | 'key' | 'damaged';

/**
 * `reason` from `openGrantedSection`; `grants`: what the server handed out
 * for the sheet, undefined when the member may not read the section at all.
 */
export function deniedSheet(reason: 'missing' | 'damaged' | 'locked', grants: readonly { recipientKind: CampaignRecipientKind }[] | undefined, isDm: boolean): DeniedSheet {
  if (reason === 'damaged') return 'damaged';
  // DM roles always have a share: what they lack is the key to it
  if (isDm || grants?.some((grant) => grant.recipientKind === 'campaign')) return 'key';
  return 'unshared';
}
