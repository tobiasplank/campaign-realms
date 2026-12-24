/**
 * Keeps content for parties and single characters with the right players
 * (phase 10b and P4, audit WP-15): unlocked character options, wiki entries,
 * quests, shops, maps, secret passages and the places on maps are re-encrypted when a character joins
 * or leaves a party or a scope changes, and links of the world register to
 * what players can't read stay out of their sight. Mounted on every campaign page of
 * DM roles, so party changes made anywhere are followed at once.
 * Renders nothing (a map that can't be followed is told by a toast); runs once the vault is unlocked in this tab, on start and
 * on every change signal (`useDmAutomat`). Most runs find nothing to do: they
 * look at the outline of the content and load texts only when a row may be out
 * of line. Switched-off modules are skipped; their content is brought in line
 * on the first page after they are switched on again.
 */
import { useEffect, useRef, useState } from 'react';
import { getTranslations } from '../../../i18n';
import '../../../i18n/parts/base';
import { pageLocale } from '../../../i18n/load';
import { formatMessage } from '../../../lib/ui/format';
import { showLastingToast } from '../../../lib/ui/toast';
import { reconcileUnlocks } from '../../../lib/campaignContent/unlocks';
import { reconcileWikiAudiences } from '../../../lib/wiki/store';
import { reconcileQuestAudiences, reconcileQuestLinks } from '../../../lib/quests';
import { reconcileShopAudiences, reconcileShopLinks } from '../../../lib/shops';
import { reconcileMapAudiences } from '../../../lib/maps/audience';
import { reconcileBoardPlaces, reconcilePlaces } from '../../../lib/quests/places';
import { reconcileFragmentAudiences } from '../../../lib/textFragments';
import { reconcileWorldLinks } from '../../../lib/world/reconcileLinks';
import { reconcileWhereabouts } from '../../../lib/world/reconcileWhereabouts';
import type { CampaignModules } from '../../../types/database.types';
import { documentsChecked } from '../../../lib/documents/checked';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { mapFollower } from './mapFollower';
import { useDmAutomat } from './useDmAutomat';

interface AudienceAutomatProps {
  userId: string;
  campaignId: string;
  modules: Pick<CampaignModules, 'battlemaps' | 'codex' | 'quests' | 'shops' | 'journal' | 'handouts'>;
}

const LIVE_TABLES = ['campaign_party_members', 'characters', 'campaign_content', 'campaign_document_seals', 'campaign_document_steps'] as const;
/** A step leaves passages with former holders, and what lies in a chest follows its party */
const MOVING_TABLES = ['campaign_party_members', 'campaign_document_steps'] as const;

/** Names in the message; more would fill the screen */
const NAMES_MAX = 3;

/** Tells a DM role that something hidden is still named in entries players receive; true while it is so */
function warnOfLinks(where: 'linksExposed' | 'linksExposedShops' | 'linksExposedBoards' | 'linksExposedQuests' | 'linksExposedWhereabouts', titles: readonly string[]): boolean {
  if (titles.length === 0) return false;
  const locale = pageLocale();
  const t = getTranslations(locale).ui;
  const names = titles.slice(0, NAMES_MAX).map((title) => formatMessage(t.quoted, { title }));
  if (titles.length > NAMES_MAX) names.push(formatMessage(t.andMore, { count: titles.length - NAMES_MAX }));
  showLastingToast(formatMessage(t[where], { names: new Intl.ListFormat(locale, { type: 'conjunction' }).format(names) }), { label: t.reload, run: () => window.location.reload() }, 'danger');
  return true;
}

export default function AudienceAutomat({ userId, campaignId, modules }: AudienceAutomatProps) {
  useRealtime(campaignId, MOVING_TABLES, () => documentsChecked(campaignId).forget(), { enabled: modules.handouts, throttleMs: 0 });
  const [maps] = useState(() => mapFollower(campaignId));
  useEffect(() => maps.stop, [maps]);
  /** The message stands already; a later run without failures lets it come again */
  const warned = useRef({ linksExposed: false, linksExposedShops: false, linksExposedBoards: false, linksExposedQuests: false, linksExposedWhereabouts: false });
  const told = (where: keyof typeof warned.current, titles: readonly string[]) => {
    warned.current[where] = warned.current[where] ? titles.length > 0 : warnOfLinks(where, titles);
  };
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
        // After the articles, whose readers decide where a link to them stands
        ['world links', true, async () => told('linksExposed', (await reconcileWorldLinks(campaignId, keys, identity)).failed)],
        // Also while the shops are off: their rows can still be read
        ['shop links', true, async () => told('linksExposedShops', (await reconcileShopLinks(campaignId, keys, identity)).failed)],
        ['places of boards', true, async () => told('linksExposedBoards', (await reconcileBoardPlaces(campaignId, keys, identity)).failed)],
        ['quest links', true, async () => told('linksExposedQuests', (await reconcileQuestLinks(campaignId, keys, identity)).failed)],
        // The message names nobody: there is one row for everyone
        ['whereabouts', true, async () => told('linksExposedWhereabouts', (await reconcileWhereabouts(campaignId, keys, identity)).failed ? [''] : [])],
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
        ['map audiences', modules.battlemaps, () => reconcileMapAudiences(campaignId, keys, identity)],
        // Last: they follow what the runs above did to places
        ['places on maps', true, () => maps.run(keys, identity)],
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
