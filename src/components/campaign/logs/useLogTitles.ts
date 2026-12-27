/**
 * Titles of quests and names of shops and NPCs for entries of the campaign log,
 * on the log's page and the dashboard. Opened in the browser once an entry names one,
 * again for one that is new, and with new keys. What the reader may not open
 * stays unnamed: only the campaign's own lists of the reader are asked.
 */
import { useEffect, useState } from 'react';
import { useCampaignKeys } from '../workspace/useCampaignKeys';
import { contentIdsOf, unnamedCharacterIds, type LogEntry } from '../../../lib/campaign/logs';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';

type Titles = ReadonlyMap<string, string>;
type Load = (campaignId: string, identity: Identity, keys: CampaignKeys) => Promise<Titles>;

const EMPTY: Titles = new Map();
const loadQuests: Load = (campaignId, identity) => import('../../../lib/quests').then(({ loadQuestTitles }) => loadQuestTitles(campaignId, identity));
const loadShops: Load = (campaignId, identity) => import('../../../lib/shops').then(({ loadShopNames }) => loadShopNames(campaignId, identity));
const loadNpcs: Load = (campaignId, identity, keys) => import('../../../lib/npcs/client').then(({ npcNames }) => npcNames(campaignId, keys, identity));

function useTitles(campaignId: string, identity: Identity, ids: string, load: Load): Titles {
  const [titles, setTitles] = useState(EMPTY);
  const { keys } = useCampaignKeys(campaignId, ids ? identity : null);
  useEffect(() => {
    if (!ids || !keys) return;
    let active = true;
    load(campaignId, identity, keys)
      .then((loaded) => active && setTitles(loaded))
      .catch((err: unknown) => console.warn('[logs] Opening titles failed:', err));
    return () => {
      active = false;
    };
  }, [ids, keys, campaignId, identity, load]);
  return titles;
}

export function useLogTitles(campaignId: string, identity: Identity, entries: readonly LogEntry[] | null): { questTitles: Titles; shopNames: Titles } {
  return {
    questTitles: useTitles(campaignId, identity, contentIdsOf(entries ?? [], 'quest'), loadQuests),
    shopNames: useTitles(campaignId, identity, contentIdsOf(entries ?? [], 'shop'), loadShops),
  };
}

/** Names of NPCs in the entries, for views that hold only the members' characters (`known`) */
export const useLogNpcNames = (campaignId: string, identity: Identity, entries: readonly LogEntry[] | null, known: ReadonlyMap<string, unknown>): Titles =>
  useTitles(campaignId, identity, unnamedCharacterIds(entries ?? [], known), loadNpcs);
