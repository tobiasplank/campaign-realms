/**
 * The world register as a family tree (plan
 * documentation/20261224_plan_world_tree.md, phase 3): where every card and
 * every line stands. Entries with something inside stand side by side below
 * the one they lie in; places with nothing inside and the bundles of persons
 * and organizations hang below each other beside them. Pure; lengths are
 * pixels at a zoom of 100 %.
 */
import { bundleId, sortedFolders, topFolders, type BundleKind } from './folders';
import type { WorldTreeNode } from './index';

export const CARD = { width: 236, height: 120 } as const;
/** Between cards beside each other, between two levels, and from a rail to what hangs on it */
const GAP = { x: 22, level: 60, row: 12, hang: 20, roots: 80 } as const;
/** Radius of the corners of the lines */
const BEND = 8;
const BUNDLE_HEIGHT = 74;
export const TILE = { width: 206, height: 50, gap: 6, top: 44, rim: 12 } as const;
/** Height of a column before the next one starts */
const COLUMN_HEIGHT = 7 * (CARD.height + GAP.row);

interface Placed {
  x: number;
  y: number;
}

export interface EntryCard extends Placed {
  entry: WorldTreeNode;
  /** Everything below it, at any depth; 0 when it can't be opened */
  inside: number;
  open: boolean;
}

export interface BundleCard extends Placed {
  id: string;
  kind: BundleKind;
  entries: WorldTreeNode[];
  width: number;
  height: number;
  columns: number;
  open: boolean;
}

export interface TreeLine {
  /** The entry it comes from, and the entry or bundle it leads to */
  from: string;
  to: string;
  d: string;
}

export interface TreeLayout {
  width: number;
  height: number;
  cards: EntryCard[];
  bundles: BundleCard[];
  lines: TreeLine[];
}

type Hanging = { entry: WorldTreeNode } | { bundle: Omit<BundleCard, 'x' | 'y'> };

/** What stands below an open entry */
interface Below {
  branches: WorldTreeNode[];
  columns: { items: Hanging[]; width: number }[];
  /** A single column alone: it hangs right below the entry */
  alone: boolean;
}

const countInside = (entry: WorldTreeNode): number => entry.children.reduce((sum, child) => sum + 1 + countInside(child), 0);
const heightOf = (item: Hanging): number => ('entry' in item ? CARD.height : item.bundle.height);
const widthOf = (item: Hanging): number => ('entry' in item ? CARD.width : item.bundle.width);

function bundleOf(parent: string, kind: BundleKind, entries: WorldTreeNode[], open: ReadonlySet<string>): Hanging[] {
  if (entries.length === 0) return [];
  // One alone needs no bundle around it
  if (entries.length === 1) return [{ entry: entries[0] }];
  const id = bundleId(parent, kind);
  if (!open.has(id)) return [{ bundle: { id, kind, entries, width: CARD.width, height: BUNDLE_HEIGHT, columns: 0, open: false } }];
  const columns = entries.length > 4 ? 4 : 2;
  const rows = Math.ceil(entries.length / columns);
  return [
    {
      bundle: {
        id,
        kind,
        entries,
        columns,
        open: true,
        width: columns * (TILE.width + TILE.gap) - TILE.gap + 2 * TILE.rim,
        height: TILE.top + rows * (TILE.height + TILE.gap) - TILE.gap + TILE.rim,
      },
    },
  ];
}

function belowOf(entry: WorldTreeNode, open: ReadonlySet<string>): Below {
  const { group, person, place } = sortedFolders(entry.children);
  const holds = (item: WorldTreeNode) => item.children.length > 0;
  const empty = (item: WorldTreeNode) => item.children.length === 0;
  const items: Hanging[] = [
    ...bundleOf(entry.node.id, 'group', group.filter(empty), open),
    ...bundleOf(entry.node.id, 'person', person.filter(empty), open),
    ...place.filter(empty).map((item) => ({ entry: item })),
  ];
  const columns: Below['columns'] = [];
  let height = 0;
  for (const item of items) {
    const last = columns.at(-1);
    if (last && height + heightOf(item) <= COLUMN_HEIGHT) {
      last.items.push(item);
      last.width = Math.max(last.width, widthOf(item));
      height += heightOf(item) + GAP.row;
    } else {
      columns.push({ items: [item], width: widthOf(item) });
      height = heightOf(item) + GAP.row;
    }
  }
  const branches = [...place, ...group, ...person].filter(holds);
  return { branches, columns, alone: branches.length === 0 && columns.length === 1 };
}

/** The entries of the tree, and those that belong to nothing and hold nothing: they stand beside it */
export function treeRoots(tree: readonly WorldTreeNode[]): { roots: WorldTreeNode[]; loose: WorldTreeNode[] } {
  const { places, loose } = topFolders(tree);
  const all = [...places, ...loose];
  const roots = all.filter((entry) => entry.children.length > 0);
  // Nothing lies in anything yet: the places are the tree
  if (roots.length === 0 && places.length > 0) return { roots: places, loose };
  return { roots, loose: all.filter((entry) => entry.children.length === 0) };
}

export function layoutTree(roots: readonly WorldTreeNode[], open: ReadonlySet<string>): TreeLayout {
  const cards: EntryCard[] = [];
  const bundles: BundleCard[] = [];
  const lines: TreeLine[] = [];
  let height = 0;

  interface Sized {
    entry: WorldTreeNode;
    width: number;
    below: Below | null;
    branches: Sized[];
  }
  const size = (entry: WorldTreeNode): Sized => {
    if (entry.children.length === 0 || !open.has(entry.node.id)) return { entry, width: CARD.width, below: null, branches: [] };
    const below = belowOf(entry, open);
    const branches = below.branches.map(size);
    const widths = [...branches.map((branch) => branch.width), ...below.columns.map((column) => column.width + GAP.hang)];
    const width = widths.reduce((sum, item) => sum + item + GAP.x, -GAP.x) + (below.alone ? GAP.x : 0);
    return { entry, width: Math.max(CARD.width, width), below, branches };
  };

  const card = (entry: WorldTreeNode, x: number, y: number, isOpen: boolean) => {
    cards.push({ entry, x, y, inside: countInside(entry), open: isOpen });
    height = Math.max(height, y + CARD.height);
  };

  /** Returns the middle of the card */
  const place = ({ entry, width, below, branches }: Sized, left: number, y: number): number => {
    const middle = below?.alone ? left + CARD.width / 2 : left + width / 2;
    card(entry, middle - CARD.width / 2, y, below !== null);
    if (!below) return middle;
    const foot = y + CARD.height;
    const bus = foot + GAP.level / 2 + 4;
    const top = foot + GAP.level;
    /** From the card along the bus down to `x` */
    const down = (x: number) => {
      const side = Math.sign(x - middle);
      if (Math.abs(x - middle) < 2 * BEND) return `M${middle} ${foot}V${bus - BEND}C${middle} ${bus} ${x} ${bus} ${x} ${bus + BEND}`;
      return `M${middle} ${foot}V${bus - BEND}Q${middle} ${bus} ${middle + side * BEND} ${bus}H${x - side * BEND}Q${x} ${bus} ${x} ${bus + BEND}`;
    };
    const from = entry.node.id;
    const needed = [...branches.map((branch) => branch.width), ...below.columns.map((column) => column.width + GAP.hang)].reduce((sum, item) => sum + item + GAP.x, -GAP.x);
    let at = below.alone ? left + GAP.x : left + (width - needed) / 2;
    for (const branch of branches) {
      const x = place(branch, at, top);
      lines.push({ from, to: branch.entry.node.id, d: Math.abs(x - middle) < 1 ? `M${middle} ${foot}V${top}` : `${down(x)}V${top}` });
      at += branch.width + GAP.x;
    }
    for (const column of below.columns) {
      const rail = below.alone ? at : at + 6;
      const start = below.alone ? `M${rail} ${foot}` : down(rail);
      let next = top;
      for (const item of column.items) {
        const x = at + GAP.hang;
        if ('entry' in item) card(item.entry, x, next, false);
        else bundles.push({ ...item.bundle, x, y: next });
        const beside = next + Math.min(CARD.height, heightOf(item)) / 2;
        lines.push({ from, to: 'entry' in item ? item.entry.node.id : item.bundle.id, d: `${start}V${beside - BEND}Q${rail} ${beside} ${rail + BEND} ${beside}H${x}` });
        next += heightOf(item) + GAP.row;
      }
      height = Math.max(height, next - GAP.row);
      at += column.width + GAP.hang + GAP.x;
    }
    return middle;
  };

  let x = 0;
  for (const root of roots.map(size)) {
    place(root, x, 0);
    x += root.width + (root.below ? GAP.roots : GAP.x);
  }
  const width = cards.length === 0 ? 0 : Math.max(...cards.map((item) => item.x + CARD.width), ...bundles.map((item) => item.x + item.width));
  return { width, height, cards, bundles, lines };
}

/** The middle of an entry or a bundle; an entry in an open bundle lies on its tile. Null while it is folded away */
export function pointOf({ cards, bundles }: TreeLayout, id: string): Placed | null {
  const card = cards.find((item) => item.entry.node.id === id);
  if (card) return { x: card.x + CARD.width / 2, y: card.y + CARD.height / 2 };
  for (const bundle of bundles) {
    if (bundle.id === id) return { x: bundle.x + bundle.width / 2, y: bundle.y + BUNDLE_HEIGHT / 2 };
    const index = bundle.open ? bundle.entries.findIndex((entry) => entry.node.id === id) : -1;
    if (index < 0) continue;
    const [column, row] = [index % bundle.columns, Math.floor(index / bundle.columns)];
    return {
      x: bundle.x + TILE.rim + column * (TILE.width + TILE.gap) + TILE.width / 2,
      y: bundle.y + TILE.top + row * (TILE.height + TILE.gap) + TILE.height / 2,
    };
  }
  return null;
}
