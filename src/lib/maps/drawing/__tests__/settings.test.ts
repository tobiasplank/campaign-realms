import { describe, expect, it } from 'vitest';
import { joinSettings, parseSettings, setSettings, type DrawingSettings } from '../settings';

const CELLAR: DrawingSettings = { title: 'Old cellar', x: 0, y: 0, width: 40, height: 30, ground: 'meadow@1', cell: { value: 5, unit: 'ft' }, grid: { shape: 'square', color: 'dark', opacity: 40, shown: true } };
const [A, B] = ['a'.repeat(16), 'b'.repeat(16)];

describe('settings of a drawing', () => {
  it('count up with every change', () => {
    const first = setSettings(null, CELLAR, A);
    expect(first).toEqual({ ...CELLAR, step: 1, writer: A });
    expect(setSettings(first, { ...CELLAR, title: ' New cellar ' }, B)).toEqual({ ...CELLAR, title: 'New cellar', step: 2, writer: B });
    expect(parseSettings({ ...first, cell: null, grid: null })).toEqual({ ...first, cell: null, grid: null });
    const placeId = '00000000-0000-4000-8000-00000000000a';
    expect(parseSettings({ ...first, placeId: placeId.toUpperCase() })).toEqual({ ...first, placeId });
    const finished = { pixels: 128, digest: `${'A'.repeat(43)}=` };
    expect(parseSettings({ ...first, finished })).toEqual({ ...first, finished });
    const places = [{ nodeId: '00000000-0000-4000-8000-000000000001', x: 2.5, y: 0 }];
    expect(parseSettings({ ...first, finished: { ...finished, places } })).toEqual({ ...first, finished: { ...finished, places } });
    for (const wrong of [null, [{ ...places[0], x: -1 }], [{ ...places[0], name: 'Lindau' }], [{ ...places[0], nodeId: 'mill' }]]) expect(parseSettings({ ...first, finished: { ...finished, places: wrong } })).toBeNull();
  });

  it.each([{ title: '' }, { title: 'x'.repeat(121) }, { x: 0.5 }, { width: 0 }, { width: 2001 }, { ground: 'meadow' }, { cell: { value: 0, unit: 'ft' } }, { cell: { value: 5, unit: 'm' } }, { cell: undefined }, { grid: { shape: 'square' } }, { step: 0 }, { writer: 'me' }, { folder: '' }, { placeId: 'x' }, { placeId: null }, { finished: null }, { finished: { pixels: 0, digest: `${'A'.repeat(43)}=` } }, { finished: { pixels: 128, digest: 'A' } }, { finished: { pixels: 128 } }])('refuse %j', (change) => {
    expect(parseSettings({ ...setSettings(null, CELLAR, A), ...change })).toBeNull();
  });

  it('end the same in every order', () => {
    const first = setSettings(null, CELLAR, A);
    const states = [first, setSettings(first, { ...CELLAR, title: 'One' }, A), setSettings(first, { ...CELLAR, title: 'Two' }, B)];
    const all = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].map((order) => order.reduce<ReturnType<typeof joinSettings>>((joined, index) => joinSettings(joined, states[index]), null));
    expect(new Set(all)).toEqual(new Set([states[2]]));
    expect(joinSettings(first, { ...first })).toBe(first);
  });
});
