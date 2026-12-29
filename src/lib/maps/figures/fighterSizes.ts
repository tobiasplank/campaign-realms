/**
 * Sizes of the opponents of a fight, from their stat blocks (plan
 * 20261227_plan_map_figures.md, section 4.1): the fight itself doesn't keep
 * them. For DM roles, who can read all of them; loaded when somebody is put
 * on a map. Characters and whoever has no stat block count as Medium.
 */
import type { CampaignKeys } from '../../campaign/keys';
import { fetchCampaignContent, openCampaignContent } from '../../campaignContent/client';
import { LIBRARY_CONTENT } from '../../campaignContent/kinds';
import { loadStatBlock } from '../../companions/creatures';
import type { Identity } from '../../crypto/identity';
import type { Combatant } from '../../encounters/state';
import { fetchNpcs, openNpcSectionWith } from '../../npcs/client';
import { parseNpcStatBlockSheet } from '../../npcs/statBlock';
import { parseContentData } from '../../srd/schema';
import type { Size } from '../../srd/vocabulary';

export const NO_SIZE: Size = 'medium';

interface Access {
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
}

async function ofCreatures({ campaignId, keys, identity }: Access, ids: ReadonlySet<string>): Promise<[string, Size][]> {
  if (ids.size === 0) return [];
  const records = (await fetchCampaignContent(campaignId, ['creature'])).filter(({ id }) => ids.has(id));
  const sizes = await Promise.all(
    records.map(async (record): Promise<[string, Size][]> => {
      const opened = await openCampaignContent(LIBRARY_CONTENT, record, keys, identity).catch(() => null);
      const data = opened?.ok && opened.value.kind === 'creature' ? parseContentData('monster', opened.value.payload.data) : null;
      return data ? [[`creature:${record.id}`, data.sizes[0]]] : [];
    }),
  );
  return sizes.flat();
}

async function ofNpcs({ campaignId, keys, identity }: Access, ids: ReadonlySet<string>): Promise<[string, Size][]> {
  if (ids.size === 0) return [];
  const list = await fetchNpcs(campaignId);
  const sizes = await Promise.all(
    list.records
      .filter(({ id }) => ids.has(id))
      .map(async (record): Promise<[string, Size][]> => {
        // One with class levels has a character sheet instead and doesn't parse here
        const sheet = await openNpcSectionWith(record, 'sheet', parseNpcStatBlockSheet, list, keys, identity).catch(() => null);
        return sheet?.ok ? [[record.id, sheet.value.statBlock.sizes[0]]] : [];
      }),
  );
  return sizes.flat();
}

const ofMonsters = async (slugs: ReadonlySet<string>): Promise<[string, Size][]> =>
  (
    await Promise.all(
      [...slugs].map(async (slug): Promise<[string, Size][]> => {
        const block = await loadStatBlock(slug);
        return block ? [[`srd:${slug}`, block.data.sizes[0]]] : [];
      }),
    )
  ).flat();

/** By `pid`; whoever is missing in it is Medium. What can't be loaded is left out, a DM role can still change the size on the map. */
export async function loadFighterSizes(access: Access, combatants: readonly Pick<Combatant, 'pid' | 'source' | 'npcId'>[]): Promise<ReadonlyMap<string, Size>> {
  const named = (kind: string) => new Set(combatants.flatMap(({ source }) => (source?.startsWith(`${kind}:`) ? [source.slice(kind.length + 1)] : [])));
  const all = await Promise.allSettled([ofMonsters(named('srd')), ofCreatures(access, named('creature')), ofNpcs(access, new Set(combatants.flatMap(({ npcId }) => npcId ?? [])))]);
  for (const one of all) if (one.status === 'rejected') console.error('[maps] Loading sizes of opponents failed:', one.reason instanceof Error ? one.reason.name : 'unknown');
  const sizes = new Map(all.flatMap((one) => (one.status === 'fulfilled' ? one.value : [])));
  return new Map(combatants.flatMap(({ pid, source, npcId }) => {
    const size = (npcId && sizes.get(npcId)) || (source && sizes.get(source));
    return size ? [[pid, size] as const] : [];
  }));
}
