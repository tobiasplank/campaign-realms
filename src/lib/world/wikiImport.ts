/** Taking the places, groups and persons of the codex over as entries (plan 20261212_plan_alpha_launch.md, section 8). */
import { uuidV7 } from '../crypto/campaignContent';
import type { CampaignContentVisibility } from '../../types/database.types';
import { matchesKind, type WorldGraph, type WorldNodeInput } from './index';
import { WORLD_LIMITS, WORLD_TYPES, type WorldType } from './node';

/** What the codex import needs of a wiki entry */
export interface WikiSource {
  id: string;
  visibility: CampaignContentVisibility;
  payload: { title: string; type: string; summary?: string; links: { locatedIn?: string; partOf?: { id: string } } };
}

/**
 * Register nodes for the codex's places, groups and persons that no node
 * links to yet (DM roles take the geography over once). Parents follow the
 * wiki ("located in" for places and persons, "part of" for groups) and
 * point at the node linked to that article, new or existing. Entries for
 * single parties or characters become DM-only nodes; the DM may open them
 * up later.
 */
export function planWikiImport(campaignId: string, items: readonly WikiSource[], graph: WorldGraph, newId: () => string = uuidV7): WorldNodeInput[] {
  const nodeOfWiki = new Map<string, string>();
  for (const [wikiId, node] of graph.byWikiId) nodeOfWiki.set(wikiId, node.id);
  const fresh = items.filter((item) => (WORLD_TYPES as readonly string[]).includes(item.payload.type) && !graph.byWikiId.has(item.id));
  for (const item of fresh) nodeOfWiki.set(item.id, newId());
  return fresh.map((item) => {
    const type = item.payload.type as WorldType;
    const parentWiki = matchesKind(type, 'group') ? item.payload.links.partOf?.id : item.payload.links.locatedIn;
    const id = nodeOfWiki.get(item.id)!;
    const parent = parentWiki ? nodeOfWiki.get(parentWiki) ?? null : null;
    return {
      campaignId,
      id,
      title: item.payload.title.slice(0, WORLD_LIMITS.title),
      type,
      parentId: parent === id ? null : parent,
      summary: (item.payload.summary ?? '').slice(0, WORLD_LIMITS.summary),
      wikiId: item.id,
      visibility: item.visibility === 'party' ? 'party' : 'gm',
    };
  });
}
