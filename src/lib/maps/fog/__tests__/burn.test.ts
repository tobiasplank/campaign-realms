import { describe, expect, it, vi } from 'vitest';
import { TILE_EDGE, tileArea } from '../../tiles';
import { burnt, halved, type TilePixels } from '../burn';
import { coveredMask, shownCells, showsPoint, withShape } from '../mask';

// Draws whole pictures: a busy computer takes longer than the usual five seconds
vi.setConfig({ testTimeout: 30_000 });

const map = coveredMask({ width: 1000, height: 700 });
const open = withShape(map, { kind: 'round', from: { x: 100, y: 60 }, to: { x: 820, y: 640 } }, true);
const shown = shownCells(open);

/** What may be seen is green, everything hidden is pure red */
function picture(x: number, y: number): TilePixels {
  const area = tileArea(map.size, { level: 0, x, y });
  const data = new Uint8ClampedArray(area.width * area.height * 4);
  for (let row = 0; row < area.height; row += 1) {
    for (let column = 0; column < area.width; column += 1) {
      const seen = showsPoint(open, shown, { x: area.x + column, y: area.y + row });
      data.set([seen ? 0 : 255, seen ? 200 : 0, 0, 255], (row * area.width + column) * 4);
    }
  }
  return { width: area.width, height: area.height, data };
}
const reds = ({ data }: TilePixels) => data.filter((_, index) => index % 4 === 0).reduce((sum, value) => sum + value, 0);
const tiles = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => burnt(picture(x, y), open, shown, { x, y }));

describe('pictures for players', () => {
  it('hold no trace of what is hidden, on any level', () => {
    expect(tiles.map(reds)).toEqual([0, 0, 0, 0]);
    let level = halved(tiles);
    for (let step = 0; step < 5; step += 1) {
      expect(reds(level)).toBe(0);
      expect(level.data.some((value) => value > 0)).toBe(true);
      level = halved([level, null, null, null]);
    }
  });

  it('are the same whatever lies under the fog', () => {
    const other = picture(0, 0);
    for (let index = 0; index < other.data.length; index += 4) if (other.data[index] === 255) other.data.set([1, 2, 255, 255], index);
    expect(burnt(other, open, shown, { x: 0, y: 0 })).toEqual(tiles[0]);
  });

  it('keep every pixel that is seen', () => {
    const whole = picture(1, 1);
    expect(whole).toMatchObject({ width: 488, height: 188 });
    whole.data.forEach((_, index) => {
      if (index % 4 === 1) expect(tiles[3].data[index]).toBe(whole.data[index]);
    });
  });

  it('keep their colors at the edge when they get smaller', () => {
    const child: TilePixels = { width: 2, height: 2, data: Uint8ClampedArray.from([200, 100, 40, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) };
    const smaller = halved([null, child, null, null]);
    expect(smaller.width).toBe(TILE_EDGE);
    expect([...smaller.data.subarray((TILE_EDGE / 2) * 4, (TILE_EDGE / 2) * 4 + 8)]).toEqual([200, 100, 40, 64, 0, 0, 0, 0]);
  });

  it('refuse a tile of another size', () => {
    expect(() => burnt(picture(1, 1), open, shown, { x: 0, y: 0 })).toThrow();
  });
});
