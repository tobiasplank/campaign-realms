/** Parting the marks of a map (plan 09): nothing players read tells that there is more */
import { describe, expect, it } from 'vitest';
import type { MapPayload, MapSecretPayload } from '../map';
import { HIDDEN_LIMITS, MAP_LIMITS } from '../map';
import { markSteps, mergeMarks, splitMarks, tooManyMarks, type Known, type KnownTargets, type MapMarks } from '../marks';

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
const nodesOf = (marks: Pick<MapMarks, 'places'>) => marks.places.map(({ nodeId }) => nodeId).sort();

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
    expect(hidden).toEqual({ placeId: null, places: [], links: [], roads: { lines: [], bridges: [] } });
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

  const many = (name: string, count: number) => Array.from({ length: count }, (_, n) => place(`${name}${n}`, `${name}${n}`));
  const full = (visible: number, hidden: number) => ({ map: { ...map, places: many('v', visible) }, secret: { ...secret, places: many('h', hidden) } });
  const all = (of: Known): KnownTargets => ({ place: () => of, map: () => of });

  it.each([[200, 150], [300, 300]])('hides all of %i visible places beside %i hidden ones', (visible, hidden) => {
    const stored = full(visible, hidden);
    const { steps } = run(all('hidden'), mergeMarks(stored.map, stored.secret), stored);
    for (const step of steps) if ('secret' in step) expect(step.secret.places.length).toBeLessThanOrEqual(HIDDEN_LIMITS.places);
    const last = steps.reduce<{ map: MapPayload; secret: MapSecretPayload }>((state, step) => ({ ...state, ...step }), stored);
    expect(last.map).not.toHaveProperty('places');
    expect(last.secret.places).toHaveLength(visible + hidden);
  });

  it('still hides a place when others have no room to be uncovered, and then rests', () => {
    const stored = full(MAP_LIMITS.places, 150);
    const known: KnownTargets = { place: (id) => (id === 'v0' ? 'hidden' : 'shared'), map: () => 'shared' };
    const { shared, hidden, steps } = run(known, mergeMarks(stored.map, stored.secret), stored);
    expect(shared.places).toHaveLength(MAP_LIMITS.places);
    expect(nodesOf(shared)).not.toContain('v0');
    expect(hidden.places).toHaveLength(150);
    const last = steps.reduce<{ map: MapPayload; secret: MapSecretPayload }>((state, step) => ({ ...state, ...step }), stored);
    expect(run(known, mergeMarks(last.map, last.secret), last).steps).toEqual([]);
  });

  it('refuses only new marks past the shared limit', () => {
    const { map: fullMap, secret: fullSecret } = full(200, 150);
    const now = mergeMarks(fullMap, fullSecret);
    expect(tooManyMarks(now, now)).toBe(false);
    expect(tooManyMarks(now, { ...now, places: now.places.slice(1) })).toBe(false);
    expect(tooManyMarks(now, { ...now, places: [...now.places, place('n', 'new')] })).toBe(true);
    expect(tooManyMarks({ ...now, places: many('a', 299) }, { ...now, places: many('a', 300) })).toBe(false);
  });
});
