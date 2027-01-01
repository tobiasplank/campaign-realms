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
 * entries. What writes stands in `saving.ts` and loads with the first save.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import type { CampaignContentVisibility } from '../../types/database.types';
import type { PortraitRef } from '../rules/srd521/parse';
import { fetchCampaignContent, fetchContentOutline, openCampaignContent, requestContentOutline, type ContentHandle } from '../campaignContent/client';
import { WORLD_CONTENT } from './kinds';
import type { AiMarked } from '../campaignContent/aiMark';
import type { ContentRecord } from '../campaignContent/wire';
import { isHiddenWhereabouts, isPersonSecret, isWorldLinks, type NodeLinks, type VisibilityOf } from './links';
import { mergeWhereabouts, NO_PLACES, type HiddenPlaces } from './hiddenWhereabouts';
import type { WorldSecretPayload } from './secret';
import { codeFile } from '../ui/codeFile';
import { ownWrite } from './ownWrites';
import { openTies, subjectKey, tiesInRows, type OpenTies } from './tieRows';
import { hasTies, tiesBefore, tiesOf, type Membership, type WorldTies } from './ties';
import { WORLD_GROUP_TYPES, WORLD_PERSON_TYPES, WORLD_PLACE_TYPES, WORLD_TYPES, type WorldNodePayload, type WorldType } from './node';
import { OPENED_ROW } from './opened';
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

type WorldIcon = 'globe' | 'crown' | 'trees' | 'castle' | 'home' | 'landmark' | 'shield' | 'swords' | 'map-pin' | 'flag' | 'users' | 'user' | 'eye-off';
const TYPE_ICONS: Partial<Record<string, WorldIcon>> = { continent: 'globe', kingdom: 'crown', duchy: 'crown', region: 'trees', city: 'castle', village: 'home', building: 'landmark', organization: 'flag', authority: 'shield', military: 'swords' };

/** Icon of a node where it has no picture */
export const worldIcon = (type: string): WorldIcon => TYPE_ICONS[type] ?? (matchesKind(type, 'group') ? 'users' : matchesKind(type, 'person') ? 'user' : 'map-pin');

/** The same for an entry: an organization only DM roles know of says so at once */
export const signOf = ({ visibility, payload }: Pick<WorldNode, 'visibility' | 'payload'>): WorldIcon => (visibility === 'gm' && matchesKind(payload.type, 'group') ? 'eye-off' : worldIcon(payload.type));

/** Types a new node of this kind may have */
export const typesOf = (kind: WorldKind): WorldType[] => WORLD_TYPES.filter((type) => matchesKind(type, kind));

export interface CharacterFace {
  portrait: PortraitRef | null;
  /** Painted portrait shown without an own one */
  art?: string;
}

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
  /** A DM opened it on its own: it follows the readers of its article no longer (opened.ts) */
  opened?: boolean;
  /** Where an organization or person belongs, as far as the reader may know; places have none (ties.ts) */
  ties?: WorldTies;
  tieRows?: OpenTies;
  /** What members would read of its ties without a row: the link the entry itself names */
  tiesWithout?: WorldTies;
  /** Of a player character shown among the persons: its picture. It has no entry (views.ts) */
  character?: CharacterFace;
  handle?: ContentHandle;
  record?: ContentRecord;
}

/** Every row a run asks for before it stores the entry */
export const nodeRows = ({ handle, links, tieRows }: Pick<WorldNode, 'handle' | 'links' | 'tieRows'>): (ContentHandle | undefined)[] => [handle, links?.handle, ...[...(links?.others ?? []), ...(tieRows?.party ?? []), ...(tieRows?.gm ?? [])].map((row) => row.handle)];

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
  /** Of a member below its organization (views.ts) */
  membership?: Membership;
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
export function searchWorld(graph: Pick<WorldGraph, 'nodes'>, query: string, kind: WorldKind = 'any'): WorldNode[] {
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
export interface LinksRow extends NodeLinks {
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

export const linksOf = (value: Partial<NodeLinks>): NodeLinks => ({ parentId: value.parentId ?? null, wikiId: value.wikiId ?? null });

/** One row of an entry, or several put together: of each link the newest counts. `rows` newest first */
function gathered(rows: readonly LinksRow[]): OpenWorldLinks {
  const [first, ...others] = [...rows].sort((a, b) => (a.handle.id < b.handle.id ? -1 : 1));
  const newest = (field: keyof NodeLinks) => rows.find((row) => row[field] !== null)?.[field] ?? null;
  return { ...first, parentId: newest('parentId'), wikiId: newest('wikiId'), others };
}

/** Hidden links by entry; `records` newest first. `whole`: no row was closed to these keys */
async function openWorldLinks(records: readonly ContentRecord[], keys: CampaignKeys, identity: Identity): Promise<{ byNode: Map<string, OpenWorldLinks>; opened: ReadonlySet<string>; whole: boolean }> {
  const rows = new Map<string, LinksRow[]>();
  const openedIds = new Set<string>();
  let whole = true;
  for (const record of records) {
    const opened = await openCampaignContent(WORLD_CONTENT, record, keys, identity).catch(() => null);
    if (!opened || (!opened.ok && opened.reason === 'no-key')) whole = false;
    if (!opened?.ok || opened.value.kind !== 'world_secret') continue;
    const { payload } = opened.value;
    for (const id of OPENED_ROW.read(payload) ?? []) openedIds.add(id);
    if (!isWorldLinks(payload)) continue;
    const row: LinksRow = { ...linksOf(payload), handle: opened.handle, rekey: record.rekeyRequired };
    const known = rows.get(payload.worldId);
    if (known) known.push(row);
    else rows.set(payload.worldId, [row]);
  }
  return { byNode: new Map([...rows].map(([worldId, list]) => [worldId, gathered(list)])), opened: openedIds, whole };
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
  const { byNode, opened: openedIds, whole } = await openWorldLinks(records.filter((record) => record.kind === 'world_secret'), keys, identity);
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
        ...(openedIds.has(record.id) ? { opened: true } : {}),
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

export interface SaveWorldOptions {
  /** Who reads what, when the caller knows; otherwise the server is asked */
  visibilityOf?: VisibilityOf;
  /** For writers who may not change rows of hidden links (the assistant): such a save fails with `HiddenLinksError` before anything is written */
  rowLocked?: boolean;
  /**
   * Whether the caller decides who reads the entry. `decided`: a DM chose the
   * readers in the form of the entry, so one that is open stays open whatever
   * happens to its article (opened.ts). `silent`: about something else, an
   * entry that follows its article closes with it instead (`followsArticle`).
   */
  readers?: 'decided' | 'silent';
  /**
   * Which ranks of an organization only DM roles know of (`hiddenRanks`).
   * Without it those that were apart so far, and all of one that is opened:
   * the caller doesn't know who bears them, the DM automat then opens those
   * somebody bears openly (reconcileTies.ts).
   */
  isHiddenRank?: (rank: string) => boolean;
  /** What a DM said of single ranks; it counts before everything else, also for one members read so far */
  rankMarks?: ReadonlyMap<string, boolean>;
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

/** Every row a run asks for before it stores where they are */
export const whereaboutsRows = ({ handle, hidden }: OpenWhereabouts): (ContentHandle | null | undefined)[] => [handle, hidden?.handle];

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

// ---------------------------------------------------------------------------
// Writing: most pages only read, so the code for it comes when it is needed
// ---------------------------------------------------------------------------

type Saving = typeof import('./saving');
/** Forms load it with themselves (`savingToo`), so a page that goes offline or is older than the server can still say why it can't save */
const saving = () => codeFile(() => import('./saving'));

/** The part of a page together with the code it saves with */
export const savingToo = async <T>(part: Promise<T>): Promise<T> => (await Promise.all([part, saving()]))[0];

export const saveWorldNode: Saving['saveWorldNode'] = (...input) => ownWrite(async () => (await saving()).saveWorldNode(...input));
/** Shorthand for pickers: a minimal node with name, type, parent and visibility */
export const createWorldNode = (input: WorldNodeInput, keys: CampaignKeys, identity: Identity): Promise<string> => saveWorldNode(input, null, keys, identity);
export const deleteWorldNode: Saving['deleteWorldNode'] = (...input) => ownWrite(async () => (await saving()).deleteWorldNode(...input));
export const saveWorldSecret: Saving['saveWorldSecret'] = (...input) => ownWrite(async () => (await saving()).saveWorldSecret(...input));
export const saveCharacterTies: Saving['saveCharacterTies'] = (...input) => ownWrite(async () => (await saving()).saveCharacterTies(...input));
export const saveWhereabouts: Saving['saveWhereabouts'] = (...input) => ownWrite(async () => (await saving()).saveWhereabouts(...input));
