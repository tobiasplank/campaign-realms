/**
 * Takes experience points that players entered themselves into the
 * advancement ledger, before their messages leave (`processTrustedEntries`).
 * Mounted on every campaign page of DM roles while the campaign lets players
 * enter them; renders nothing (`useDmAutomat`).
 */
import { processTrustedEntries } from '../../../lib/campaign/trustedEntries';
import { uuidV7 } from '../../../lib/crypto/campaignContent';
import { useDmAutomat } from './useDmAutomat';

/** Keys too: entries that waited for one can be read once it arrives */
const LIVE_TABLES = ['campaign_messages', 'campaign_keys'] as const;
/** Chat signals on the same table; the entries count already, so taking them over can wait */
const THROTTLE_MS = 15_000;

export default function TrustedEntriesAutomat({ userId, campaignId }: { userId: string; campaignId: string }) {
  useDmAutomat(
    userId,
    campaignId,
    LIVE_TABLES,
    (keys, identity) =>
      processTrustedEntries(campaignId, keys, identity, () => ({ id: uuidV7(), at: new Date().toISOString() }))
        .then(() => undefined)
        .catch((err: unknown) => console.error('[advancement] Taking over entered experience points failed:', err)),
    { throttleMs: THROTTLE_MS },
  );
  return null;
}
