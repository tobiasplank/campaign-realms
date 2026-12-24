/** Parting the marks of a map (plan 09): nothing players read tells that there is more */
import { describe, expect, it } from 'vitest';
import type { MapPayload, MapSecretPayload } from '../map';
import { markSteps, mergeMarks, splitMarks, type Known, type KnownTargets, type MapMarks } from '../marks';

const place = (id: string, nodeId: string) => ({ id, x: 1, y: 2, nodeId });
const link = (id: string, mapId: string, x = 5) => ({ id, x, y: 6, mapId, label: '' });
const map: MapPayload = { v: 1, title: 'Valley', folder: '', placeId: 'valley', picture: { width: 10, height: 10, key: '', files: [] }, grid: null, cell: null, north: 0, links: [link('l1', 'cellar')], places: [place('p1', 'mill'), place('p3', 'inn')] };
const secret: MapSecretPayload = { v: 1, mapId: 'm', placeId: null, places: [place('p2', 'lair')], links: [link('l2', 'tunnel')] };

const knowing = (change: Record<string, Known> = {}): KnownTargets => {
  const of = (id: string): Known => change[id] ?? (['lair', 'tunnel'].includes(id) ? 'hidden' : 'shared');
  return { place: of, map: of };
};
const run = (known: KnownTargets, marks: MapMarks = mergeMarks(map, secret), stored = { map, secret: secret as MapSecretPayload | null }) => {
  let next = 0;
  const parts = splitMarks(marks, stored.map, known, () => `a${(next += 1)}`);
  return { ...parts, steps: markSteps('m', stored, parts) };
};
/** The stored rows after the first `count` steps */
const after = (steps: ReturnType<typeof run>['steps'], count: number) =>
  steps.slice(0, count).reduce<{ map: MapPayload; secret: MapSecretPayload | null }>((stored, step) => ({ ...stored, ...step }), { map, secret });
const nodesOf = (marks: MapMarks) => marks.places.map(({ nodeId }) => nodeId).sort();

describe('marks of a map', () => {
  it('stores nothing when nothing changed', () => {
    expect(run(knowing()).steps).toEqual([]);
  });

  it('leaves the map alone when a hidden mark is added, moved or removed', () => {
    const all = mergeMarks(map, secret);
    for (const places of [[...all.places, place('p9', 'lair2')], all.places.map((mark) => (mark.nodeId === 'lair' ? { ...mark, x: 9 } : mark)), all.places.filter(({ nodeId }) => nodeId !== 'lair')]) {
      const { steps } = run(knowing({ lair2: 'hidden' }), { ...all, places });
      expect(steps).toHaveLength(1);
      expect(steps[0]).toHaveProperty('secret');
    }
  });

  it('gives an uncovered mark a new id and a place in the order of the ids', () => {
    const { shared, hidden } = run(knowing({ lair: 'shared' }));
    expect(shared.places.map(({ id, nodeId }) => [id, nodeId])).toEqual([['a1', 'lair'], ['p1', 'mill'], ['p3', 'inn']]);
    expect(hidden.places).toEqual([]);
  });

  it('hides the place of the whole map and passages to hidden maps', () => {
    const { shared, hidden } = run(knowing({ valley: 'hidden', cellar: 'hidden' }));
    expect(shared).toMatchObject({ placeId: null, links: [] });
    expect(hidden.placeId).toBe('valley');
    expect(hidden.links.map(({ mapId }) => mapId)).toEqual(['cellar', 'tunnel']);
  });

  it('drops marks of deleted places and maps', () => {
    const { shared, hidden } = run(knowing({ mill: 'gone', lair: 'gone', tunnel: 'gone', valley: 'gone' }));
    expect(nodesOf(shared)).toEqual(['inn']);
    expect(shared.placeId).toBeNull();
    expect(hidden).toEqual({ placeId: null, places: [], links: [] });
  });

  it('loses no mark when storing stops after any step', () => {
    const { steps } = run(knowing({ mill: 'hidden', lair: 'shared', valley: 'hidden' }));
    expect(steps.map((step) => Object.keys(step)[0])).toEqual(['secret', 'map', 'secret']);
    for (let count = 0; count <= steps.length; count += 1) {
      const stored = after(steps, count);
      const marks = mergeMarks(stored.map, stored.secret);
      expect(nodesOf(marks)).toEqual(['inn', 'lair', 'mill']);
      expect(marks.placeId).toBe('valley');
      // The next run ends where this one would have
      const again = run(knowing({ mill: 'hidden', lair: 'shared', valley: 'hidden' }), marks, stored);
      expect(nodesOf(again.shared)).toEqual(['inn', 'lair']);
      expect(nodesOf(again.hidden)).toEqual(['mill']);
    }
  });

  it('writes no list of places when players know none', () => {
    const { steps } = run(knowing({ mill: 'hidden', inn: 'hidden' }));
    const stored = after(steps, steps.length);
    expect(stored.map).not.toHaveProperty('places');
  });
});
