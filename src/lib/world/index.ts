/**
 * World register (phase W0, plan 20261212_plan_alpha_launch section 8,
 * decision of 12.12.): places, organizations and persons are register
 * entries of their own (campaign_content of kind 'world', node.ts), each
 * optionally linked to a wiki article. The register exists with or without
 * the codex module.
 *
 * Other modules store references (`world:<content id>`) in their own
 * encrypted data, never copies. A reader who can't open a node sees
 * "unknown place" instead. The graph is built in the browser from the
 * nodes the reader can open; links to hidden nodes are left out.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import type { CampaignContentVisibility } from '../../types/database.types';
import { uuidV7 } from '../crypto/campaignContent';
import { deleteCampaignContent, fetchCampaignContent, openCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { WORLD_CONTENT } from './kinds';
import { saveWithRetry } from '../campaignContent/library';
import { keepAiMark, type AiMarked } from '../campaignContent/aiMark';
import type { ContentRecord } from '../campaignContent/wire';
import type { WorldSecretPayload } from './secret';
import { WORLD_GROUP_TYPES, WORLD_LIMITS, WORLD_PERSON_TYPES, WORLD_PLACE_TYPES, WORLD_TYPES, type WorldNodePayload, type WorldType } from './node';
import { UUID } from '../validate';
import { EMPTY_WHEREABOUTS, type WhereaboutsPayload } from './whereabouts';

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

export function matchesKind(type: string, kind: WorldKind): boolean {
  if (kind === 'place') return (WORLD_PLACE_TYPES as readonly string[]).includes(type);
  if (kind === 'group') return (WORLD_GROUP_TYPES as readonly string[]).includes(type);
  if (kind === 'person') return (WORLD_PERSON_TYPES as readonly string[]).includes(type);
  return true;
}

/** Icon of a node in lists */
export const worldIcon = (type: string): 'map-pin' | 'users' | 'user' => (matchesKind(type, 'group') ? 'users' : matchesKind(type, 'person') ? 'user' : 'map-pin');

/** Types a new node of this kind may have */
export const typesOf = (kind: WorldKind): WorldType[] => WORLD_TYPES.filter((type) => matchesKind(type, kind));

export interface WorldNode {
  id: string;
  visibility: CampaignContentVisibility;
  payload: WorldNodePayload;
  updatedAt: string;
  handle?: ContentHandle;
  record?: ContentRecord;
}

export interface WorldGraph {
  /** Sorted by title */
  nodes: WorldNode[];
  byId: Map<string, WorldNode>;
  /** Visible nodes directly below a node */
  children: Map<string, WorldNode[]>;
  /** Register node linked to a wiki entry */
  byWikiId: Map<string, WorldNode>;
}

export interface WorldTreeNode {
  node: WorldNode;
  children: WorldTreeNode[];
}

export function buildWorldGraph(nodes: readonly WorldNode[], lang: string): WorldGraph {
  const collator = new Intl.Collator(lang, { sensitivity: 'base', numeric: true });
  const sorted = [...nodes].sort((a, b) => collator.compare(a.payload.title, b.payload.title));
  const byId = new Map(sorted.map((node) => [node.id, node]));
  const children = new Map<string, WorldNode[]>();
  const byWikiId = new Map<string, WorldNode>();
  for (const node of sorted) {
    const parent = node.payload.parentId;
    if (parent && parent !== node.id && byId.has(parent)) {
      const list = children.get(parent);
      if (list) list.push(node);
      else children.set(parent, [node]);
    }
    if (node.payload.wikiId && !byWikiId.has(node.payload.wikiId)) byWikiId.set(node.payload.wikiId, node);
  }
  return { nodes: sorted, byId, children, byWikiId };
}

/** The chain from the top down to the node itself ("Continent > Kingdom > City"), stopping at hidden nodes and loops */
export function worldPath(graph: WorldGraph, id: string): WorldNode[] {
  const path: WorldNode[] = [];
  const seen = new Set<string>();
  let current = graph.byId.get(id);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.unshift(current);
    current = current.payload.parentId ? graph.byId.get(current.payload.parentId) : undefined;
  }
  return path;
}

/** Nodes below a node, at any depth (to keep a parent from moving into its own subtree) */
export function descendantIds(graph: WorldGraph, id: string): Set<string> {
  const result = new Set<string>();
  const visit = (nodeId: string) => {
    for (const child of graph.children.get(nodeId) ?? []) {
      if (result.has(child.id)) continue;
      result.add(child.id);
      visit(child.id);
    }
  };
  visit(id);
  return result;
}

/**
 * Tree of the nodes of one kind, with the nodes above them so every node
 * keeps its place. Roots are nodes without a visible parent; each node
 * appears once, nodes in a loop at the end.
 */
export function worldTree(graph: WorldGraph, kind: WorldKind = 'any'): WorldTreeNode[] {
  const wanted = new Set<string>();
  for (const node of graph.nodes) {
    if (!matchesKind(node.payload.type, kind)) continue;
    for (const item of worldPath(graph, node.id)) wanted.add(item.id);
  }
  const placed = new Set<string>();
  const build = (node: WorldNode): WorldTreeNode => {
    placed.add(node.id);
    return { node, children: (graph.children.get(node.id) ?? []).filter((child) => wanted.has(child.id) && !placed.has(child.id)).map(build) };
  };
  const roots: WorldTreeNode[] = [];
  for (const node of graph.nodes) {
    if (!wanted.has(node.id)) continue;
    const parent = node.payload.parentId;
    if (parent && parent !== node.id && graph.byId.has(parent)) continue;
    roots.push(build(node));
  }
  for (const node of graph.nodes) if (wanted.has(node.id) && !placed.has(node.id)) roots.push(build(node));
  return roots;
}

/** Nodes of one kind matching every word of the query (name, summary) */
export function searchWorld(graph: WorldGraph, query: string, kind: WorldKind = 'any'): WorldNode[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return graph.nodes.filter((node) => {
    if (!matchesKind(node.payload.type, kind)) return false;
    const text = `${node.payload.title} ${node.payload.summary}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

// ---------------------------------------------------------------------------
// Loading and saving
// ---------------------------------------------------------------------------

export async function loadWorldNodes(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<WorldNode[]> {
  const records = await fetchCampaignContent(campaignId, ['world']);
  const nodes: WorldNode[] = [];
  await Promise.all(
    records.map(async (record) => {
      const opened = await openCampaignContent(WORLD_CONTENT, record, keys, identity).catch(() => null);
      if (opened?.ok && opened.value.kind === 'world') nodes.push({ id: record.id, visibility: record.visibility, payload: opened.value.payload, updatedAt: record.updatedAt, handle: opened.handle, record });
    }),
  );
  return nodes;
}

export async function loadWorldGraph(campaignId: string, keys: CampaignKeys, identity: Identity, lang: string): Promise<WorldGraph> {
  return buildWorldGraph(await loadWorldNodes(campaignId, keys, identity), lang);
}

export class WorldNodeError extends Error {}

export interface WorldNodeInput {
  campaignId: string;
  /** Id of a new node when others must name it first (codex import) */
  id?: string;
  title: string;
  type: WorldType;
  parentId: string | null;
  summary?: string;
  wikiId?: string | null;
  /** 'party' for every member, 'gm' for DM roles only */
  visibility: 'party' | 'gm';
  /** Created through the assistant; a stored mark stays on later saves, `false` removes it */
  ai?: AiMarked['ai'];
}

/** Creates a node, or stores a new version of `previous` (DM roles). Returns its id. */
export async function saveWorldNode(input: WorldNodeInput, previous: WorldNode | null, keys: CampaignKeys, identity: Identity): Promise<string> {
  const title = input.title.trim();
  const summary = (input.summary ?? '').trim();
  if (!title || title.length > WORLD_LIMITS.title || summary.length > WORLD_LIMITS.summary) throw new WorldNodeError('invalid');
  const id = previous?.id ?? input.id ?? uuidV7();
  const parentId = input.parentId && input.parentId !== id ? input.parentId : null;
  const payload = keepAiMark<WorldNodePayload>({ v: 1, title, type: input.type, parentId, summary, wikiId: input.wikiId ?? null, ...(input.ai !== undefined ? { ai: input.ai } : {}) }, previous?.payload);
  await saveWithRetry(() =>
    saveCampaignContent(
      WORLD_CONTENT,
      { campaignId: input.campaignId, kind: 'world', visibility: input.visibility, payload, ...(previous?.handle ? { previous: previous.handle, rekey: previous.record?.rekeyRequired === true } : { id }) },
      keys,
      identity,
    ),
  );
  return id;
}

/** Shorthand for pickers: a minimal node with name, type, parent and visibility */
export const createWorldNode = (input: WorldNodeInput, keys: CampaignKeys, identity: Identity): Promise<string> => saveWorldNode(input, null, keys, identity);

export async function deleteWorldNode(campaignId: string, id: string): Promise<void> {
  await deleteCampaignContent(campaignId, id);
}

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

// ---------------------------------------------------------------------------
// DM-only links of persons (questions 7 and 17, secret.ts)
// ---------------------------------------------------------------------------

export interface OpenWorldSecret {
  id: string;
  payload: WorldSecretPayload;
  handle: ContentHandle;
}

/** Links of every person, by world node id (DM roles; newest row wins) */
export async function loadWorldSecrets(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<Map<string, OpenWorldSecret>> {
  const records = await fetchCampaignContent(campaignId, ['world_secret']);
  const result = new Map<string, OpenWorldSecret>();
  // Newest first from the server: the first row per node wins
  for (const record of records) {
    const opened = await openCampaignContent(WORLD_CONTENT, record, keys, identity).catch(() => null);
    if (!opened?.ok || opened.value.kind !== 'world_secret' || result.has(opened.value.payload.worldId)) continue;
    result.set(opened.value.payload.worldId, { id: record.id, payload: opened.value.payload, handle: opened.handle });
  }
  return result;
}

/** Stores the links of a person; without any link the row is deleted */
export async function saveWorldSecret(
  campaignId: string,
  worldId: string,
  links: Pick<WorldSecretPayload, 'npcId' | 'statBlock'>,
  previous: OpenWorldSecret | null,
  keys: CampaignKeys,
  identity: Identity,
): Promise<void> {
  if (!links.npcId && !links.statBlock) {
    if (previous) await deleteCampaignContent(campaignId, previous.id);
    return;
  }
  if (previous && previous.payload.npcId === links.npcId && JSON.stringify(previous.payload.statBlock) === JSON.stringify(links.statBlock)) return;
  const payload: WorldSecretPayload = { v: 1, worldId: worldId.toLowerCase(), npcId: links.npcId, statBlock: links.statBlock };
  await saveWithRetry(() => saveCampaignContent(WORLD_CONTENT, { campaignId, kind: 'world_secret', visibility: 'gm', payload, ...(previous ? { previous: previous.handle } : { id: uuidV7() }) }, keys, identity));
}

// ---------------------------------------------------------------------------
// Whereabouts (plan 20261220_plan_session_and_sheet_polish.md, phase 6)
// ---------------------------------------------------------------------------

export interface OpenWhereabouts {
  whereabouts: WhereaboutsPayload;
  /** The stored row, null while none exists */
  handle: ContentHandle | null;
}

/** Where parties and characters are: one row per campaign, the newest wins */
export async function loadWhereabouts(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenWhereabouts> {
  const records = await fetchCampaignContent(campaignId, ['whereabouts']);
  let newest: { payload: WhereaboutsPayload; handle: ContentHandle; at: string } | null = null;
  for (const record of records) {
    const opened = await openCampaignContent(WORLD_CONTENT, record, keys, identity).catch(() => null);
    if (!opened?.ok || opened.value.kind !== 'whereabouts') continue;
    if (!newest || record.updatedAt > newest.at) newest = { payload: opened.value.payload, handle: opened.handle, at: record.updatedAt };
  }
  return { whereabouts: newest?.payload ?? EMPTY_WHEREABOUTS, handle: newest?.handle ?? null };
}

/** DM roles: stores where parties and characters are */
export async function saveWhereabouts(campaignId: string, whereabouts: WhereaboutsPayload, previous: ContentHandle | null, keys: CampaignKeys, identity: Identity): Promise<void> {
  await saveWithRetry(() => saveCampaignContent(WORLD_CONTENT, { campaignId, kind: 'whereabouts', visibility: 'party', payload: whereabouts, ...(previous ? { previous } : { id: uuidV7() }) }, keys, identity));
}
