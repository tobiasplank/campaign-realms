/**
 * The world register as folders (plan documentation/20261224_plan_world_tree.md,
 * phase 2; two views since views.ts): the persons of an entry apart from what
 * holds others, and which folders are open. Pure.
 */
import { matchesKind, type WorldKind, type WorldTreeNode } from './index';
import { wayTo, type WorldView } from './views';

/** The persons of an entry lie in a folder of their own, among places and in the family tree */
export const bundleId = (entryId: string): string => `${entryId}:person`;

export const isPerson = ({ node }: Pick<WorldTreeNode, 'node'>): boolean => matchesKind(node.payload.type, 'person');

/** What stands directly below an entry: persons, and the places or organizations */
export function sortedFolders(children: readonly WorldTreeNode[]): { persons: WorldTreeNode[]; rest: WorldTreeNode[] } {
  return { persons: children.filter(isPerson), rest: children.filter((child) => !isPerson(child)) };
}

/** The entries of a tree, and those with nothing below or above them: they stand beside it */
export function treeRoots(tree: readonly WorldTreeNode[]): { roots: WorldTreeNode[]; lone: WorldTreeNode[] } {
  const roots = tree.filter((entry) => entry.children.length > 0);
  // Nothing lies in anything yet: these are the tree
  return roots.length > 0 ? { roots, lone: tree.filter((entry) => entry.children.length === 0) } : { roots: [...tree], lone: [] };
}

/** The folders that have to be open for an entry to be seen, from the top */
export function foldersTo(view: Pick<WorldView, 'above' | 'byId'>, id: string): string[] {
  const node = view.byId.get(id);
  if (!node) return [];
  const way = wayTo(view, id).map((entry) => entry.id);
  return isPerson({ node }) && way.length > 0 ? [...way, bundleId(way[way.length - 1])] : way;
}

/**
 * What is open before anybody folds: the first level, and with a filter
 * everything, because then only what was asked for is left.
 */
export function foldersAtStart(tree: readonly WorldTreeNode[], kind: WorldKind): Set<string> {
  if (kind === 'any') return new Set(tree.map((entry) => entry.node.id));
  const open = new Set<string>();
  const visit = (entry: WorldTreeNode) => {
    open.add(entry.node.id).add(bundleId(entry.node.id));
    entry.children.forEach(visit);
  };
  tree.forEach(visit);
  return open;
}
