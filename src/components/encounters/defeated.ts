/** The defeated opponents of a fight and the values of campaign creatures among them (split from useFightLoot.ts) */
import type { CampaignKeys } from '../../lib/campaign/keys';
import { fetchCampaignContent, openCampaignContent } from '../../lib/campaignContent/client';
import { LIBRARY_CONTENT } from '../../lib/campaignContent/kinds';
import type { Identity } from '../../lib/crypto/identity';
import type { EncounterState } from '../../lib/encounters/state';
import type { MonsterData } from '../../lib/srd/schema';
import { mayUse } from '../../lib/crypto/formerMembers';

export const defeatedOf = (state: EncounterState) => state.combatants.filter((item) => item.kind !== 'pc' && item.side === 'enemies' && item.health === 'defeated');
export const sourcesOf = (defeated: readonly { source: string | null }[]) => defeated.flatMap((item) => (item.source ? [item.source] : []));

export async function defeatedCreatures(campaignId: string, identity: Identity, sources: readonly string[], keys: CampaignKeys): Promise<Map<string, Partial<MonsterData>>> {
  const creatureIds = new Set(sources.flatMap((source) => (source.startsWith('creature:') ? [source.slice('creature:'.length)] : [])));
  const creatures = new Map<string, Partial<MonsterData>>();
  if (creatureIds.size > 0) {
    const rows = (await fetchCampaignContent(campaignId, ['creature'])).filter((row) => creatureIds.has(row.id));
    for (const row of rows) {
      const opened = await openCampaignContent(LIBRARY_CONTENT, row, keys, identity).catch(() => null);
      if (opened?.ok && opened.value.kind === 'creature' && mayUse(opened.handle)) creatures.set(row.id, opened.value.payload.data as Partial<MonsterData>);
    }
  }
  return creatures;
}
