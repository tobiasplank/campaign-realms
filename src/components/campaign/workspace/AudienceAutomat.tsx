/**
 * Keeps content for parties and single characters with the right players
 * (phase 10b and P4, audit WP-15): unlocked character options, wiki entries,
 * quests, shops and secret passages are re-encrypted when a character joins
 * or leaves a party or a scope changes. Mounted on every campaign page of
 * DM roles, so party changes made anywhere are followed at once.
 * Renders nothing; runs once the vault is unlocked in this tab, on start and
 * on every change signal (`useDmAutomat`). Most runs find nothing to do: they
 * look at the outline of the content and load texts only when a row may be out
 * of line. Switched-off modules are skipped; their content is brought in line
 * on the first page after they are switched on again.
 */
import { reconcileUnlocks } from '../../../lib/campaignContent/unlocks';
import { reconcileWikiAudiences } from '../../../lib/wiki/store';
import { reconcileQuestAudiences } from '../../../lib/quests';
import { reconcileShopAudiences } from '../../../lib/shops';
import { reconcilePlaces } from '../../../lib/quests/places';
import { reconcileFragmentAudiences } from '../../../lib/textFragments';
import type { CampaignModules } from '../../../types/database.types';
import { documentsChecked } from '../../../lib/documents/checked';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { useDmAutomat } from './useDmAutomat';

interface AudienceAutomatProps {
  userId: string;
  campaignId: string;
  modules: Pick<CampaignModules, 'codex' | 'quests' | 'shops' | 'journal' | 'handouts'>;
}

const LIVE_TABLES = ['campaign_party_members', 'characters', 'campaign_content', 'campaign_document_seals', 'campaign_document_steps'] as const;
/** A step leaves passages with former holders, and what lies in a chest follows its party */
const MOVING_TABLES = ['campaign_party_members', 'campaign_document_steps'] as const;

export default function AudienceAutomat({ userId, campaignId, modules }: AudienceAutomatProps) {
  useRealtime(campaignId, MOVING_TABLES, () => documentsChecked(campaignId).forget(), { enabled: modules.handouts, throttleMs: 0 });
  useDmAutomat(
    userId,
    campaignId,
    LIVE_TABLES,
    async (keys, identity) => {
      if (!keys.keys.dm) return;
      // Each step runs even when an earlier one failed
      const steps: Array<[string, boolean, () => Promise<unknown>]> = [
        ['unlocked content', true, () => reconcileUnlocks(campaignId, keys, identity)],
        ['wiki audiences', modules.codex, () => reconcileWikiAudiences(campaignId, keys, identity)],
        // Places first: they set the audience keys the runs below follow
        ['places', modules.quests || modules.shops, () => reconcilePlaces(campaignId, keys, identity)],
        ['quest audiences', modules.quests, () => reconcileQuestAudiences(campaignId, keys, identity)],
        ['shop audiences', modules.shops, () => reconcileShopAudiences(campaignId, keys, identity)],
        // Its own file: every page of DM roles would load the module otherwise
        ['document keys', modules.handouts, async () => (await import('../../../lib/documents')).reconcileDocumentKeys(campaignId, keys, identity)],
        [
          'documents',
          modules.handouts,
          async () => {
            // Loading every document only to find nothing half given is worth it once per tab, and after papers or party members moved
            const checked = documentsChecked(campaignId);
            const before = checked.read();
            const done = await (await import('../../../lib/documents')).reconcileDocuments(campaignId, keys, identity, !checked.isDone());
            if (done) checked.settle(before);
          },
        ],
        ['passage audiences', modules.quests || modules.journal || modules.handouts, () => reconcileFragmentAudiences(campaignId, keys, identity)],
      ];
      for (const [what, on, step] of steps) {
        if (!on) continue;
        await step().catch((err: unknown) => console.error(`[campaign-keys] Updating ${what} failed:`, err));
      }
    },
    { repeat: false, throttleMs: 3000 },
  );
  return null;
}
