/**
 * Whose picture stands beside a line of the table (redesign, stage 5). The
 * overview has opened the cards already (overviewPeople.ts); on every other
 * page the column does it once, when its lines are seen for the first time.
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { Identity } from '../../../lib/crypto/identity';
import { avatarsOf, facesOf, noOverviewPeople, onOverviewPeople, overviewPeople, setOverviewPeople, type OverviewPeople } from '../../../lib/campaign/overviewPeople';

let asked = false;

async function load(campaignId: string, identity: Identity): Promise<void> {
  const [{ fetchCampaignPlayers }, { openCharacterCards }] = await Promise.all([import('../../../lib/characters/client'), import('../../../lib/campaign/characterCards')]);
  const { members, records } = await fetchCampaignPlayers(campaignId);
  setOverviewPeople({ ...overviewPeople(), faces: facesOf(records, await openCharacterCards(campaignId, records, identity)), avatars: avatarsOf(members) });
}

export function useTablePeople(campaignId: string, identity: Identity | null, seen: boolean): OverviewPeople {
  useEffect(() => {
    if (!identity || !seen || asked || document.querySelector('[data-overview]')) return;
    asked = true;
    load(campaignId, identity).catch((err: unknown) => {
      // The lines stand without pictures; the next look tries again
      asked = false;
      console.warn('[cockpit] Loading the pictures failed:', err instanceof Error ? err.name : 'unknown');
    });
  }, [campaignId, identity, seen]);
  return useSyncExternalStore(onOverviewPeople, overviewPeople, noOverviewPeople);
}
