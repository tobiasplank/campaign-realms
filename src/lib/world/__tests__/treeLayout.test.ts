import { describe, expect, it } from 'vitest';
import { bundleId } from '../folders';
import { buildWorldGraph, worldTree, type WorldNode } from '../index';
import type { WorldType } from '../node';
import { CARD, layoutTree, pointOf, TILE, treeRoots, type TreeLayout } from '../treeLayout';

const node = (id: string, type: WorldType, parentId: string | null = null): WorldNode => ({
  id,
  visibility: 'party',
  payload: { v: 1, title: id, type, summary: '', parentId, wikiId: null },
  updatedAt: '2026-12-27T00:00:00Z',
});
const treeOf = (nodes: WorldNode[]) => treeRoots(worldTree(buildWorldGraph(nodes, 'en')));
const many = (count: number, name: string, type: WorldType, parent: string) => Array.from({ length: count }, (_, index) => node(`${name}${index}`, type, parent));

const world = [
  node('land', 'continent'),
  node('north', 'region', 'land'),
  node('realm', 'kingdom', 'land'),
  node('town', 'city', 'realm'),
  node('village', 'village', 'realm'),
  node('hamlet', 'village', 'realm'),
  node('inn', 'building', 'town'),
  node('guild', 'organization', 'town'),
  node('smith', 'person', 'guild'),
  ...many(6, 'guard', 'person', 'town'),
  node('island', 'region'),
  node('stranger', 'person'),
];
const everything = new Set([...world.map((item) => item.id), bundleId('town', 'person')]);

const boxes = (layout: TreeLayout) => [
  ...layout.cards.map((item) => ({ id: item.entry.node.id, x: item.x, y: item.y, width: CARD.width as number, height: CARD.height as number })),
  ...layout.bundles.map(({ id, x, y, width, height }) => ({ id, x, y, width, height })),
];
/** Pairs that lie on each other */
function overlaps(layout: TreeLayout): string[] {
  const all = boxes(layout);
  return all.flatMap((a, index) => all.slice(index + 1).flatMap((b) => (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height ? [`${a.id} ${b.id}`] : [])));
}
const at = (layout: TreeLayout, id: string) => {
  const box = boxes(layout).find((item) => item.id === id);
  if (!box) throw new Error(`${id} is not in the tree`);
  return box;
};

describe('the world register as a family tree', () => {
  it('leaves out of the tree what belongs to nothing and holds nothing', () => {
    const { roots, loose } = treeOf(world);
    expect(roots.map((entry) => entry.node.id)).toEqual(['land']);
    expect(loose.map((entry) => entry.node.id)).toEqual(['island', 'stranger']);
    // An organization with members stands in the tree, otherwise nobody would find them
    expect(treeOf([...world, node('band', 'tribe'), node('scout', 'person', 'band')]).roots.map((entry) => entry.node.id)).toEqual(['land', 'band']);
  });

  it('makes a tree of places nothing lies in yet', () => {
    const { roots, loose } = treeOf([node('a', 'city'), node('b', 'city'), node('c', 'person')]);
    expect([roots.length, loose.length]).toEqual([2, 1]);
    const layout = layoutTree(roots, new Set());
    expect(overlaps(layout)).toEqual([]);
    expect(layout.lines).toEqual([]);
    expect(layoutTree([], new Set())).toEqual({ width: 0, height: 0, cards: [], bundles: [], lines: [] });
  });

  it('shows only what is open, with the number of everything below', () => {
    const { roots } = treeOf(world);
    const closed = layoutTree(roots, new Set());
    expect(closed.cards.map((item) => [item.entry.node.id, item.inside, item.open])).toEqual([['land', 14, false]]);
    const first = layoutTree(roots, new Set(['land']));
    expect(first.cards.map((item) => item.entry.node.id).sort()).toEqual(['land', 'north', 'realm']);
    expect(first.lines.map((line) => line.to).sort()).toEqual(['north', 'realm']);
  });

  it('puts every entry below the one it lies in, and nothing on anything else', () => {
    const layout = layoutTree(treeOf(world).roots, everything);
    expect(overlaps(layout)).toEqual([]);
    for (const { from, to } of layout.lines) expect(at(layout, to).y).toBeGreaterThan(at(layout, from).y + CARD.height);
    for (const box of boxes(layout)) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(layout.width);
      expect(box.y + box.height).toBeLessThanOrEqual(layout.height);
    }
    // Every card but the first has exactly one line
    expect(layout.lines.length).toBe(boxes(layout).length - 1);
  });

  it('keeps persons and organizations in bundles, except one alone and one with something inside', () => {
    const layout = layoutTree(treeOf(world).roots, new Set(['land', 'realm', 'town', 'guild']));
    expect(layout.bundles.map((item) => [item.id, item.open, item.entries.length])).toEqual([[bundleId('town', 'person'), false, 6]]);
    expect(layout.cards.map((item) => item.entry.node.id)).toEqual(expect.arrayContaining(['guild', 'smith']));
    const open = layoutTree(treeOf(world).roots, everything).bundles[0];
    expect([open.open, open.columns]).toEqual([true, 4]);
    expect(open.height).toBeGreaterThan(layout.bundles[0].height);
  });

  it('puts a few places beside each other, each below a line of its own', () => {
    const layout = layoutTree(treeOf([node('land', 'region'), ...many(3, 'village', 'village', 'land')]).roots, new Set(['land']));
    const [land, ...villages] = layout.cards;
    expect(new Set(villages.map((item) => item.y)).size).toBe(1);
    expect(villages[1].x).toBe(land.x);
    layout.lines.forEach((line, index) => expect(line.d.endsWith(` ${villages[index].x + CARD.width / 2} ${villages[index].y}`) || line.d.endsWith(`V${villages[index].y}`)).toBe(true));
    expect(overlaps(layout)).toEqual([]);
  });

  it('starts another column when many places lie in one', () => {
    const layout = layoutTree(treeOf([node('land', 'region'), ...many(20, 'village', 'village', 'land')]).roots, new Set(['land']));
    expect(new Set(layout.cards.slice(1).map((item) => item.x)).size).toBe(4);
    expect(overlaps(layout)).toEqual([]);
  });

  it('lays out a large world without a card on another', () => {
    const large = [node('land', 'continent'), ...many(8, 'realm', 'kingdom', 'land')];
    for (let realm = 0; realm < 8; realm++) {
      large.push(...many(6, `town${realm}-`, 'city', `realm${realm}`));
      for (let town = 0; town < 6; town++) large.push(...many(5, `house${realm}-${town}-`, 'building', `town${realm}-${town}`), ...many(9, `person${realm}-${town}-`, 'person', `town${realm}-${town}`));
    }
    const layout = layoutTree(treeOf(large).roots, new Set(large.flatMap((item) => [item.id, bundleId(item.id, 'person')])));
    expect(large.length).toBe(729);
    expect(overlaps(layout)).toEqual([]);
    expect(layout.bundles.length).toBe(48);
  });

  it('finds the middle of a card, of a bundle and of a tile in an open bundle', () => {
    const roots = treeOf(world).roots;
    const open = layoutTree(roots, everything);
    const town = at(open, 'town');
    expect(pointOf(open, 'town')).toEqual({ x: town.x + CARD.width / 2, y: town.y + CARD.height / 2 });
    const guards = at(open, bundleId('town', 'person'));
    // The sixth of six in four columns: second row, second column
    expect(pointOf(open, 'guard5')).toEqual({ x: guards.x + TILE.rim + 1.5 * TILE.width + TILE.gap, y: guards.y + TILE.top + 1.5 * TILE.height + TILE.gap });
    const closed = layoutTree(roots, new Set(world.map((item) => item.id)));
    expect(pointOf(closed, 'guard5')).toBeNull();
    expect(pointOf(closed, bundleId('town', 'person'))?.x).toBe(at(closed, bundleId('town', 'person')).x + CARD.width / 2);
  });
});
