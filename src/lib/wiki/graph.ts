/**
 * The codex graph (phase P3): built in the browser from the entries the
 * reader can open. Connections to entries the reader can't see are left out,
 * so every reader sees a consistent picture of what they know.
 */
import type { CampaignContentVisibility } from '../../types/database.types';
import { docText, docWikiLinks } from './doc';
import type { WikiPayload, WikiRelation } from './entry';

export interface WikiItem {
  /** campaign_content id */
  id: string;
  /** Short code for URLs (browser URLs never show UUIDs) */
  code: string;
  visibility: CampaignContentVisibility;
  payload: WikiPayload;
  updatedAt: string;
}

const CROCKFORD = '0123456789abcdefghjkmnpqrstvwxyz';

/**
 * Ten Crockford Base32 characters from the random tail of the UUID (the
 * last 50 bits). Unique within a campaign in practice; `resolveCode` takes
 * the first match.
 */
export function wikiCode(id: string): string {
  const hex = id.replace(/-/g, '').toLowerCase().slice(-13);
  let value = BigInt(`0x${hex}`) & ((1n << 50n) - 1n);
  let code = '';
  for (let index = 0; index < 10; index++) {
    code = CROCKFORD[Number(value & 31n)] + code;
    value >>= 5n;
  }
  return code;
}

export const isWikiCode = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-hjkmnp-tv-z]{10}$/.test(value);

export interface WikiGraph {
  items: WikiItem[];
  byId: Map<string, WikiItem>;
  byCode: Map<string, WikiItem>;
  /** Entries located in an entry */
  located: Map<string, WikiItem[]>;
  /** Entries directly under an entry (organization) */
  parts: Map<string, WikiItem[]>;
  /** Entries that are members of an entry */
  members: Map<string, WikiItem[]>;
  /** Relations pointing at an entry, with their source */
  incoming: Map<string, { from: WikiItem; relation: WikiRelation }[]>;
  /** Entries whose text links to an entry */
  mentions: Map<string, WikiItem[]>;
  /** Lowercased search text per entry */
  searchText: Map<string, string>;
}

const push = <T,>(map: Map<string, T[]>, key: string, value: T) => {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
};

export const byTitle = (lang: string) => {
  const collator = new Intl.Collator(lang, { sensitivity: 'base', numeric: true });
  return (a: WikiItem, b: WikiItem) => collator.compare(a.payload.title, b.payload.title);
};

export function buildWikiGraph(items: readonly WikiItem[], lang: string): WikiGraph {
  const sorted = [...items].sort(byTitle(lang));
  const byId = new Map(sorted.map((item) => [item.id, item]));
  const byCode = new Map<string, WikiItem>();
  for (const item of sorted) if (!byCode.has(item.code)) byCode.set(item.code, item);
  const graph: WikiGraph = {
    items: sorted,
    byId,
    byCode,
    located: new Map(),
    parts: new Map(),
    members: new Map(),
    incoming: new Map(),
    mentions: new Map(),
    searchText: new Map(),
  };
  for (const item of sorted) {
    const { links } = item.payload;
    if (links.locatedIn && byId.has(links.locatedIn)) push(graph.located, links.locatedIn, item);
    if (links.partOf && byId.has(links.partOf.id)) push(graph.parts, links.partOf.id, item);
    for (const id of links.memberOf ?? []) if (byId.has(id)) push(graph.members, id, item);
    for (const relation of links.relations ?? []) if (byId.has(relation.id)) push(graph.incoming, relation.id, { from: item, relation });
    for (const id of docWikiLinks(item.payload.doc)) if (id !== item.id && byId.has(id)) push(graph.mentions, id, item);
    const { title, aliases = [], summary = '', typeLabel = '', statusLabel = '', rank = '' } = item.payload;
    graph.searchText.set(item.id, [title, ...aliases, summary, typeLabel, statusLabel, rank, docText(item.payload.doc)].join(' ').toLowerCase());
  }
  return graph;
}

/** The chain above an entry (nearest first), stopping at unknown entries and cycles */
export function ancestors(graph: WikiGraph, item: WikiItem, field: 'locatedIn' | 'partOf'): WikiItem[] {
  const result: WikiItem[] = [];
  const seen = new Set([item.id]);
  let current: WikiItem | undefined = item;
  while (current) {
    const parentId: string | undefined = field === 'locatedIn' ? current.payload.links.locatedIn : current.payload.links.partOf?.id;
    const parent: WikiItem | undefined = parentId ? graph.byId.get(parentId) : undefined;
    if (!parent || seen.has(parent.id)) break;
    seen.add(parent.id);
    result.push(parent);
    current = parent;
  }
  return result;
}

export interface WikiTreeNode {
  item: WikiItem;
  children: WikiTreeNode[];
}

/**
 * A forest along one connection. Roots are the entries of `include` without
 * a visible parent (or whose parent chain loops); each entry appears once.
 */
export function wikiTree(graph: WikiGraph, field: 'locatedIn' | 'partOf', include: (item: WikiItem) => boolean): WikiTreeNode[] {
  const childrenOf = field === 'locatedIn' ? graph.located : graph.parts;
  const placed = new Set<string>();
  const build = (item: WikiItem): WikiTreeNode => {
    placed.add(item.id);
    const children = (childrenOf.get(item.id) ?? []).filter((child) => !placed.has(child.id)).map(build);
    return { item, children };
  };
  const relevant = graph.items.filter((item) => include(item) || childrenOf.has(item.id));
  const roots: WikiTreeNode[] = [];
  for (const item of relevant) {
    const parentId = field === 'locatedIn' ? item.payload.links.locatedIn : item.payload.links.partOf?.id;
    if (parentId && graph.byId.has(parentId)) continue;
    roots.push(build(item));
  }
  // Entries in a loop have a visible parent but no root above them
  for (const item of relevant) if (!placed.has(item.id)) roots.push(build(item));
  return roots;
}

/** Entries matching every word of the query */
export function searchWiki(graph: WikiGraph, query: string): WikiItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return graph.items;
  return graph.items.filter((item) => {
    const text = graph.searchText.get(item.id) ?? '';
    return words.every((word) => text.includes(word));
  });
}
