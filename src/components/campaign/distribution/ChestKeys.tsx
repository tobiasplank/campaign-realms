/**
 * Hands members who joined a party later the keys of what its storage holds
 * already, as soon as somebody who has them opens the campaign: DM roles and
 * the party's other members. Mounted on every campaign page; renders nothing
 * (`useDmAutomat`).
 */
import { shareWithNewMembers } from '../../../lib/campaign/inventoryStore';
import { useDmAutomat } from '../workspace/useDmAutomat';

interface ChestKeysProps {
  userId: string;
  campaignId: string;
  isDm: boolean;
}

// An NPC reads through its Dungeon Master or the member it is assigned to
const LIVE_TABLES = ['campaign_party_members', 'campaign_npcs'] as const;

export default function ChestKeys({ userId, campaignId, isDm }: ChestKeysProps) {
  useDmAutomat(userId, campaignId, LIVE_TABLES, (keys, identity) =>
    shareWithNewMembers(campaignId, isDm ? { kind: 'dm', keys } : { kind: 'owner', identity }, userId)
      .then(() => undefined)
      .catch((err: unknown) => console.error('[inventory] Sharing party storages failed:', err)),
  );
  return null;
}
