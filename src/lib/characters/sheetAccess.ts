/**
 * Why a campaign character's sheet is not open: only what is certain may be
 * called closed. A key on its way or a copy that could not be read in full
 * looks the same at first, and players took it for a refusal (feedback of
 * 2026-12-29).
 */
import type { CampaignKeys } from '../campaign/keys';
import type { GrantedSection } from './wire';

/**
 * `key`: a key of the campaign is on its way, the sheet opens by itself then;
 * `unsure`: the copy of the page may be incomplete, ask the server again;
 * `denied`: the reader can't open it
 */
export type ClosedSheet = 'key' | 'unsure' | 'denied';

/** `confirmed`: the server answered this copy in full (the page itself renders without a failed part) */
export function closedSheet(
  reason: 'missing' | 'damaged' | 'locked',
  stored: GrantedSection | undefined,
  { keys, dmKeypair, state, waiting, lost, broken }: Pick<CampaignKeys, 'keys' | 'dmKeypair' | 'state' | 'waiting' | 'lost' | 'broken'>,
  confirmed: boolean,
): ClosedSheet {
  const coming = stored?.grants.some(({ recipientKind, campaignKeyVersion }) => {
    const kind = recipientKind === 'campaign' ? 'campaign' : 'dm';
    if (lost.includes(kind) || broken.includes(kind)) return false;
    // Players never hold the DM key, so a grant for DM roles is nothing they wait for
    if (kind === 'dm' && !dmKeypair) return waiting.includes('dm');
    return campaignKeyVersion !== (kind === 'dm' ? state.versions.dm : keys.campaign?.version);
  });
  if (reason === 'locked' && coming) return 'key';
  return confirmed ? 'denied' : 'unsure';
}
