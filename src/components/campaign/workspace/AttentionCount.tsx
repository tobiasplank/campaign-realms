/**
 * The number at "Group" in the menu on every page of a DM role. Where not
 * every change waits for an approval, the server can't tell which sheets do;
 * this browser asks what is open and judges only sheets nobody judged yet in
 * this tab. The overview and the player management count by themselves.
 * Renders nothing (`useDmAutomat`).
 */
import { fetchAttention, knownWaiting, tellWaiting } from '../../../lib/campaign/attention';
import { fetchCampaignRecords } from '../../../lib/characters/client';
import { useDmAutomat } from './useDmAutomat';

const TABLES = ['campaigns', 'characters', 'character_approvals', 'campaign_party_members', 'campaign_inventory_entries'] as const;
const THROTTLE_MS = 5_000;

export default function AttentionCount({ userId, campaignId }: { userId: string; campaignId: string }) {
  useDmAutomat(
    userId,
    campaignId,
    TABLES,
    async (keys, identity) => {
      try {
        const found = await fetchAttention(campaignId);
        const { attention } = found;
        const known = knownWaiting(campaignId, found.rules, attention.unapproved);
        if (known !== null) return tellWaiting(campaignId, found, known);
        const ids = new Set(attention.unapproved.map((item) => item.characterId));
        const [records, { settledCharacters }] = await Promise.all([fetchCampaignRecords(campaignId), import('../../../lib/characters/settledSheets')]);
        const settled = await settledCharacters(campaignId, records.filter((record) => ids.has(record.id)), keys, identity);
        tellWaiting(campaignId, found, attention.unapproved.filter((item) => !settled.has(item.characterId)).length);
      } catch (err) {
        console.warn('[menu] Counting what waits failed:', err instanceof Error ? err.name : 'unknown');
      }
    },
    { throttleMs: THROTTLE_MS },
  );
  return null;
}
