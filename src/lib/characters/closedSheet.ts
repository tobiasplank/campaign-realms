/**
 * Why a member can't open a character's sheet in the campaign's view, so the
 * page can name the way out (FB of 2026-12-28). The owner is sent to their own
 * page, which opens with their own keys.
 */
import type { CampaignRecipientKind } from './wire';

export type ClosedSheet = 'own' | 'unshared' | 'key' | 'damaged';

/**
 * `reason` from `openGrantedSection`; `grants`: what the server handed out
 * for the sheet, undefined when the member may not read the section at all.
 */
export function closedSheet(reason: 'missing' | 'damaged' | 'locked', grants: readonly { recipientKind: CampaignRecipientKind }[] | undefined, reader: { own: boolean; isDm: boolean }): ClosedSheet {
  if (reader.own) return 'own';
  if (reason === 'damaged') return 'damaged';
  // DM roles always have a share: what they lack is the key to it
  if (reader.isDm || grants?.some((grant) => grant.recipientKind === 'campaign')) return 'key';
  return 'unshared';
}
