/**
 * Measuring on an open map (plan 09, phase 3): the points someone chose, the
 * way between them and what is drawn for it. Nothing of it leaves the page.
 */
import { useMemo, useState } from 'react';
import { cellAt, cellCenter, type MapGrid, type Point } from '../../lib/maps/grid';
import { cellsAlong, type MeasureWay } from '../../lib/maps/measure';
import type { MapLayers } from './useMapView';

const GOLD = 'rgb(242 207 115)';
const DARK = 'rgb(20 16 10 / 0.85)';

/** A golden line with a dark rim and a dot at every point, readable on every ground */
export function drawWay(points: readonly Point[]): MapLayers['over'] {
  return (context, view, ratio) => {
    const at = ({ x, y }: Point): [number, number] => [(x - view.x) * view.scale * ratio, (y - view.y) * view.scale * ratio];
    context.save();
    context.lineJoin = context.lineCap = 'round';
    context.beginPath();
    for (const point of points) context.lineTo(...at(point));
    for (const [width, color] of [[6, DARK], [3, GOLD]] as const) {
      context.lineWidth = width * ratio;
      context.strokeStyle = color;
      context.stroke();
    }
    for (const point of points) {
      context.beginPath();
      context.arc(...at(point), 5 * ratio, 0, 2 * Math.PI);
      context.lineWidth = 2.5 * ratio;
      context.fillStyle = GOLD;
      context.strokeStyle = DARK;
      context.fill();
      context.stroke();
    }
    context.restore();
  };
}

/** `byGrid` is false for readers who don't see the grid: their ways are straight and don't jump to its cells */
export function useMeasure(grid: MapGrid | null, byGrid: boolean) {
  const [points, setPoints] = useState<Point[] | null>(null);
  const [chosen, setWay] = useState<MeasureWay>('grid');
  const way = byGrid ? chosen : 'straight';
  const shown = useMemo(() => (points && grid && way === 'grid' ? points.map((point) => cellCenter(grid, cellAt(grid, point))) : points), [points, grid, way]);
  const over = useMemo(() => (shown && shown.length > 0 ? drawWay(shown) : null), [shown]);
  return {
    active: points !== null,
    points: shown ?? [],
    cells: points && grid ? cellsAlong(grid, points, way) : 0,
    way,
    setWay,
    over,
    start: () => setPoints([]),
    add: (point: Point) => setPoints((before) => [...(before ?? []), point]),
    back: () => setPoints((before) => before && before.slice(0, -1)),
    clear: () => setPoints([]),
    stop: () => setPoints(null),
  };
}
