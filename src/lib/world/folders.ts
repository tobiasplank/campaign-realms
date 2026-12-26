/**
 * The world register as folders (plan documentation/20261224_plan_world_tree.md,
 * phase 2): what lies inside an entry, sorted into organizations, persons and
 * places, and which folders are open. Pure.
 */
import { matchesKind, worldPath, type WorldGraph, type WorldKind, type WorldNode, type WorldTreeNode } from './index';

/** Folder of the persons and organizations that stand at no place */
export const LOOSE = 'loose';

/** Organizations and persons of an entry lie in a folder of their own */
export type BundleKind = 'group' | 'person';
export const bundleId = (entryId: string, kind: BundleKind): string => `${entryId}:${kind}`;

const kindOf = (node: Pick<WorldNode, 'payload'>): 'place' | BundleKind => (matchesKind(node.payload.type, 'group') ? 'group' : matchesKind(node.payload.type, 'person') ? 'person' : 'place');

export interface Sorted<T> {
  group: T[];
  person: T[];
  place: T[];
}

function sorted<T>(items: readonly T[], node: (item: T) => Pick<WorldNode, 'payload'>): Sorted<T> {
  const result: Sorted<T> = { group: [], person: [], place: [] };
  for (const item of items) result[kindOf(node(item))].push(item);
  return result;
}

/** What lies directly inside an entry, by kind */
export const sortedFolders = (children: readonly WorldTreeNode[]): Sorted<WorldTreeNode> => sorted(children, (child) => child.node);

/** The same for the cards beside an entry: those with an article, so with more to read, first */
export function sortedEntries(children: readonly WorldNode[]): Sorted<WorldNode> {
  const known = (node: WorldNode) => Number(node.payload.wikiId === null);
  return sorted([...children].sort((a, b) => known(a) - known(b)), (child) => child);
}

/** The top of the list: places, and everything else in one folder */
export function topFolders(tree: readonly WorldTreeNode[]): { places: WorldTreeNode[]; loose: WorldTreeNode[] } {
  const { place, group, person } = sortedFolders(tree);
  return { places: place, loose: [...group, ...person] };
}

/** The folders that have to be open for an entry to be seen */
export function foldersTo(graph: WorldGraph, id: string): string[] {
  const path = worldPath(graph, id);
  const open: string[] = [];
  path.forEach((node, index) => {
    const kind = kindOf(node);
    if (index === 0) {
      if (kind !== 'place') open.push(LOOSE);
      return;
    }
    const parent = path[index - 1].id;
    open.push(parent);
    if (kind !== 'place') open.push(bundleId(parent, kind));
  });
  return open;
}

/**
 * What is open before anybody folds: the first level, and with a filter
 * everything, because then only what was asked for is left.
 */
export function foldersAtStart(tree: readonly WorldTreeNode[], kind: WorldKind): Set<string> {
  const { places, loose } = topFolders(tree);
  const open = new Set(places.map((entry) => entry.node.id));
  if (places.length === 0) open.add(LOOSE);
  if (kind === 'any') return open;
  if (loose.length > 0) open.add(LOOSE);
  const visit = (entry: WorldTreeNode) => {
    open.add(entry.node.id).add(bundleId(entry.node.id, 'group')).add(bundleId(entry.node.id, 'person'));
    entry.children.forEach(visit);
  };
  tree.forEach(visit);
  return open;
}
