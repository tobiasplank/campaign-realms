/**
 * Lets members who joined after a key change read the fights that are still
 * open: the browser of a DM role seals older events again under the current
 * key (src/lib/encounters/eventCopies.ts). Mounted on every campaign page of
 * DM roles; renders nothing. Then compares what other DM roles stored
 * (copyNotice.ts). Runs on start, after a key change and every ten
 * minutes, in one window of the browser at a time.
 */
import { useRef } from 'react';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { useDmAutomat } from '../campaign/workspace/useDmAutomat';

const LIVE_TABLES = ['campaign_keys', 'campaign_members'] as const;
/** While the key changes, an event under the old one may still arrive */
const AGAIN_MS = 5000;

export default function EventCopier({ userId, campaignId }: { userId: string; campaignId: string }) {
  const versions = useRef<string | null>(null);

  const copy = async (keys: CampaignKeys, identity: Identity) => {
    const now = `${keys.keys.campaign?.version ?? 0}:${keys.keys.dm?.version ?? 0}`;
    const changed = versions.current !== null && versions.current !== now;
    versions.current = now;
    // A campaign that never changed a key has nothing older
    if (keys.state.versions.campaign <= 1 && keys.state.versions.dm <= 1) return;
    const { copyOldEvents } = await import('../../lib/encounters/eventCopies');
    if ((await copyOldEvents(campaignId, keys, identity)) === 0 && !changed) return;
    await new Promise((resolve) => setTimeout(resolve, AGAIN_MS));
    await copyOldEvents(campaignId, keys, identity);
  };
  /** Newcomers can't tell a false copy, whoever holds the older key can */
  const compare = async (keys: CampaignKeys, identity: Identity) => {
    if (keys.state.versions.campaign <= 1 && keys.state.versions.dm <= 1) return;
    await (await import('./copyNotice')).compareCopies(campaignId, keys, identity);
  };

  useDmAutomat(userId, campaignId, LIVE_TABLES, (keys, identity) =>
    navigator.locks
      .request(`realm-event-copies:${campaignId}`, { ifAvailable: true }, async (lock) => {
        if (!lock) return;
        // A full storage or another key change is no failure of this page: a later run goes on
        await copy(keys, identity).catch((err: unknown) => console.error('[encounters] Copying events for new members failed:', err));
        await compare(keys, identity).catch((err: unknown) => console.error('[encounters] Comparing copies with their events failed:', err));
      }),
  );
  return null;
}
