/**
 * What the window at a place shows besides the world register (plan 09,
 * building plan 6): shops, offered quests and the picture of its wiki entry,
 * each only from content the reader could open. Loaded beside the map.
 */
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { loadQuests, questBoard, type OpenQuest } from '../../lib/quests';
import { loadShops, shopsAt, type OpenShop } from '../../lib/shops';
import type { WikiImage } from '../../lib/wiki/imagePayload';
import { loadWiki } from '../../lib/wiki/store';
import { descendantIds, type WorldGraph } from '../../lib/world';

export interface PlaceSources {
  quests: OpenQuest[];
  shops: OpenShop[];
  /** First picture of a wiki entry */
  pictures: Map<string, WikiImage>;
}

export interface Named {
  id: string;
  name: string;
}

export interface PlaceFacts {
  shops: Named[];
  quests: Named[];
  picture: WikiImage | null;
}

export async function loadPlaceSources(campaignId: string, keys: CampaignKeys, identity: Identity, modules: { codex: boolean; quests: boolean; shops: boolean }): Promise<PlaceSources> {
  // One source that fails leaves the others in the window
  const told = <T,>(fallback: T) => (err: unknown): T => {
    console.error('[maps] Loading what a place shows failed:', err instanceof Error ? err.name : 'unknown');
    return fallback;
  };
  const [quests, shops, wiki] = await Promise.all([
    modules.quests ? loadQuests(campaignId, keys, identity).catch(told<OpenQuest[]>([])) : [],
    modules.shops ? loadShops(campaignId, keys, identity).catch(told<OpenShop[]>([])) : [],
    modules.codex ? loadWiki(campaignId, keys, identity).then((loaded) => loaded.items, told([])) : [],
  ]);
  const pictures = new Map<string, WikiImage>();
  for (const item of wiki) {
    const slot = item.payload.gallery?.find((entry) => entry.kind === 'image');
    if (slot?.kind === 'image') pictures.set(item.id, slot.image);
  }
  return { quests, shops, pictures };
}

export function factsOf(sources: PlaceSources, graph: WorldGraph, nodeId: string): PlaceFacts {
  const inside = descendantIds(graph, nodeId);
  const wikiId = graph.byId.get(nodeId)?.payload.wikiId;
  return {
    shops: shopsAt(sources.shops, nodeId, inside).map(({ id, payload }) => ({ id, name: payload.name })),
    quests: questBoard(sources.quests, nodeId, inside).map(({ id, payload }) => ({ id, name: payload.title })),
    picture: (wikiId && sources.pictures.get(wikiId)) || null,
  };
}
