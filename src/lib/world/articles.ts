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
  /** Everything it names for the one place above: the entry has room for one, a DM chooses (`choiceOf`) */
  above: string[];
  /** A target is to get an entry of its own but has none yet: what is said is not complete */
  waiting: boolean;
}

/** `entryOf`: the entry of an article; undefined for one without, null where it is still to come */
function saidBy({ payload: { type, rank, links } }: WikiArticle, entryOf: (articleId: string) => { id: string; type: string } | null | undefined): Said {
  const said: Said = { place: null, partOf: null, member: [], above: [], waiting: false };
  const target = (id: string | undefined, ...kinds: string[]) => {
    const entry = id ? entryOf(id) : undefined;
    if (entry === null) said.waiting = true;
    return entry && kinds.includes(kindOf(entry.type) ?? '') ? entry : undefined;
  };
  const kind = kindOf(type);
  said.place = target(links.locatedIn, 'place')?.id ?? null;
  if (kind === 'place') {
    said.above = [said.place, target(links.partOf?.id, 'place')?.id].filter((id) => id != null);
    said.place = said.above[0] ?? null;
    return said;
  }
  const above = target(links.partOf?.id, 'group');
  const groups = (links.memberOf ?? []).flatMap((id) => target(id, 'group') ?? []);
  if (kind === 'group') {
    said.above = [...new Set([...(above ? [above.id] : []), ...groups.map(({ id }) => id)])];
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
    if (!said.place || (parentId && said.above.includes(parentId)) || said.place === node.id) return { take: null, clashes };
    if (!parentId && !quiet) return { take: { parentId: said.place }, clashes };
    return { take: null, clashes: [{ what: 'place', said: said.place, counts: parentId }] };
  }
  const { ties = NO_TIES } = node;
  const next: WorldTies = { ...ties, places: [...ties.places], member: [...ties.member] };
  if (said.place && !ties.places.includes(said.place)) {
    if (ties.places.length === 0 && !quiet) Object.assign(next, { places: [said.place], seat: kind === 'group' ? said.place : null });
    else clashes.push({ what: 'place', said: said.place, counts: ties.seat ?? ties.places[0] ?? null });
  }
  if (kind === 'group' && said.partOf && !(ties.partOf && said.above.includes(ties.partOf)) && said.partOf !== node.id) {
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
  const byEntry = new Map(graph.nodes.map((node) => [node.id, node]));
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
      let after = standOf(node);
      let clashes: Clash[] = [];
      if (saysLinks(article.payload) && !taken.has(article.id)) {
        const said = saidBy(article, entryOf);
        const { take, clashes: found } = merged(node, article, said);
        clashes = found;
        if (take) {
          plan.fill.push({ node, article, ...take });
          after = { ...after, ...take };
        }
        if (clashes.length > 0) plan.hints.push({ kind: 'clash', id: article.id, article, node, clashes });
        else if (!said.waiting) plan.settled.push(article.id);
      }
      const choice = clashes.length === 0 && !quiet.has(hintKey('choice', article.id)) ? choiceOf(article, after, { byId: byEntry, byWikiId: graph.byWikiId }) : null;
      if (choice) plan.hints.push({ kind: 'choice', id: article.id, article, node, ...choice });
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
// What an entry can't say
// ---------------------------------------------------------------------------

/** Where an entry stands, or is to stand after a form */
export interface Stand {
  type: string;
  parentId: string | null;
  ties: WorldTies;
}

export const standOf = ({ payload: { type, parentId }, ties = NO_TIES }: WorldNode): Stand => ({ type, parentId, ties });

type Links = Pick<WikiLinks, 'locatedIn' | 'partOf' | 'memberOf'>;
type Lookup = Pick<WorldGraph, 'byId' | 'byWikiId'>;

/** What stands above, nearest first, without going in circles */
function wayUp(node: WorldNode | undefined, graph: Pick<WorldGraph, 'byId'>, next: (node: WorldNode) => string | null | undefined): WorldNode[] {
  const way: WorldNode[] = [];
  for (let current = node; current && !way.includes(current); current = graph.byId.get(next(current) ?? '')) way.push(current);
  return way;
}

/**
 * Links that stay in an article because its entry has no room for them: to
 * something without an entry, an organization a place belongs to with the
 * rank there, a second place or organization above. What the entry has room
 * for is not among them, also when it says something else by now.
 */
export function linksBeside({ payload: { type, links } }: { payload: Pick<WikiArticle['payload'], 'type' | 'links'> }, stand: Stand, graph: Lookup): Links {
  const { locatedIn, partOf, memberOf = [] } = links;
  const kind = kindOf(stand.type);
  const is = (articleId: string, what: string) => kindOf(graph.byWikiId.get(articleId)?.payload.type ?? '') === what;
  const place = wayUp(graph.byId.get(stand.parentId ?? ''), graph, ({ payload }) => payload.parentId);
  const group = wayUp(graph.byId.get(stand.ties.partOf ?? ''), graph, (node) => node.ties?.partOf);
  const above = new Set([...(kind === 'place' ? place : group), ...(kind === kindOf(type) ? [] : place)].map(({ id }) => id));
  const isAbove = (articleId: string) => above.has(graph.byWikiId.get(articleId)?.id ?? '');
  const made = (at: string | undefined, over: WikiLinks['partOf'], groups: readonly string[]): Links => ({ ...(at ? { locatedIn: at } : {}), ...(over ? { partOf: over } : {}), ...(groups.length > 0 ? { memberOf: [...new Set(groups)] } : {}) });

  if (kind !== kindOf(type)) {
    // The entry is of another kind: only what it says anyway needs no second place
    const { places, member } = stand.ties;
    const said = (articleId: string) => isAbove(articleId) || [...places, ...member.map(({ id }) => id)].includes(graph.byWikiId.get(articleId)?.id ?? '');
    return made(locatedIn && !said(locatedIn) ? locatedIn : undefined, partOf && (partOf.rank || !said(partOf.id)) ? partOf : undefined, memberOf.filter((id) => !said(id)));
  }
  const at = locatedIn && !is(locatedIn, 'place') ? locatedIn : undefined;
  if (kind === 'place') {
    const second = partOf && is(partOf.id, 'place') && isAbove(partOf.id) && !partOf.rank;
    // Of two places the entry took the other one: the first goes on as what it is part of
    if (second) return made(at, locatedIn && !at && !isAbove(locatedIn) ? { id: locatedIn } : undefined, memberOf);
    return made(at, partOf, memberOf);
  }
  const over = partOf && (!is(partOf.id, 'group') || (kind === 'group' && partOf.rank)) ? partOf : undefined;
  if (kind !== 'group') return made(at, over, memberOf.filter((id) => !is(id, 'group')));
  const isTaken = (id: string) => is(id, 'group') && isAbove(id);
  const first = partOf && !over && !isAbove(partOf.id) && memberOf.some(isTaken) ? [partOf.id] : [];
  return made(at, over, [...first, ...memberOf.filter((id) => !isTaken(id))]);
}

/** Of several things an article names for one line of its entry only a DM knows which one counts; the others stay in the article */
function choiceOf(article: WikiArticle, stand: Stand, graph: Lookup): Pick<Extract<WorldHint, { kind: 'choice' }>, 'slot' | 'options'> | null {
  const kind = kindOf(stand.type);
  if (kind !== kindOf(article.payload.type)) return null;
  const { rank } = article.payload;
  const { ties } = stand;
  if (kind === 'person') {
    const options = ties.member.filter((entry) => !entry.rank && graph.byId.has(entry.id)).map(({ id }) => id);
    return rank && ties.member.length > 1 && options.length > 0 && !ties.member.some((entry) => entry.rank === rank) ? { slot: 'rank', options } : null;
  }
  const beside = linksBeside(article, stand, graph);
  const counts = kind === 'place' ? stand.parentId : ties.partOf;
  const above = wayUp(graph.byId.get(counts ?? ''), graph, (node) => (kind === 'place' ? node.payload.parentId : node.ties?.partOf));
  const named = (kind === 'place' ? [beside.partOf?.id] : (beside.memberOf ?? [])).flatMap((id) => {
    const node = graph.byWikiId.get(id ?? '');
    return node && kindOf(node.payload.type) === kind && !above.includes(node) ? [node.id] : [];
  });
  return named.length > 0 ? { slot: kind === 'place' ? 'place' : 'above', options: [...(counts ? [counts] : []), ...named] } : null;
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
  /** What the article says itself, because its entry can't */
  beside: Links;
}

/** Marks what only DM roles know: a link to something kept for them (`isHidden` says it of the nearest), and everything that is only reached over it */
function marked(way: readonly WorldNode[], isHidden: (entry: WorldNode) => boolean, link: (entry: WorldNode, gmOnly: boolean) => ArticleLink): ArticleLink[] {
  const from = way.findIndex((entry, index) => entry.visibility === 'gm' || (index === 0 && isHidden(entry)));
  return way.map((entry, index) => link(entry, from >= 0 && index >= from));
}

/** Where the entry of an article belongs, for everything the reader can open. `known`: articles its readers know of although the entry is for DM roles only; without it they read the entry */
export function connectionsOf(node: WorldNode, graph: Pick<WorldGraph, 'byId'>, isArticle: (id: string) => boolean, known: ReadonlySet<string> | null = null): Omit<ArticleConnections, 'beside'> {
  const link = (entry: WorldNode, gmOnly: boolean, rank?: string): ArticleLink => {
    const { title, wikiId } = entry.payload;
    return { id: entry.id, title, articleId: wikiId && isArticle(wikiId) ? wikiId : null, ...(rank ? { rank } : {}), ...(gmOnly ? { gmOnly: true } : {}) };
  };
  const isHidden = (entry: WorldNode) => entry.visibility === 'gm' || (known !== null && !known.has(entry.payload.wikiId ?? ''));
  const { ties = NO_TIES } = node;
  const isPlace = matchesKind(node.payload.type, 'place');
  const at = [...new Set([...(ties.seat ? [ties.seat] : []), ...ties.places])].flatMap((id) => graph.byId.get(id) ?? []);
  const place = isPlace ? graph.byId.get(node.payload.parentId ?? '') : at[0];
  const above = matchesKind(node.payload.type, 'group') ? graph.byId.get(ties.partOf ?? '') : undefined;
  return {
    places: marked(wayUp(place, graph, ({ payload }) => payload.parentId).filter((entry) => entry !== node && matchesKind(entry.payload.type, 'place')), isHidden, link),
    morePlaces: Math.max(0, at.length - 1),
    above: marked(wayUp(above, graph, (entry) => entry.ties?.partOf).filter((entry) => entry !== node), isHidden, link),
    member: ties.member.flatMap(({ id, rank, secret }) => {
      const group = graph.byId.get(id);
      return group ? [link(group, Boolean(secret) || isHidden(group), rank)] : [];
    }),
  };
}

/** The three links in ids of articles, as trees and lists of the wiki read them: past entries without an article to the next one that has one */
export function linksOfConnections({ places, above, member }: Pick<ArticleConnections, 'places' | 'above' | 'member'>): Links {
  const place = places.find(({ articleId }) => articleId)?.articleId;
  const group = above.find(({ articleId }) => articleId)?.articleId;
  const groups = [...new Set(member.flatMap(({ articleId }) => articleId ?? []))];
  return { ...(place ? { locatedIn: place } : {}), ...(group ? { partOf: { id: group } } : {}), ...(groups.length > 0 ? { memberOf: groups } : {}) };
}

/** Articles with the links of their entries, and what each entry says; an article without an entry its reader can open keeps its own links */
export function withEntries<T extends { id: string; visibility: string; payload: WikiArticle['payload'] }>(items: readonly T[], graph: Lookup): { items: T[]; entries: Map<string, ArticleConnections> } {
  const known = new Set(items.map(({ id }) => id));
  const entries = new Map<string, ArticleConnections>();
  const shown = items.map((item) => {
    const node = graph.byWikiId.get(item.id);
    if (!node || !isWorldType(item.payload.type)) return item;
    const { locatedIn, partOf, memberOf: named = [], relations } = item.payload.links;
    // Some players read the article, only DM roles its entry: they know what the article itself says
    const says = node.visibility === 'gm' && item.visibility !== 'gm' ? new Set([locatedIn, partOf?.id, ...named].filter((id) => id !== undefined)) : null;
    const connections = connectionsOf(node, graph, (id) => known.has(id), says);
    const beside = linksBeside(item, standOf(node), graph);
    // The rank of one organization in the other stands only in the article
    const above = connections.above.map((link) => (beside.partOf?.rank && link.articleId === beside.partOf.id ? { ...link, rank: beside.partOf.rank } : link));
    entries.set(item.id, { ...connections, above, beside });
    const own = linksOfConnections(connections);
    const memberOf = [...new Set([...(own.memberOf ?? []), ...(beside.memberOf ?? [])])];
    return { ...item, payload: { ...item.payload, links: { ...(relations ? { relations } : {}), ...beside, ...own, ...(memberOf.length > 0 ? { memberOf } : {}) } } };
  });
  return { items: shown, entries };
}
