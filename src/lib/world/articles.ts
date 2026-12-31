/**
 * Wiki articles of places, organizations and persons and their entries in the
 * register (places and organizations, stage 3): one thing with two views. The
 * three links "lies in", "part of" and "member of" stand once, with the entry
 * (ties.ts, `parentId`); the article shows them from there (`articleLinks`).
 *
 * Every article of these types has an entry. `planTogether` says what is
 * missing: entries to make, links the entry takes over from its article, and
 * what only a DM can decide. Pure; together.ts carries it out.
 */
import type { WikiLinks } from '../wiki/entry';
import type { Clash, WikiArticle, WorldHint } from './hints';
import { matchesKind, type WorldGraph, type WorldNode } from './index';
import { WORLD_LIMITS, WORLD_TYPES, type WorldType } from './node';
import { hintKey, type WorldNotes } from './notes';
import { NO_TIES, TIE_LIMITS, type Membership, type WorldTies } from './ties';

export const isWorldType = (type: string): type is WorldType => (WORLD_TYPES as readonly string[]).includes(type);

const KINDS = ['place', 'group', 'person'] as const;
export const kindOf = (type: string) => KINDS.find((kind) => matchesKind(type, kind));

const nameKey = (title: string) => title.trim().toLowerCase().replace(/\s+/g, ' ');

/** An entry of the same name and kind that has no article yet: only a DM knows whether both are the same */
export function namesake(article: { title: string; type: string }, nodes: readonly WorldNode[]): WorldNode | undefined {
  const [name, kind] = [nameKey(article.title), kindOf(article.type)];
  return name && kind ? nodes.find((node) => !node.payload.wikiId && kindOf(node.payload.type) === kind && nameKey(node.payload.title) === name) : undefined;
}

// ---------------------------------------------------------------------------
// From the article to the entry
// ---------------------------------------------------------------------------

/** Where an article says its entry belongs, in ids of the register */
interface Said {
  /** The place it is at or lies in */
  place: string | null;
  partOf: string | null;
  member: Membership[];
  /** A target is to get an entry of its own but has none yet: what is said is not complete */
  waiting: boolean;
}

/** `entryOf`: the entry of an article; undefined for one without, null where it is still to come */
function saidBy({ payload: { type, rank, links } }: WikiArticle, entryOf: (articleId: string) => { id: string; type: string } | null | undefined): Said {
  const said: Said = { place: null, partOf: null, member: [], waiting: false };
  const target = (id: string | undefined, ...kinds: string[]) => {
    const entry = id ? entryOf(id) : undefined;
    if (entry === null) said.waiting = true;
    return entry && kinds.includes(kindOf(entry.type) ?? '') ? entry : undefined;
  };
  const kind = kindOf(type);
  said.place = target(links.locatedIn, 'place')?.id ?? (kind === 'place' ? target(links.partOf?.id, 'place')?.id : undefined) ?? null;
  if (kind === 'place') return said;
  const above = target(links.partOf?.id, 'group');
  const groups = (links.memberOf ?? []).flatMap((id) => target(id, 'group') ?? []);
  if (kind === 'group') {
    said.partOf = above?.id ?? (groups.length === 1 ? groups[0].id : null);
    return said;
  }
  const ids = [...new Set([...(above ? [above.id] : []), ...groups.map(({ id }) => id)])].slice(0, TIE_LIMITS.member);
  said.member = ids.map((id) => {
    // An article names one rank of its own: with one organization it is the rank there
    const known = (id === above?.id ? links.partOf?.rank : undefined) ?? (ids.length === 1 ? rank : undefined);
    return { id, ...(known ? { rank: known } : {}) };
  });
  return said;
}

/** What a form starts with for an article that has no entry yet */
export function linksSaid(article: WikiArticle, graph: Pick<WorldGraph, 'byWikiId'>): { parentId: string | null; ties: WorldTies } {
  const said = saidBy(article, (id) => {
    const node = graph.byWikiId.get(id);
    return node && { id: node.id, type: node.payload.type };
  });
  return linksFrom(article.payload.type, said);
}

const linksFrom = (type: string, { place, partOf, member }: Said): { parentId: string | null; ties: WorldTies } => {
  const kind = kindOf(type);
  return kind === 'place' ? { parentId: place, ties: NO_TIES } : { parentId: null, ties: { ...NO_TIES, places: place ? [place] : [], seat: kind === 'group' ? place : null, partOf, member } };
};

/** What the entry takes over from its article, and where they disagree. `null`: nothing to take */
function merged(node: WorldNode, article: WikiArticle, said: Said): { take: { parentId?: string; ties?: WorldTies } | null; clashes: Clash[] } {
  const kind = kindOf(node.payload.type);
  const clashes: Clash[] = [];
  if (!kind || kind !== kindOf(article.payload.type)) return { take: null, clashes };
  // More members read the entry than the article: what only the article says is not theirs to know
  const quiet = node.visibility === 'party' && article.visibility !== 'party';
  if (kind === 'place') {
    const { parentId } = node.payload;
    if (!said.place || said.place === parentId || said.place === node.id) return { take: null, clashes };
    if (!parentId && !quiet) return { take: { parentId: said.place }, clashes };
    return { take: null, clashes: [{ what: 'place', said: said.place, counts: parentId }] };
  }
  const { ties = NO_TIES } = node;
  const next: WorldTies = { ...ties, places: [...ties.places], member: [...ties.member] };
  if (said.place && !ties.places.includes(said.place)) {
    if (ties.places.length === 0 && !quiet) Object.assign(next, { places: [said.place], seat: kind === 'group' ? said.place : null });
    else clashes.push({ what: 'place', said: said.place, counts: ties.seat ?? ties.places[0] ?? null });
  }
  if (kind === 'group' && said.partOf && said.partOf !== ties.partOf && said.partOf !== node.id) {
    if (!ties.partOf && !quiet) next.partOf = said.partOf;
    else clashes.push({ what: 'above', said: said.partOf, counts: ties.partOf });
  }
  for (const entry of said.member) {
    const at = next.member.findIndex(({ id }) => id === entry.id);
    const known = next.member[at] as Membership | undefined;
    if (!known) {
      if (quiet) clashes.push({ what: 'member', said: entry.id, counts: null });
      else if (next.member.length < TIE_LIMITS.member) next.member.push(entry);
    } else if (entry.rank && known.rank !== entry.rank) {
      if (known.rank) clashes.push({ what: 'rank', said: entry.id, counts: entry.id, ranks: [entry.rank, known.rank] });
      else if (quiet && !known.secret) clashes.push({ what: 'member', said: entry.id, counts: null });
      else next.member[at] = { ...known, rank: entry.rank };
    }
  }
  return { take: JSON.stringify(next) === JSON.stringify({ ...ties }) ? null : { ties: next }, clashes };
}

// ---------------------------------------------------------------------------
// What is missing
// ---------------------------------------------------------------------------

export interface NewArticleEntry {
  article: WikiArticle;
  id: string;
  title: string;
  type: WorldType;
  summary: string;
  visibility: 'party' | 'gm';
  parentId: string | null;
  ties: WorldTies;
}

export interface Together {
  create: NewArticleEntry[];
  /** Entries that take links over from their article */
  fill: { node: WorldNode; article: WikiArticle; parentId?: string; ties?: WorldTies }[];
  /** Articles that have nothing left to say their entry doesn't: noted, so it counts no more when the entry changes */
  settled: string[];
  hints: WorldHint[];
}

const saysLinks = ({ links }: WikiArticle['payload']): boolean => Boolean(links.locatedIn || links.partOf || links.memberOf?.length);

/**
 * `newIds`: the entry id of an article, the same in every DM's browser
 * (together.ts). Without one no entry is planned for it.
 */
export function planTogether(articles: readonly WikiArticle[], graph: Pick<WorldGraph, 'nodes' | 'byWikiId'>, notes: WorldNotes, newIds: ReadonlyMap<string, string> = new Map()): Together {
  const plan: Together = { create: [], fill: [], settled: [], hints: [] };
  const [apart, left, taken, quiet] = [new Set(notes.apart), new Set(notes.left), new Set(notes.taken), new Set(notes.quiet)];
  const own = articles.filter((article) => isWorldType(article.payload.type));
  const ids = new Set(graph.nodes.map((node) => node.id));
  const byId = new Map(own.map((article) => [article.id, article]));
  const asked = new Map<string, WorldNode>();
  const fresh = new Map<string, string>();
  for (const article of own) {
    if (graph.byWikiId.has(article.id) || left.has(article.id)) continue;
    const same = namesake(article.payload, graph.nodes.filter((node) => !apart.has(`${article.id}:${node.id}`)));
    const id = newIds.get(article.id);
    if (same) asked.set(article.id, same);
    else if (id && !ids.has(id)) fresh.set(article.id, id);
  }
  const entryOf = (articleId: string) => {
    const node = graph.byWikiId.get(articleId);
    if (node) return { id: node.id, type: node.payload.type as string };
    const [article, id] = [byId.get(articleId), fresh.get(articleId)];
    if (!article || left.has(articleId)) return undefined;
    return id ? { id, type: article.payload.type } : null;
  };

  for (const article of own) {
    const { title, type, summary = '' } = article.payload;
    const node = graph.byWikiId.get(article.id);
    const id = fresh.get(article.id);
    if (node) {
      if (!saysLinks(article.payload) || taken.has(article.id)) continue;
      const said = saidBy(article, entryOf);
      const { take, clashes } = merged(node, article, said);
      if (take) plan.fill.push({ node, article, ...take });
      if (clashes.length > 0) {
        plan.hints.push({ kind: 'clash', id: article.id, article, node, clashes });
      } else if (!said.waiting) plan.settled.push(article.id);
    } else if (id && isWorldType(type)) {
      const said = saidBy(article, entryOf);
      plan.create.push({
        article,
        id,
        title: title.slice(0, WORLD_LIMITS.title),
        type,
        summary: summary.slice(0, WORLD_LIMITS.summary),
        // An article for some players is not for all of them: neither is its entry
        visibility: article.visibility === 'party' ? 'party' : 'gm',
        ...linksFrom(type, said),
      });
      if (saysLinks(article.payload) && !said.waiting) plan.settled.push(article.id);
    } else {
      const same = asked.get(article.id);
      if (same && !quiet.has(hintKey('name', article.id))) plan.hints.push({ kind: 'name', id: article.id, article, node: same });
      else if (left.has(article.id) && !quiet.has(hintKey('left', article.id))) plan.hints.push({ kind: 'left', id: article.id, article });
    }
  }
  for (const node of graph.nodes) {
    const kind = kindOf(node.payload.type);
    const { places = [], member = [] } = node.ties ?? {};
    if (kind !== 'place' && places.length === 0 && !quiet.has(hintKey('place', node.id))) plan.hints.push({ kind: 'place', id: node.id, node });
    if (node.payload.type === 'person' && member.length === 0 && !quiet.has(hintKey('group', node.id))) plan.hints.push({ kind: 'group', id: node.id, node });
  }
  return plan;
}

// ---------------------------------------------------------------------------
// From the entry to the article
// ---------------------------------------------------------------------------

/** One thing an article is connected with; `articleId` is null where it has none its reader can open */
export interface ArticleLink {
  id: string;
  title: string;
  articleId: string | null;
  rank?: string;
  gmOnly?: boolean;
}

export interface ArticleConnections {
  /** The place and what that lies in, nearest first */
  places: ArticleLink[];
  /** How many places more than the first */
  morePlaces: number;
  /** The organizations above, nearest first */
  above: ArticleLink[];
  member: ArticleLink[];
}

/** What stands above, nearest first, without going in circles */
function wayUp(node: WorldNode | undefined, graph: Pick<WorldGraph, 'byId'>, next: (node: WorldNode) => string | null | undefined): WorldNode[] {
  const way: WorldNode[] = [];
  for (let current = node; current && !way.includes(current); current = graph.byId.get(next(current) ?? '')) way.push(current);
  return way;
}

/** Where the entry of an article belongs, for everything the reader can open */
export function connectionsOf(node: WorldNode, graph: Pick<WorldGraph, 'byId'>, isArticle: (id: string) => boolean): ArticleConnections {
  const link = (entry: WorldNode, more: Partial<ArticleLink> = {}): ArticleLink => ({ id: entry.id, title: entry.payload.title, articleId: entry.payload.wikiId && isArticle(entry.payload.wikiId) ? entry.payload.wikiId : null, ...more });
  const { ties = NO_TIES } = node;
  const isPlace = matchesKind(node.payload.type, 'place');
  const known = [...new Set([...(ties.seat ? [ties.seat] : []), ...ties.places])].flatMap((id) => graph.byId.get(id) ?? []);
  const place = isPlace ? graph.byId.get(node.payload.parentId ?? '') : known[0];
  const above = matchesKind(node.payload.type, 'group') ? graph.byId.get(ties.partOf ?? '') : undefined;
  return {
    places: wayUp(place, graph, ({ payload }) => payload.parentId).filter((entry) => entry !== node && matchesKind(entry.payload.type, 'place')).map((entry) => link(entry)),
    morePlaces: Math.max(0, known.length - 1),
    above: wayUp(above, graph, (entry) => entry.ties?.partOf).filter((entry) => entry !== node).map((entry) => link(entry)),
    member: ties.member.flatMap(({ id, rank, secret }) => {
      const group = graph.byId.get(id);
      return group ? [link(group, { ...(rank ? { rank } : {}), ...(secret || group.visibility === 'gm' ? { gmOnly: true } : {}) })] : [];
    }),
  };
}

/** Links of an article to something that has no entry and can have none (a person lost in a story): they stay in the article */
export function linksBeside(article: { payload: Pick<WikiArticle['payload'], 'links'> }, hasEntry: (articleId: string) => boolean): Pick<WikiLinks, 'locatedIn' | 'partOf' | 'memberOf'> {
  const { locatedIn, partOf, memberOf = [] } = article.payload.links;
  const beside = memberOf.filter((id) => !hasEntry(id));
  return { ...(locatedIn && !hasEntry(locatedIn) ? { locatedIn } : {}), ...(partOf && !hasEntry(partOf.id) ? { partOf } : {}), ...(beside.length > 0 ? { memberOf: beside } : {}) };
}

/** The three links in ids of articles, as trees and lists of the wiki read them: past entries without an article to the next one that has one */
export function linksOfConnections({ places, above, member }: ArticleConnections): Pick<WikiLinks, 'locatedIn' | 'partOf' | 'memberOf'> {
  const place = places.find(({ articleId }) => articleId)?.articleId;
  const group = above.find(({ articleId }) => articleId)?.articleId;
  const groups = [...new Set(member.flatMap(({ articleId }) => articleId ?? []))];
  return { ...(place ? { locatedIn: place } : {}), ...(group ? { partOf: { id: group } } : {}), ...(groups.length > 0 ? { memberOf: groups } : {}) };
}

/** Articles with the links of their entries, and what each entry says; an article without an entry its reader can open keeps its own links */
export function withEntries<T extends { id: string; payload: WikiArticle['payload'] }>(items: readonly T[], graph: Pick<WorldGraph, 'byId' | 'byWikiId'>): { items: T[]; entries: Map<string, ArticleConnections> } {
  const known = new Set(items.map(({ id }) => id));
  const entries = new Map<string, ArticleConnections>();
  const shown = items.map((item) => {
    const node = graph.byWikiId.get(item.id);
    if (!node || !isWorldType(item.payload.type)) return item;
    const connections = connectionsOf(node, graph, (id) => known.has(id));
    entries.set(item.id, connections);
    const own = linksOfConnections(connections);
    const beside = linksBeside(item, (id) => graph.byWikiId.has(id));
    const memberOf = [...new Set([...(own.memberOf ?? []), ...(beside.memberOf ?? [])])];
    const { relations } = item.payload.links;
    return { ...item, payload: { ...item.payload, links: { ...(relations ? { relations } : {}), ...beside, ...own, ...(memberOf.length > 0 ? { memberOf } : {}) } } };
  });
  return { items: shown, entries };
}
