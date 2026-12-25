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
import { dismissToast, showLastingToast } from '../../../lib/ui/toast';
import { reconcileUnlocks } from '../../../lib/campaignContent/unlocks';
import { reconcileWikiAudiences } from '../../../lib/wiki/store';
import { reconcileQuestAudiences, reconcileQuestLinks } from '../../../lib/quests';
import { reconcileShopAudiences, reconcileShopLinks } from '../../../lib/shops';
import { reconcileMapAudiences } from '../../../lib/maps/audience';
import { reconcileBoardPlaces, reconcilePlaces } from '../../../lib/quests/places';
import { reconcileFragmentAudiences } from '../../../lib/textFragments';
import type { OnHiding } from '../../../lib/world/links';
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

type Where = 'linksExposed' | 'linksExposedShops' | 'linksExposedBoards' | 'linksExposedQuests' | 'linksExposedWhereabouts';

/** Hiding takes a moment; when the server makes it wait, a DM role hears that players can still read it */
const STILL_HIDING_MS = 8000;

function listed(titles: readonly string[]): string {
  const locale = pageLocale();
  const t = getTranslations(locale).ui;
  const names = titles.slice(0, NAMES_MAX).map((title) => formatMessage(t.quoted, { title }));
  if (titles.length > NAMES_MAX) names.push(formatMessage(t.andMore, { count: titles.length - NAMES_MAX }));
  return new Intl.ListFormat(locale, { type: 'conjunction' }).format(names);
}

/** Tells a DM role that something hidden is still named in entries players receive; true while it is so */
function warnOfLinks(where: Where, titles: readonly string[]): boolean {
  if (titles.length === 0) return false;
  const t = getTranslations(pageLocale()).ui;
  showLastingToast(formatMessage(t[where], { names: listed(titles) }), { label: t.reload, run: () => window.location.reload() }, 'danger', where);
  return true;
}

export default function AudienceAutomat({ userId, campaignId, modules }: AudienceAutomatProps) {
  useRealtime(campaignId, MOVING_TABLES, () => documentsChecked(campaignId).forget(), { enabled: modules.handouts, throttleMs: 0 });
  const [maps] = useState(() => mapFollower(campaignId));
  useEffect(() => maps.stop, [maps]);
  /** The message stands already; a later run without failures lets it come again */
  const warned = useRef({ linksExposed: false, linksExposedShops: false, linksExposedBoards: false, linksExposedQuests: false, linksExposedWhereabouts: false });
  const told = (where: Where, titles: readonly string[]) => {
    warned.current[where] = warned.current[where] ? titles.length > 0 : warnOfLinks(where, titles);
  };
  const waiting = useRef(new Set<Where>());
  /** Runs one step that hides links; says so while it is still at it after a few seconds, and what is left at the end */
  const hide = async (where: Where, step: (onHiding: OnHiding) => Promise<readonly string[]>) => {
    let timer: number | undefined;
    const onHiding: OnHiding = (names) => {
      if (names.length === 0 || timer !== undefined || warned.current[where]) return;
      timer = window.setTimeout(() => {
        waiting.current.add(where);
        showLastingToast(formatMessage(getTranslations(pageLocale()).ui.linksHiding, { names: listed(names) }), null, 'warning', where);
      }, STILL_HIDING_MS);
    };
    try {
      const failed = await step(onHiding);
      if (waiting.current.delete(where)) dismissToast(where);
      told(where, failed);
    } finally {
      window.clearTimeout(timer);
    }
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
        ['world links', true, () => hide('linksExposed', async (onHiding) => (await reconcileWorldLinks(campaignId, keys, identity, onHiding)).failed)],
        // Also while the shops are off: their rows can still be read
        ['shop links', true, () => hide('linksExposedShops', async (onHiding) => (await reconcileShopLinks(campaignId, keys, identity, onHiding)).failed)],
        ['places of boards', true, () => hide('linksExposedBoards', async (onHiding) => (await reconcileBoardPlaces(campaignId, keys, identity, onHiding)).failed)],
        ['quest links', true, () => hide('linksExposedQuests', async (onHiding) => (await reconcileQuestLinks(campaignId, keys, identity, onHiding)).failed)],
        // The message names nobody: there is one row for everyone
        ['whereabouts', true, () => hide('linksExposedWhereabouts', async (onHiding) => ((await reconcileWhereabouts(campaignId, keys, identity, () => onHiding([getTranslations(pageLocale()).ui.whereabouts]))).failed ? [''] : []))],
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
