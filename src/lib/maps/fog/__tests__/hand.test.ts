import { describe, expect, it } from 'vitest';
import { beginShape, brushScale, drawnOn, FOG_TOOLS, isShape, shapeAt } from '../hand';
import { coveredMask, withShape } from '../mask';

const cells = (shape: Parameters<typeof withShape>[1]) => withShape(coveredMask({ width: 800, height: 800 }), shape, true).open.reduce((sum, value) => sum + value, 0);

describe('fog tools', () => {
  it.each(FOG_TOOLS)('make a shape from a drag (%s)', (tool) => {
    const way = [{ x: 300, y: 100 }, { x: 300, y: 300 }, { x: 100, y: 300 }];
    const shape = drawnOn(beginShape(tool, { x: 100, y: 100 }, 40), tool === 'brush' || tool === 'area' ? way : [{ x: 300, y: 300 }]);
    expect(isShape(shape)).toBe(true);
    expect(cells(shape)).toBeGreaterThan(300);
  });

  it('take a click only as a spot of the brush', () => {
    expect(FOG_TOOLS.filter((tool) => isShape(beginShape(tool, { x: 5, y: 5 }, 40)))).toEqual(['brush']);
  });

  it('leave out points that hardly moved', () => {
    const shape = drawnOn(beginShape('brush', { x: 0, y: 0 }, 40), [{ x: 1, y: 0 }, { x: 2, y: 1 }, { x: 9, y: 0 }]);
    expect(shape).toMatchObject({ points: [{ x: 0, y: 0 }, { x: 9, y: 0 }] });
  });

  it.each(FOG_TOOLS)('work with the keyboard, too (%s)', (tool) => expect(cells(shapeAt(tool, { x: 400, y: 400 }, 60))).toBeGreaterThan(100));

  it('measure the brush in cells where the map has some', () => {
    const drawn = brushScale({ width: 4096, height: 2048 }, 128);
    expect([drawn.by, drawn.first, Math.max(...drawn.steps)]).toEqual(['cells', 2, 30]);
    expect(brushScale({ width: 4096, height: 2048 }, null)).toMatchObject({ by: 'share', pixels: 4096 });
  });
});
