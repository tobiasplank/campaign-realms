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
 *
 * What an entry for every member links to but only DM roles read stands in a
 * row of its own (links.ts). `loadWorldNodes` puts both together for DM
 * roles, `saveWorldNode` takes them apart; no other code reads or writes
 * entries.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import type { CampaignContentVisibility } from '../../types/database.types';
import { uuidV7 } from '../crypto/campaignContent';
import { ContentRequestError, deleteCampaignContent, fetchCampaignContent, fetchContentOutline, openCampaignContent, requestContentOutline, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { WORLD_CONTENT } from './kinds';
import { saveWithRetry } from '../campaignContent/library';
import { keepAiMark, type AiMarked } from '../campaignContent/aiMark';
import type { ContentRecord } from '../campaignContent/wire';
import { fitsWithoutRow, isHiddenWhereabouts, isPersonSecret, LINK_FIELDS, linksRowId, NO_LINKS, sameLinks, splitLinks, stillNamed, type NodeLinks, type SplitLinks, type VisibilityOf, type WorldLinksPayload } from './links';
import { mergeWhereabouts, NO_PLACES, samePlaces, sameWhereabouts, splitWhereabouts, whereaboutsRowId, type HiddenPlaces, type SplitWhereabouts } from './hiddenWhereabouts';
import { refused, writeKeyedRow } from './rows';
import type { WorldSecretPayload } from './secret';
import { openTies, storeTies, subjectKey, tiesInRows, type OpenTies } from './tieRows';
import { cleanTies, hasTies, hiddenRanks, mergeTies, mirrorOf, NO_TIES, splitTies, tiesBefore, tiesOf, type WorldTies } from './ties';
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

type WorldIcon = 'globe' | 'crown' | 'trees' | 'castle' | 'home' | 'landmark' | 'shield' | 'swords' | 'map-pin' | 'flag' | 'users' | 'user';
const TYPE_ICONS: Partial<Record<string, WorldIcon>> = { continent: 'globe', kingdom: 'crown', duchy: 'crown', region: 'trees', city: 'castle', village: 'home', building: 'landmark', organization: 'flag', authority: 'shield', military: 'swords' };

/** Icon of a node where it has no picture */
export const worldIcon = (type: string): WorldIcon => TYPE_ICONS[type] ?? (matchesKind(type, 'group') ? 'users' : matchesKind(type, 'person') ? 'user' : 'map-pin');

/** Types a new node of this kind may have */
export const typesOf = (kind: WorldKind): WorldType[] => WORLD_TYPES.filter((type) => matchesKind(type, kind));

export interface WorldNode {
  id: string;
  visibility: CampaignContentVisibility;
  /** With the hidden links, for readers who have them (DM roles) */
  payload: WorldNodePayload;
  updatedAt: string;
  /** The links as the entry itself names them */
  stored?: NodeLinks;
  /** The row with the hidden links */
  links?: OpenWorldLinks;
  /** Where an organization or person belongs, as far as the reader may know; places have none (ties.ts) */
  ties?: WorldTies;
  tieRows?: OpenTies;
  /** What members would read of its ties without a row: the link the entry itself names */
  tiesWithout?: WorldTies;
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

/** A stored row of hidden links */
interface LinksRow extends NodeLinks {
  handle: ContentHandle;
  rekey: boolean;
}

/**
 * The hidden links of an entry and the row they stand in. Two rows exist only
 * when two DM roles created them at the same moment with different versions
 * of the DM key: then every browser writes to the one with the lowest id,
 * `others` count until that one holds their links, and are emptied then.
 */
export interface OpenWorldLinks extends LinksRow {
  others: LinksRow[];
}

const linksOf = (value: Partial<NodeLinks>): NodeLinks => ({ parentId: value.parentId ?? null, wikiId: value.wikiId ?? null });

/** Links stand in more rows than the one that is written to */
export const isScattered = (links: OpenWorldLinks | null | undefined): boolean => links?.others.some((row) => !sameLinks(row, NO_LINKS)) ?? false;

/** One row of an entry, or several put together: of each link the newest counts. `rows` newest first */
function gathered(rows: readonly LinksRow[]): OpenWorldLinks {
  const [first, ...others] = [...rows].sort((a, b) => (a.handle.id < b.handle.id ? -1 : 1));
  const newest = (field: keyof NodeLinks) => rows.find((row) => row[field] !== null)?.[field] ?? null;
  return { ...first, parentId: newest('parentId'), wikiId: newest('wikiId'), others };
}

/** Hidden links by entry; `records` newest first. `whole`: no row was closed to these keys */
async function openWorldLinks(records: readonly ContentRecord[], keys: CampaignKeys, identity: Identity): Promise<{ byNode: Map<string, OpenWorldLinks>; whole: boolean }> {
  const rows = new Map<string, LinksRow[]>();
  let whole = true;
  for (const record of records) {
    const opened = await openCampaignContent(WORLD_CONTENT, record, keys, identity).catch(() => null);
    if (!opened || (!opened.ok && opened.reason === 'no-key')) whole = false;
    if (!opened?.ok || opened.value.kind !== 'world_secret' || isPersonSecret(opened.value.payload) || isHiddenWhereabouts(opened.value.payload)) continue;
    const { payload } = opened.value;
    const row: LinksRow = { ...linksOf(payload), handle: opened.handle, rekey: record.rekeyRequired };
    const known = rows.get(payload.worldId);
    if (known) known.push(row);
    else rows.set(payload.worldId, [row]);
  }
  return { byNode: new Map([...rows].map(([worldId, list]) => [worldId, gathered(list)])), whole };
}

export interface OpenWorldNodes {
  nodes: WorldNode[];
  /** Every entry was opened */
  complete: boolean;
  /** No row of hidden links was closed to these keys */
  whole: boolean;
}

/** Every entry the reader can open */
export async function openWorldNodes(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenWorldNodes> {
  const isDm = Boolean(keys.keys.dm);
  const records = await fetchCampaignContent(campaignId, isDm ? ['world', 'world_secret', 'world_ties'] : ['world', 'world_ties']);
  const { byNode, whole } = await openWorldLinks(records.filter((record) => record.kind === 'world_secret'), keys, identity);
  const { bySubject } = await openTies(records, keys, identity);
  const nodes: WorldNode[] = [];
  await Promise.all(
    records.map(async (record) => {
      if (record.kind !== 'world') return;
      const opened = await openCampaignContent(WORLD_CONTENT, record, keys, identity).catch(() => null);
      if (!opened?.ok || opened.value.kind !== 'world') return;
      const { payload } = opened.value;
      const links = byNode.get(record.id);
      nodes.push({
        id: record.id,
        visibility: record.visibility,
        payload: links ? { ...payload, parentId: payload.parentId ?? links.parentId, wikiId: payload.wikiId ?? links.wikiId } : payload,
        updatedAt: record.updatedAt,
        stored: linksOf(payload),
        ...(links ? { links } : {}),
        handle: opened.handle,
        record,
      });
    }),
  );
  const types = new Map(nodes.map((node) => [node.id, node.payload.type as string]));
  for (const node of nodes) {
    const { type, parentId } = node.payload;
    const rows = bySubject.get(subjectKey({ kind: 'world', id: node.id }));
    if (rows) node.tieRows = rows;
    if (!hasTies(type)) continue;
    node.ties = tiesOf(rows ? tiesInRows(rows) : [], type, parentId, (id) => types.get(id));
    node.tiesWithout = tiesBefore(type, node.stored?.parentId ?? null, (id) => types.get(id));
  }
  const complete = nodes.length === records.filter((record) => record.kind === 'world').length;
  if (isDm || !nodes.some((node) => node.payload.wikiId)) return { nodes, complete, whole };
  // An article for some players only: the others are not told that there is one
  const readable = new Set((await fetchContentOutline(campaignId).catch(() => [])).map((row) => row.id));
  return { nodes: nodes.map((node) => (node.payload.wikiId && !readable.has(node.payload.wikiId) ? { ...node, payload: { ...node.payload, wikiId: null } } : node)), complete, whole };
}

export const loadWorldNodes = async (campaignId: string, keys: CampaignKeys, identity: Identity): Promise<WorldNode[]> => (await openWorldNodes(campaignId, keys, identity)).nodes;

export async function loadWorldGraph(campaignId: string, keys: CampaignKeys, identity: Identity, lang: string): Promise<WorldGraph> {
  return buildWorldGraph(await loadWorldNodes(campaignId, keys, identity), lang);
}

export class WorldNodeError extends Error {}

/** The save would change the row of hidden links, which its writer may not (`rowLocked`); nothing was written */
export class HiddenLinksError extends WorldNodeError {}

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
  /** Of an organization or person: then `parentId` follows from them. Without it they stay as they are */
  ties?: WorldTies;
  /** Created through the assistant; a stored mark stays on later saves, `false` removes it */
  ai?: AiMarked['ai'];
}

/** Who reads what in the campaign, as it is on the server now */
export async function contentVisibility(campaignId: string): Promise<Map<string, CampaignContentVisibility>> {
  return new Map((await requestContentOutline(campaignId)).map((row) => [row.id, row.visibility]));
}

/**
 * Writes a row of hidden links. Its id is the same for every DM role
 * (`linksRowId`), so of two who create it at once one is refused, and it is
 * never deleted while the entry exists, only emptied, so every change of it is
 * checked against the version it was made from.
 */
async function writeRow(campaignId: string, worldId: string, links: NodeLinks, row: LinksRow | null, keys: CampaignKeys, identity: Identity): Promise<LinksRow> {
  const dm = keys.keys.dm;
  if (!dm) throw new WorldNodeError('keys-missing');
  const payload: WorldLinksPayload = { v: 1, worldId: worldId.toLowerCase(), ...(links.parentId ? { parentId: links.parentId } : {}), ...(links.wikiId ? { wikiId: links.wikiId } : {}) };
  const handle = await writeKeyedRow(campaignId, { kind: 'world_secret', visibility: 'gm', payload }, row, () => linksRowId(campaignId, worldId, dm.key), keys, identity);
  return { ...linksOf(links), handle, rekey: false };
}

/** Writes the hidden links into the one row that counts */
const writeLinks = async (campaignId: string, worldId: string, links: NodeLinks, before: OpenWorldLinks | null, keys: CampaignKeys, identity: Identity): Promise<OpenWorldLinks> => ({
  ...(await writeRow(campaignId, worldId, links, before, keys, identity)),
  others: before?.others ?? [],
});

/** Empties the other rows of an entry once the one that counts holds their links */
async function emptyOthers(campaignId: string, worldId: string, links: OpenWorldLinks, keys: CampaignKeys, identity: Identity): Promise<void> {
  for (const row of links.others) if (!sameLinks(row, NO_LINKS)) await writeRow(campaignId, worldId, NO_LINKS, row, keys, identity);
}

/** The entry alone, as it is to be stored */
const storeEntry = (campaignId: string, id: string, visibility: 'party' | 'gm', payload: WorldNodePayload, previous: WorldNode | null, keys: CampaignKeys, identity: Identity): Promise<ContentHandle> =>
  saveWithRetry(() =>
    saveCampaignContent(WORLD_CONTENT, { campaignId, kind: 'world', visibility, payload, ...(previous?.handle ? { previous: previous.handle, rekey: previous.record?.rekeyRequired === true } : { id }) }, keys, identity),
  );

/**
 * Stores an entry and its hidden links in an order in which no interruption
 * loses a link: a link is written to its new place before it leaves the old
 * one, and the entry wins while it stands in both. Whoever takes a link out
 * of an entry writes the row first, even when it holds the link already:
 * another DM who prepared the same and is refused then finds the row changed
 * and can't take it back.
 */
export async function storeWorldNode(
  campaignId: string,
  id: string,
  visibility: 'party' | 'gm',
  payload: WorldNodePayload,
  { open, hidden }: SplitLinks,
  previous: WorldNode | null,
  keys: CampaignKeys,
  identity: Identity,
): Promise<void> {
  const before = previous?.links ?? null;
  // A link on its way back into the entry stays in the row until the entry holds it
  const during = { ...hidden };
  for (const field of LINK_FIELDS) if (open[field] && before) during[field] = before[field];
  const leaving = stillNamed(LINK_FIELDS, hidden, previous?.stored);
  const row = leaving || isScattered(before) || !sameLinks(during, before ?? NO_LINKS) ? await writeLinks(campaignId, id, during, before, keys, identity) : null;
  try {
    if (row) await emptyOthers(campaignId, id, row, keys, identity);
    if (!previous || !sameEntry(previous, visibility, payload, open)) await storeEntry(campaignId, id, visibility, { ...payload, ...open }, previous, keys, identity);
  } catch (err) {
    // Somebody else changed the entry: what it says now must not meet the links meant for ours
    if (row && refused(err)) await writeLinks(campaignId, id, before ?? NO_LINKS, row, keys, identity).catch((undoErr: unknown) => console.error('[world] Taking hidden links back failed:', undoErr));
    throw err;
  }
  if (sameLinks(during, hidden)) return;
  // Left over it changes nothing; the DM automat clears it (reconcileLinks.ts)
  await writeLinks(campaignId, id, hidden, row ?? before, keys, identity).catch((err: unknown) => console.error('[world] Clearing hidden links failed:', err));
}

export interface SaveWorldOptions {
  /** Who reads what, when the caller knows; otherwise the server is asked */
  visibilityOf?: VisibilityOf;
  /** For writers who may not change rows of hidden links (the assistant): such a save fails with `HiddenLinksError` before anything is written */
  rowLocked?: boolean;
  /** Which ranks of an organization only DM roles know of (`hiddenRanks`); without it those that were apart so far */
  isHiddenRank?: (rank: string) => boolean;
}

/**
 * Creates a node, or stores a new version of `previous` (DM roles). Returns
 * its id. Links to what players can't read go into a row for DM roles.
 */
export async function saveWorldNode(input: WorldNodeInput, previous: WorldNode | null, keys: CampaignKeys, identity: Identity, options: SaveWorldOptions = {}): Promise<string> {
  const title = input.title.trim();
  const summary = (input.summary ?? '').trim();
  if (!title || title.length > WORLD_LIMITS.title || summary.length > WORLD_LIMITS.summary) throw new WorldNodeError('invalid');
  const id = previous?.id ?? input.id ?? uuidV7();
  // Ties a form entered, or those of the rows, which follow who reads the entry
  const ties = input.ties ? (hasTies(input.type) ? cleanTies(input.ties, id) : NO_TIES) : previous?.tieRows ? mergeTies(tiesInRows(previous.tieRows)) : null;
  let readers = options.visibilityOf;
  if (!readers && input.visibility === 'party' && (ties || input.parentId || input.wikiId)) {
    const known = await contentVisibility(input.campaignId);
    readers = (target) => known.get(target);
  }
  const visibilityOf: VisibilityOf = readers ?? (() => undefined);
  const tiesNow = mergeTies([...(previous?.tieRows?.party.map((row) => row.ties) ?? []), previous?.tiesWithout ?? NO_TIES]);
  const splitOfTies = ties && splitTies(input.visibility, ties, tiesNow, visibilityOf, options.isHiddenRank ?? (previous ? hiddenRanks(previous, []) : undefined));
  const before = previous ? { parentId: previous.payload.parentId, ties: previous.ties ?? NO_TIES } : null;
  // A caller without ties who names another link means that one
  const mirrors = splitOfTies && !options.rowLocked && hasTies(input.type) && (input.ties || input.parentId === before?.parentId);
  const parentId = mirrors ? mirrorOf(input.visibility === 'gm' ? splitOfTies.hidden : splitOfTies.open, before) : input.parentId;
  const links: NodeLinks = { parentId: parentId && parentId !== id ? parentId : null, wikiId: input.wikiId ?? null };
  // No form knows these yet (plan 20261224_plan_world_tree.md, phase 4): what the entry holds stays
  const { image, memberOf } = previous?.payload ?? {};
  const payload = keepAiMark<WorldNodePayload>({ v: 1, title, type: input.type, summary, ...links, ...(image ? { image } : {}), ...(memberOf ? { memberOf } : {}), ...(input.ai !== undefined ? { ai: input.ai } : {}) }, previous?.payload);
  const split = splitLinks(input.visibility, links, previous?.stored ?? null, visibilityOf);
  if (options.rowLocked) {
    if (!fitsWithoutRow(split, previous) || input.ties) throw new HiddenLinksError('hidden-links');
    await storeEntry(input.campaignId, id, input.visibility, { ...payload, ...split.open }, previous, keys, identity);
    return id;
  }
  const storeNode = async () => {
    await storeWorldNode(input.campaignId, id, input.visibility, payload, split, previous, keys, identity);
  };
  const storeItsTies = async () => {
    if (!ties || !splitOfTies) return;
    // Without a row members read what the entry itself names from now on
    const kindOf = (target: string) => (ties.places.includes(target) ? 'city' : 'organization');
    const without = tiesBefore(input.type, split.open.parentId, kindOf);
    await storeTies({ campaignId: input.campaignId, of: { kind: 'world', id }, split: splitOfTies, rows: previous?.tieRows, without, hidden: input.visibility === 'gm' }, keys, identity);
  };
  // Ties never belong to an entry their readers don't know: a new or opened one goes first, one that is hidden last
  const entryFirst = !previous || (previous.visibility === 'gm' && input.visibility === 'party');
  for (const step of entryFirst ? [storeNode, storeItsTies] : [storeItsTies, storeNode]) await step();
  return id;
}

const wordsOf = ({ title, type, summary, ai, image, memberOf }: WorldNodePayload): string => JSON.stringify([title, type, summary, ai ?? null, image ?? null, memberOf ?? null]);

/** Nothing in the entry itself would change: its time and version then stay, also when a hidden link or tie changes */
function sameEntry(previous: WorldNode, visibility: 'party' | 'gm', payload: WorldNodePayload, open: NodeLinks): boolean {
  if (!previous.stored || !previous.handle || previous.record?.rekeyRequired || previous.visibility !== visibility) return false;
  return sameLinks(open, previous.stored) && wordsOf(payload) === wordsOf(previous.payload);
}

/** Stores new nodes in the order given (codex import); `onStored` hears of each */
export async function importWorldNodes(campaignId: string, inputs: readonly WorldNodeInput[], keys: CampaignKeys, identity: Identity, onStored: () => void): Promise<void> {
  const known = await contentVisibility(campaignId);
  // Nodes of this run that come later count as well
  for (const input of inputs) if (input.id) known.set(input.id, input.visibility);
  for (const input of inputs) {
    await saveWorldNode(input, null, keys, identity, { visibilityOf: (id) => known.get(id) });
    onStored();
  }
}

/** Shorthand for pickers: a minimal node with name, type, parent and visibility */
export const createWorldNode = (input: WorldNodeInput, keys: CampaignKeys, identity: Identity): Promise<string> => saveWorldNode(input, null, keys, identity);

/** Deletes a node with its hidden links and ties; a row left behind belongs to nothing and is never shown */
export async function deleteWorldNode(campaignId: string, node: Pick<WorldNode, 'id' | 'links' | 'tieRows'>): Promise<void> {
  await deleteCampaignContent(campaignId, node.id);
  const rows = [...(node.links ? [node.links, ...node.links.others] : []), ...(node.tieRows ? [...node.tieRows.gm, ...node.tieRows.party] : [])];
  for (const { handle } of rows) await deleteCampaignContent(campaignId, handle.id).catch((err: unknown) => console.error('[world] Deleting hidden links failed:', err));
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
    if (!opened?.ok || opened.value.kind !== 'world_secret') continue;
    const { payload } = opened.value;
    if (!isPersonSecret(payload) || result.has(payload.worldId)) continue;
    result.set(payload.worldId, { id: record.id, payload, handle: opened.handle });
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
  /** With the hidden places, for readers who have them (DM roles) */
  whereabouts: WhereaboutsPayload;
  /** The open row as it is on the server, null while none exists */
  stored: WhereaboutsPayload | null;
  handle: ContentHandle | null;
  /** DM roles: the row of hidden places */
  hidden: { places: HiddenPlaces; handle: ContentHandle; rekey: boolean } | null;
  /** Older rows that count for nothing, but players still receive them */
  superseded: { id: string; payload: WhereaboutsPayload }[];
  /** Rows for DM roles these keys don't open; hidden places may stand in one */
  closed: boolean;
}

/** Where parties and characters are: one row per campaign, the newest wins; DM roles also read the hidden places */
export async function loadWhereabouts(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenWhereabouts> {
  const records = await fetchCampaignContent(campaignId, keys.keys.dm ? ['whereabouts', 'world_secret'] : ['whereabouts']);
  const rows: { payload: WhereaboutsPayload; handle: ContentHandle; at: string }[] = [];
  let hidden: (NonNullable<OpenWhereabouts['hidden']> & { at: string }) | null = null;
  let closed = false;
  for (const record of records) {
    const opened = await openCampaignContent(WORLD_CONTENT, record, keys, identity).catch(() => null);
    if (record.kind === 'world_secret' && (!opened || (!opened.ok && opened.reason === 'no-key'))) closed = true;
    if (!opened?.ok) continue;
    if (opened.value.kind === 'whereabouts') rows.push({ payload: opened.value.payload, handle: opened.handle, at: record.updatedAt });
    else if (opened.value.kind === 'world_secret' && isHiddenWhereabouts(opened.value.payload) && (!hidden || record.updatedAt > hidden.at)) {
      hidden = { places: opened.value.payload.whereabouts, handle: opened.handle, rekey: record.rekeyRequired, at: record.updatedAt };
    }
  }
  const [newest, ...older] = rows.sort((a, b) => (a.at < b.at ? 1 : -1));
  return {
    whereabouts: mergeWhereabouts(newest?.payload ?? EMPTY_WHEREABOUTS, hidden?.places ?? NO_PLACES),
    stored: newest?.payload ?? null,
    handle: newest?.handle ?? null,
    hidden,
    superseded: older.map(({ payload, handle }) => ({ id: handle.id, payload })),
    closed,
  };
}

/** Whether hidden and open places stand where `split` puts them */
export const whereaboutsInPlace = (current: OpenWhereabouts, { open, hidden }: SplitWhereabouts): boolean =>
  sameWhereabouts(open, current.stored ?? EMPTY_WHEREABOUTS) && samePlaces(hidden, current.hidden?.places ?? NO_PLACES);

/**
 * Stores both rows in an order in which no interruption loses a place or
 * shows a hidden one: a place is written to the hidden row before it leaves
 * the open one, and leaves the hidden row only after the open one is stored.
 */
/** Whether the row everyone reads names a party or character at a place that belongs into the hidden row */
export const stillPlaced = (stored: WhereaboutsPayload | null, hidden: HiddenPlaces): boolean =>
  Object.keys(hidden.parties).some((id) => stored?.parties[id]) || Object.keys(hidden.characters).some((id) => stored?.characters[id]);

export async function storeWhereabouts(campaignId: string, { open, hidden }: SplitWhereabouts, current: OpenWhereabouts, keys: CampaignKeys, identity: Identity): Promise<OpenWhereabouts> {
  const dm = keys.keys.dm;
  if (!dm) throw new WorldNodeError('keys-missing');
  const before = current.hidden?.places ?? NO_PLACES;
  // A second row beside one these keys don't open would leave two that say different things
  if (current.closed && !current.hidden && (current.stored?.apart || !samePlaces(hidden, NO_PLACES))) throw new WorldNodeError('keys-missing');
  let row = current.hidden && { handle: current.hidden.handle, rekey: current.hidden.rekey };
  const writeHidden = async (places: HiddenPlaces) => {
    row = { handle: await writeKeyedRow(campaignId, { kind: 'world_secret', visibility: 'gm', payload: { v: 1, whereabouts: places } }, row, () => whereaboutsRowId(campaignId, 'hidden', dm.key), keys, identity), rekey: false };
  };
  const during: HiddenPlaces = { parties: { ...before.parties, ...hidden.parties }, characters: { ...before.characters, ...hidden.characters } };
  // Also when the row holds the place already: another DM who prepared the same and is refused then can't take it back
  const leaving = stillPlaced(current.stored, hidden);
  const hiding = leaving || !samePlaces(during, before);
  if (hiding) await writeHidden(during);
  // The open row is stored first also when it names the place already: another DM who is still hiding it is refused then
  const clearing = !samePlaces(during, hidden);
  let { stored, handle } = current;
  if (!current.handle || clearing || !sameWhereabouts(open, current.stored ?? EMPTY_WHEREABOUTS)) {
    const at = current.handle ? { previous: current.handle } : { id: await whereaboutsRowId(campaignId, 'open', dm.key) };
    try {
      handle = await saveWithRetry(() => saveCampaignContent(WORLD_CONTENT, { campaignId, kind: 'whereabouts', visibility: 'party', payload: open, ...at }, keys, identity));
      stored = open;
    } catch (err) {
      // Somebody else moved them: what the open row says now must not meet the places meant for ours
      if (hiding && refused(err)) await writeHidden(before).catch((undoErr: unknown) => console.error('[world] Taking hidden places back failed:', undoErr instanceof ContentRequestError ? undoErr.status : 'unknown'));
      throw err;
    }
  }
  if (clearing) await writeHidden(hidden);
  return { ...current, whereabouts: mergeWhereabouts(open, hidden), stored, handle, hidden: row && { ...row, places: hidden } };
}

/** DM roles: stores where parties and characters are; `current` as it was loaded. Returns how they are stored now */
export async function saveWhereabouts(campaignId: string, whereabouts: WhereaboutsPayload, current: OpenWhereabouts, keys: CampaignKeys, identity: Identity): Promise<OpenWhereabouts> {
  const known = await contentVisibility(campaignId);
  return storeWhereabouts(campaignId, splitWhereabouts(whereabouts, current.stored, (id) => known.get(id)), current, keys, identity);
}
