/**
 * Keeps content for parties and single characters with the right players
 * (phase 10b and P4, audit WP-15): unlocked character options, wiki entries,
 * quests, shops, maps, secret passages and the places on maps are re-encrypted when a character joins
 * or leaves a party or a scope changes, and links of the world register to
 * what players can't read stay out of their sight; so are notes of DM roles in the story of an NPC. Mounted on every campaign page of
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
import { reconcileQuestAudiences, reconcileQuestLinks } from '../../../lib/quests/runs';
import { reconcileShopAudiences, reconcileShopLinks } from '../../../lib/shops';
import { fetchContentOutline } from '../../../lib/campaignContent/client';
import { reconcileMapAudiences } from '../../../lib/maps/audience';
import { reconcileBoardPlaces, reconcilePlaces } from '../../../lib/quests/places';
import { reconcileFragmentAudiences } from '../../../lib/textFragments';
import { hidingWatch } from '../../../lib/world/hidingWatch';
import { reconcileWorldLinks } from '../../../lib/world/reconcileLinks';
import { reconcileWorldTies } from '../../../lib/world/reconcileTies';
import { reconcileWhereabouts } from '../../../lib/world/reconcileWhereabouts';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';
import type { CampaignModules } from '../../../types/database.types';
import { documentsChecked } from '../../../lib/documents/checked';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { mapFollower } from './mapFollower';
import { patiently, sinceUnlocked } from './patiently';
import { useDmAutomat } from './useDmAutomat';

interface AudienceAutomatProps {
  userId: string;
  campaignId: string;
  modules: Pick<CampaignModules, 'battlemaps' | 'codex' | 'quests' | 'shops' | 'journal' | 'handouts'>;
}

const LIVE_TABLES = ['campaign_party_members', 'characters', 'campaign_content', 'campaign_document_seals', 'campaign_document_steps'] as const;
/** A step leaves passages with former holders, and what lies in a chest follows its party */
const MOVING_TABLES = ['campaign_party_members', 'campaign_document_steps'] as const;

/** What copies of figures depend on: themselves and the fog, and who plays, which names players know and with which keys */
const FIGURE_TABLES = ['campaign_map_boards', 'campaign_map_fogs'] as const;
const PEOPLE_TABLES = ['campaign_party_members', 'characters', 'campaign_npcs', 'campaign_content'] as const;

/** Names in the message; more would fill the screen */
const NAMES_MAX = 3;

type Where = 'linksExposed' | 'linksExposedTies' | 'linksExposedShops' | 'linksExposedBoards' | 'linksExposedQuests' | 'linksExposedWhereabouts';

function listed(titles: readonly string[]): string {
  const locale = pageLocale();
  const t = getTranslations(locale).ui;
  const names = titles.slice(0, NAMES_MAX).map((title) => formatMessage(t.quoted, { title }));
  if (titles.length > NAMES_MAX) names.push(formatMessage(t.andMore, { count: titles.length - NAMES_MAX }));
  return new Intl.ListFormat(locale, { type: 'conjunction' }).format(names);
}

/** Tells a DM role that something hidden is still named in entries players receive */
function warnOfLinks(where: Where, titles: readonly string[]): void {
  const t = getTranslations(pageLocale()).ui;
  showLastingToast(formatMessage(t[where], { names: listed(titles) }), { label: t.reload, run: () => window.location.reload() }, 'danger', where);
}

export default function AudienceAutomat({ userId, campaignId, modules }: AudienceAutomatProps) {
  useRealtime(campaignId, MOVING_TABLES, () => documentsChecked(campaignId).forget(), { enabled: modules.handouts, throttleMs: 0 });
  const [maps] = useState(() => mapFollower(campaignId));
  /** On its own beside the other steps: new pictures take a while, and hiding links must not wait for them */
  const [fogs] = useState(() =>
    patiently(async (keys, identity) => {
      try {
        // Its own file: most campaigns have no fog
        if (!(await fetchContentOutline(campaignId)).some((row) => row.kind === 'map_view')) return false;
        return await (await import('./fogFollower')).followFog(campaignId, keys, identity);
      } catch (err) {
        console.error('[maps] Following maps with fog failed:', err instanceof Error ? err.name : 'unknown');
        return true;
      }
    }),
  );
  /** Figures on maps, after another wait in every browser: several DMs seldom store the same then */
  const figuresAnew = useRef(true);
  const [figures] = useState(() =>
    patiently(async (keys, identity) => {
      const anew = figuresAnew.current;
      figuresAnew.current = false;
      try {
        // Its own file: most campaigns have no figures
        if (!(await fetchContentOutline(campaignId)).some((row) => row.kind === 'map_board')) return false;
        await new Promise((resolve) => setTimeout(resolve, 400 + Math.random() * 1600));
        const [{ followFigures }, { loadMaps }] = await Promise.all([import('../../../lib/maps/figures/follow'), import('../../../lib/maps/marksStore')]);
        await followFigures({ campaignId, keys, identity }, async () => (await loadMaps(campaignId, keys, identity)).maps, anew);
        return false;
      } catch (err) {
        figuresAnew.current ||= anew;
        console.error('[maps] Following the figures failed:', err instanceof Error ? err.name : 'unknown');
        return true;
      }
    }),
  );
  useDmAutomat(
    userId,
    campaignId,
    FIGURE_TABLES,
    async (keys, identity) => {
      if (keys.keys.dm) await figures.run(keys, identity);
    },
    { repeat: false, throttleMs: 1500 },
  );
  // Every save of a sheet signals the same as a character that leaves, so these wait longer
  useRealtime(campaignId, PEOPLE_TABLES, () => (figuresAnew.current = true), { throttleMs: 0 });
  useDmAutomat(
    userId,
    campaignId,
    PEOPLE_TABLES,
    async (keys, identity) => {
      if (keys.keys.dm && figuresAnew.current) await figures.run(keys, identity);
    },
    { repeat: false, throttleMs: 10_000 },
  );
  const followFog = async (keys: CampaignKeys, identity: Identity) => void fogs.run(keys, identity);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      maps.stop();
      fogs.stop();
      figures.stop();
    };
  }, [maps, fogs, figures]);
  useDmAutomat(
    userId,
    campaignId,
    ['campaign_npcs'],
    async (keys, identity) => {
      // Its own file: most campaigns have no NPC whose story waits
      if (keys.keys.dm) await (await import('../../../lib/npcs/secretStore')).settleNpcStories(campaignId, keys, identity);
    },
    { throttleMs: 1500 },
  );
  /** Runs one step that hides links; says so while it is still at it after a few seconds, and what is left at the end */
  const [hide] = useState(() =>
    hidingWatch<Where>({
      hiding: (where, names) => showLastingToast(formatMessage(getTranslations(pageLocale()).ui.linksHiding, { names: listed(names) }), null, 'warning', where),
      settled: dismissToast,
      failed: warnOfLinks,
    }),
  );
  useDmAutomat(
    userId,
    campaignId,
    LIVE_TABLES,
    async (keys, identity) => {
      if (!keys.keys.dm) return;
      const unlocked = sinceUnlocked();
      // At once for players who left: hiding links may wait for the server. Again below, once the places are right.
      void followFog(keys, identity);
      // Each step runs even when an earlier one failed
      const steps: Array<[string, boolean, () => Promise<unknown>]> = [
        ['unlocked content', true, () => reconcileUnlocks(campaignId, keys, identity)],
        ['wiki audiences', modules.codex, () => reconcileWikiAudiences(campaignId, keys, identity)],
        // After the articles, whose readers decide where a link to them stands
        ['world links', true, () => hide('linksExposed', async (onHiding) => (await reconcileWorldLinks(campaignId, keys, identity, onHiding)).failed)],
        [
          'world ties',
          true,
          () => {
            // Characters have no title here
            const named = (names: readonly string[]) => names.map((name) => name || getTranslations(pageLocale()).ui.aCharacter);
            return hide('linksExposedTies', async (onHiding) => named((await reconcileWorldTies(campaignId, keys, identity, (names) => onHiding(named(names)))).failed));
          },
        ],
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
        // After the shops, whose readers they follow
        ['papers in shops', modules.shops && modules.handouts, async () => (await import('../../../lib/shops/shelfCopies')).reconcileShelfCopies(campaignId, keys, identity)],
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
        // After the places: a view shows only those that stand on the map for everyone
        ['maps with fog', true, () => followFog(keys, identity)],
      ];
      for (const [what, on, step] of steps) {
        // Once the page is left or the vault locked, the rest would work on with old keys and start what was stopped
        if (!here.current || !unlocked()) return;
        if (!on) continue;
        await step().catch((err: unknown) => console.error(`[campaign-keys] Updating ${what} failed:`, err));
      }
    },
    { repeat: false, throttleMs: 3000 },
  );
  return null;
}
