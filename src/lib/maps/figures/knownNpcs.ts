/**
 * Which NPCs players know, and by which name (plan
 * 20261227_plan_map_figures.md, sections 4.1 and 5.1): asked for the copies of
 * the figures and when an NPC comes into a fight, so both say the same. For
 * DM roles.
 */
import { fetchNpcs, openNpcSection } from '../../npcs/client';
import type { KnownNpcs } from './seen';
import type { FigureAccess } from './step';

/** Names of `wanted` as players know them; one whose card can't be read is missing. `all`: every NPC of the campaign. */
export async function loadKnownNpcs({ campaignId, keys, identity }: FigureAccess, wanted: ReadonlySet<string>): Promise<{ known: KnownNpcs; all: ReadonlySet<string> }> {
  const list = await fetchNpcs(campaignId);
  const known = new Map<string, string | null>();
  await Promise.all(
    list.records.filter(({ id }) => wanted.has(id)).map(async (record) => {
      if (!record.settings.revealed) return void known.set(record.id, null);
      const card = await openNpcSection(record, 'card', list, keys, identity);
      if (card.ok) known.set(record.id, card.value.name);
    }),
  );
  return { known, all: new Set(list.records.map(({ id }) => id)) };
}
