/**
 * Keeps content for parties and single characters with the right players
 * (phase 10b and P4, audit WP-15): unlocked character options, wiki entries,
 * quests, shops and secret passages are re-encrypted when a character joins
 * or leaves a party or a scope changes. Mounted on every campaign page of
 * DM roles, so party changes made anywhere are followed at once.
 * Renders nothing; runs once the vault is unlocked in this tab, on start and
 * on every change signal (`useDmAutomat`).
 */
import { reconcileUnlocks } from '../../../lib/campaignContent/unlocks';
import { reconcileWikiAudiences } from '../../../lib/wiki/store';
import { reconcileQuestAudiences } from '../../../lib/quests';
import { reconcileShopAudiences } from '../../../lib/shops';
import { reconcilePlaces } from '../../../lib/quests/places';
import { reconcileFragmentAudiences } from '../../../lib/textFragments';
import { useDmAutomat } from './useDmAutomat';

interface AudienceAutomatProps {
  userId: string;
  campaignId: string;
}

const LIVE_TABLES = ['campaign_party_members', 'characters', 'campaign_content'] as const;

export default function AudienceAutomat({ userId, campaignId }: AudienceAutomatProps) {
  useDmAutomat(
    userId,
    campaignId,
    LIVE_TABLES,
    async (keys, identity) => {
      if (!keys.keys.dm) return;
      // Each step runs even when an earlier one failed
      const steps: Array<[string, () => Promise<unknown>]> = [
        ['unlocked content', () => reconcileUnlocks(campaignId, keys, identity)],
        ['wiki audiences', () => reconcileWikiAudiences(campaignId, keys, identity)],
        // Places first: they set the audience keys the runs below follow
        ['places', () => reconcilePlaces(campaignId, keys, identity)],
        ['quest audiences', () => reconcileQuestAudiences(campaignId, keys, identity)],
        ['shop audiences', () => reconcileShopAudiences(campaignId, keys, identity)],
        ['passage audiences', () => reconcileFragmentAudiences(campaignId, keys, identity)],
      ];
      for (const [what, step] of steps) {
        await step().catch((err: unknown) => console.error(`[campaign-keys] Updating ${what} failed:`, err));
      }
    },
    { everyMinute: false, throttleMs: 3000 },
  );
  return null;
}
