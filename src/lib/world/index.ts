/**
 * World register (phase W0, plan 20261212_plan_alpha_launch section 8):
 * places, organizations and persons are the campaign's wiki entries
 * (campaign_content of kind 'wiki'). The codex module only switches the
 * wiki page; the register is always there, so other modules (journal,
 * quests, shops) can point at a place even without the wiki.
 *
 * Other modules store references (`world:<content id>`) in their own
 * encrypted data, never copies. A reader who can't open a node sees
 * "unknown place" instead.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { uuidV7 } from '../crypto/campaignContent';
import { saveCampaignContent } from '../campaignContent/client';
import { saveWithRetry } from '../campaignContent/library';
import { loadWiki } from '../wiki/store';
import { GROUP_TYPES, PLACE_TYPES, WIKI_LIMITS, cleanWikiPayload, newWikiPayload, type WikiType } from '../wiki/entry';
import { ancestors, buildWikiGraph, searchWiki, wikiTree, type WikiGraph, type WikiItem, type WikiTreeNode } from '../wiki/graph';

export type { WikiGraph as WorldGraph, WikiItem as WorldNode, WikiTreeNode as WorldTreeNode };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const WORLD_REF_PREFIX = 'world:';

export const worldRef = (id: string): string => `${WORLD_REF_PREFIX}${id}`;

/** Content id of a `world:<id>` reference; null for anything else */
export function parseWorldRef(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith(WORLD_REF_PREFIX)) return null;
  const id = value.slice(WORLD_REF_PREFIX.length);
  return UUID.test(id) ? id.toLowerCase() : null;
}

/** What a picker offers */
export type WorldKind = 'place' | 'group' | 'person' | 'any';

export const PERSON_TYPES: ReadonlySet<string> = new Set<WikiType>(['person', 'creature']);

export function matchesKind(type: string, kind: WorldKind): boolean {
  if (kind === 'place') return PLACE_TYPES.has(type);
  if (kind === 'group') return GROUP_TYPES.has(type);
  if (kind === 'person') return PERSON_TYPES.has(type);
  return true;
}

/** Types a new node of this kind may have */
export function typesOf(kind: WorldKind): WikiType[] {
  const all: WikiType[] = ['person', 'creature', 'organization', 'military', 'authority', 'tribe', 'plane', 'planet', 'continent', 'region', 'kingdom', 'duchy', 'city', 'village', 'cave', 'outpost', 'building'];
  return all.filter((type) => matchesKind(type, kind));
}

/** Hierarchy a kind is arranged by: organizations by "part of", everything else by "located in" */
export const hierarchyOf = (kind: WorldKind): 'locatedIn' | 'partOf' => (kind === 'group' ? 'partOf' : 'locatedIn');

export async function loadWorldGraph(campaignId: string, keys: CampaignKeys, identity: Identity, lang: string): Promise<WikiGraph> {
  const wiki = await loadWiki(campaignId, keys, identity);
  return buildWikiGraph(wiki.items, lang);
}

/** The chain from the top down to the node itself ("Continent > Kingdom > City") */
export function worldPath(graph: WikiGraph, id: string): WikiItem[] {
  const item = graph.byId.get(id);
  if (!item) return [];
  const field = GROUP_TYPES.has(item.payload.type) ? 'partOf' : 'locatedIn';
  return [...ancestors(graph, item, field)].reverse().concat(item);
}

/** Tree of the nodes of one kind (with their ancestors, so every node has its place) */
export function worldTree(graph: WikiGraph, kind: WorldKind): WikiTreeNode[] {
  return wikiTree(graph, hierarchyOf(kind), (item) => matchesKind(item.payload.type, kind));
}

/** Nodes of one kind matching the query, sorted by title */
export function searchWorld(graph: WikiGraph, query: string, kind: WorldKind): WikiItem[] {
  return searchWiki(graph, query).filter((item) => matchesKind(item.payload.type, kind));
}

export interface NewWorldNode {
  campaignId: string;
  title: string;
  type: WikiType;
  /** Node above it: located in (places, persons) or part of (organizations) */
  parentId: string | null;
  /** 'party' for every member, 'gm' for DM roles only */
  visibility: 'party' | 'gm';
}

export class WorldNodeError extends Error {}

/**
 * Creates a minimal node (title, type, parent, visibility) without the wiki
 * page; DM roles fill in the rest in the codex. Returns its id.
 */
export async function createWorldNode(input: NewWorldNode, keys: CampaignKeys, identity: Identity): Promise<string> {
  const title = input.title.trim();
  if (!title || title.length > WIKI_LIMITS.title) throw new WorldNodeError('title');
  const id = uuidV7();
  const payload = newWikiPayload(uuidV7(), title);
  payload.type = input.type;
  if (input.parentId) {
    if (GROUP_TYPES.has(input.type)) payload.links.partOf = { id: input.parentId };
    else payload.links.locatedIn = input.parentId;
  }
  await saveWithRetry(() => saveCampaignContent({ campaignId: input.campaignId, id, kind: 'wiki', visibility: input.visibility, payload: cleanWikiPayload(payload, id) }, keys, identity));
  return id;
}
