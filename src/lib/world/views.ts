/**
 * The two ways to look at places and persons (stage 2): by geography, places
 * inside places with the persons who are there, and by organization, with the
 * organizations below each other and their members by rank. Organizations
 * stand only in the second one, player characters in both. A person can stand
 * in several places of a view, one for each place or membership. Pure.
 */
import type { OpenTies } from './tieRows';
import { matchesKind, type CharacterFace, type WorldGraph, type WorldKind, type WorldNode, type WorldTreeNode } from './index';
import { NO_TIES, type WorldTies } from './ties';

export type WorldViewKind = 'geographic' | 'organizational';

/** A player character as the views show it */
export interface WorldCharacter {
  id: string;
  name: string;
  face?: CharacterFace;
  /** Where it is (whereabouts.ts); null for nowhere, or where the reader is not told */
  placeId: string | null;
  ties: WorldTies;
  /** Its stored rows, for DM roles who change them */
  rows?: OpenTies;
}

export interface WorldView {
  kind: WorldViewKind;
  /** Everything with a place in it, sorted; persons and characters at the top belong to nothing (`loose`) */
  tree: WorldTreeNode[];
  /** Persons and characters without a place, or without an organization */
  loose: WorldNode[];
  byId: Map<string, WorldNode>;
  /** What an entry stands below in this view; more than one only for persons and characters */
  above: Map<string, string[]>;
}

/** A character as an entry, so lists and trees treat it as every person */
export const characterNode = ({ id, name, face, ties, placeId, rows }: WorldCharacter): WorldNode => ({
  id,
  visibility: 'party',
  payload: { v: 1, title: name, type: 'person', parentId: null, summary: '', wikiId: null },
  updatedAt: '',
  ties: { ...ties, places: placeId ? [placeId] : [] },
  ...(rows ? { tieRows: rows } : {}),
  character: face ?? { portrait: null },
});

const isPlace = (node: WorldNode) => matchesKind(node.payload.type, 'place');
const isGroup = (node: WorldNode) => matchesKind(node.payload.type, 'group');

/** The place an organization is at first: its seat, else the first one it has */
const placeOf = ({ ties }: WorldNode): string | null => ties?.seat ?? ties?.places[0] ?? null;

/** What a place lies in. Before organizations had places of their own, one could lie in an organization: then it is where that is. */
function placeAbove(node: WorldNode, byId: ReadonlyMap<string, WorldNode>): string | null {
  const seen = new Set([node.id]);
  let next = node.payload.parentId;
  while (next && !seen.has(next)) {
    seen.add(next);
    const above = byId.get(next);
    if (!above) return null;
    if (isPlace(above)) return above.id;
    next = isGroup(above) ? (placeOf(above) ?? above.ties?.partOf ?? null) : placeOf(above);
  }
  return null;
}

/** Where a rank stands in the order of its organization; unknown ones come after, members without one last */
const rankOrder = (ranks: readonly string[], rank: string | undefined): number => {
  const at = rank === undefined ? ranks.length + 1 : ranks.indexOf(rank);
  return at < 0 ? ranks.length : at;
};

export function buildWorldView(graph: WorldGraph, characters: readonly WorldCharacter[], kind: WorldViewKind, lang: string): WorldView {
  const collator = new Intl.Collator(lang, { sensitivity: 'base', numeric: true });
  const known = (ids: readonly (string | null | undefined)[], fits: (node: WorldNode) => boolean) => [...new Set(ids)].filter((id): id is string => typeof id === 'string' && Boolean(graph.byId.get(id) && fits(graph.byId.get(id)!)));
  const entries = graph.nodes.filter((node) => (kind === 'geographic' ? !isGroup(node) : !isPlace(node)));
  const all = [...entries, ...characters.map(characterNode)];

  const above = new Map<string, string[]>();
  for (const node of all) {
    const { ties = NO_TIES } = node;
    if (kind === 'geographic') above.set(node.id, isPlace(node) ? known([placeAbove(node, graph.byId)], isPlace) : known(ties.places, isPlace));
    else above.set(node.id, isGroup(node) ? known([ties.partOf], isGroup).filter((id) => id !== node.id) : known(ties.member.map(({ id }) => id), isGroup));
  }

  const byId = new Map(all.map((node) => [node.id, node]));
  const below = new Map<string, WorldNode[]>();
  for (const node of all) for (const id of above.get(node.id) ?? []) below.set(id, [...(below.get(id) ?? []), node]);

  const holds = (node: WorldNode) => (kind === 'geographic' ? isPlace(node) : isGroup(node));
  const placed = new Set<string>();
  const build = (node: WorldNode, parent: WorldNode | null): WorldTreeNode => {
    if (holds(node)) placed.add(node.id);
    const membership = kind === 'organizational' && parent && !holds(node) ? node.ties?.member.find(({ id }) => id === parent.id) : undefined;
    const ranks = node.ties?.ranks ?? [];
    const rankIn = (child: WorldNode) => (holds(child) ? ranks.length + 2 : rankOrder(ranks, child.ties?.member.find(({ id }) => id === node.id)?.rank));
    const children = (below.get(node.id) ?? [])
      .filter((child) => !placed.has(child.id))
      .toSorted((a, b) => (kind === 'organizational' ? rankIn(a) - rankIn(b) : 0) || collator.compare(a.payload.title, b.payload.title));
    // Loops end at the entry that was there first, so each is looked at again before it is built
    return { node, children: children.flatMap((child) => (placed.has(child.id) ? [] : [build(child, node)])), ...(membership ? { membership } : {}) };
  };
  const ordered = all.toSorted((a, b) => collator.compare(a.payload.title, b.payload.title));
  const tree = ordered.filter((node) => holds(node) && above.get(node.id)?.length === 0).map((node) => build(node, null));
  // What lies in itself, around some corners
  for (const node of ordered) if (holds(node) && !placed.has(node.id)) tree.push(build(node, null));
  return { kind, tree, loose: ordered.filter((node) => !holds(node) && above.get(node.id)?.length === 0), byId, above };
}

/** The entries above one in a view, from the top, without itself; of several ways the first */
export function wayTo(view: Pick<WorldView, 'above' | 'byId'>, id: string): WorldNode[] {
  const way: WorldNode[] = [];
  const seen = new Set([id]);
  let next = view.above.get(id)?.[0];
  while (next && !seen.has(next)) {
    seen.add(next);
    const node = view.byId.get(next);
    if (!node) break;
    way.unshift(node);
    next = view.above.get(next)?.[0];
  }
  return way;
}

/** An entry in a tree with everything below it; of a person with several places the first */
export function entryIn(tree: readonly WorldTreeNode[], id: string): WorldTreeNode | null {
  for (const entry of tree) {
    const hit = entry.node.id === id ? entry : entryIn(entry.children, id);
    if (hit) return hit;
  }
  return null;
}

/** The part of a tree with entries of one kind, and what they stand in */
export function onlyKind(tree: readonly WorldTreeNode[], kind: WorldKind): WorldTreeNode[] {
  if (kind === 'any') return [...tree];
  return tree.flatMap((entry) => {
    const children = onlyKind(entry.children, kind);
    return children.length > 0 || matchesKind(entry.node.payload.type, kind) ? [{ ...entry, children }] : [];
  });
}

export interface RankLevel {
  /** null: members without a rank */
  rank: string | null;
  members: WorldTreeNode[];
}

/** The members of an organization, one level for each rank that somebody has, from the top */
export function rankLevels({ node, children }: WorldTreeNode): RankLevel[] {
  const levels: RankLevel[] = [];
  for (const child of children) {
    if (matchesKind(child.node.payload.type, 'group')) continue;
    const rank = child.membership?.rank ?? null;
    const level = levels.find((other) => other.rank === rank);
    if (level) level.members.push(child);
    else levels.push({ rank, members: [child] });
  }
  const order = (rank: string | null) => rankOrder(node.ties?.ranks ?? [], rank ?? undefined);
  return levels.toSorted((a, b) => order(a.rank) - order(b.rank));
}

/**
 * The ranks of an organization to put in order: those it has, then those its
 * members bear, also those only DM roles know of (`hiddenRanks` keeps them out
 * of what other members read).
 */
export function knownRanks(group: WorldNode, members: readonly WorldNode[]): string[] {
  const borne = members.flatMap(({ ties }) => ties?.member.find(({ id }) => id === group.id)?.rank ?? []);
  return [...new Set([...(group.ties?.ranks ?? []), ...borne])];
}
