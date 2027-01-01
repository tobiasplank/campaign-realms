/**
 * Roads, routes and what is being drawn of them on an open map (plan 10):
 * paper below, ink above, so that they read on every picture. The kind shows
 * in the stroke (roads whole, paths dashed, water blue), a road only DM roles
 * know in turned colors: dark below, light above.
 */
import type { Point } from '../grid';
import { isWaterway, type RoadLine } from '../network/roads';
import type { Route } from '../network/route';
import type { MapView } from '../tiles';

export type Painter = (context: CanvasRenderingContext2D, view: MapView, ratio: number) => void;

const INK = { paper: 'rgb(247 236 210)', red: 'rgb(143 47 31)', blue: 'rgb(28 84 120)', dark: 'rgb(58 42 28)', secret: 'rgb(52 45 92)', gold: 'rgb(232 184 90)' } as const;

interface Stroke {
  width: number;
  color: string;
  dash?: readonly number[];
}

function pen(context: CanvasRenderingContext2D, view: MapView, ratio: number) {
  const at = ({ x, y }: Point): [number, number] => [(x - view.x) * view.scale * ratio, (y - view.y) * view.scale * ratio];
  context.lineJoin = context.lineCap = 'round';
  return {
    line: (points: readonly Point[], strokes: readonly Stroke[]) => {
      context.beginPath();
      for (const point of points) context.lineTo(...at(point));
      for (const { width, color, dash = [] } of strokes) {
        context.lineWidth = width * ratio;
        context.strokeStyle = color;
        context.setLineDash(dash.map((length) => length * ratio));
        context.stroke();
      }
      context.setLineDash([]);
    },
    dot: (point: Point, radius: number, fill: string, rim: string) => {
      context.beginPath();
      context.arc(...at(point), radius * ratio, 0, 2 * Math.PI);
      context.lineWidth = 3 * ratio;
      context.fillStyle = fill;
      context.strokeStyle = rim;
      context.fill();
      context.stroke();
    },
    /** Arrow heads along a way, one for every `every` pixels of the screen */
    arrows: (points: readonly Point[], every: number, color: string) => {
      let left = every / 2;
      for (const [index, to] of points.slice(1).entries()) {
        const [from, end] = [at(points[index]), at(to)];
        const [dx, dy] = [end[0] - from[0], end[1] - from[1]];
        const length = Math.hypot(dx, dy) / ratio;
        for (; left < length; left += every) {
          const share = left / length;
          context.save();
          context.translate(from[0] + dx * share, from[1] + dy * share);
          context.rotate(Math.atan2(dy, dx));
          context.beginPath();
          context.moveTo(8 * ratio, 0);
          context.lineTo(-6 * ratio, -7 * ratio);
          context.lineTo(-6 * ratio, 7 * ratio);
          context.closePath();
          context.lineWidth = 2 * ratio;
          context.fillStyle = color;
          context.strokeStyle = INK.paper;
          context.stroke();
          context.fill();
          context.restore();
        }
        left -= length;
      }
    },
  };
}

function strokesOf({ kind }: Pick<RoadLine, 'kind'>, secret: boolean): Stroke[] {
  const ink = secret ? INK.paper : isWaterway(kind) ? INK.blue : INK.red;
  const dash = kind === 'path' ? [7, 7] : kind === 'sea' ? [2, 8] : undefined;
  return [
    { width: secret ? 8 : 7, color: secret ? INK.secret : INK.paper },
    { width: secret ? 2.6 : 3.4, color: ink, dash },
  ];
}

/** Lines of the map; `picked` stands out and shows its bends */
export function roadsPainter(lines: readonly RoadLine[], hidden: ReadonlySet<string>, picked: string | null = null): Painter {
  return (context, view, ratio) => {
    context.save();
    const { line, dot, arrows } = pen(context, view, ratio);
    const chosen = lines.find(({ id }) => id === picked);
    if (chosen) line(chosen.points, [{ width: 14, color: INK.gold }]);
    for (const one of lines) line(one.points, strokesOf(one, hidden.has(one.id)));
    if (chosen?.current) arrows(chosen.points, 90, INK.blue);
    for (const point of chosen ? [chosen.points[0], chosen.points[chosen.points.length - 1]] : []) dot(point, 5.5, INK.paper, INK.dark);
    context.restore();
  };
}

/** A line somebody sets point by point */
export function draftPainter(points: readonly Point[], kind: RoadLine['kind'], secret: boolean): Painter {
  return (context, view, ratio) => {
    context.save();
    const { line, dot } = pen(context, view, ratio);
    line(points, [{ width: 12, color: INK.gold }, ...strokesOf({ kind }, secret)]);
    for (const point of points) dot(point, 5, INK.paper, INK.dark);
    context.restore();
  };
}

const wayOf = ({ sections }: Route) => sections.flatMap(({ points }) => points);

/** The ways a member can choose from, the chosen one on top. The faint network shows only until there is one: any other road beside it reads as part of the way. */
export function routePainter(lines: readonly RoadLine[], routes: readonly Route[], chosen: number, stops: readonly Point[]): Painter {
  return (context, view, ratio) => {
    context.save();
    const { line, dot } = pen(context, view, ratio);
    for (const { points } of routes.length > 0 ? [] : lines) line(points, [{ width: 3.5, color: INK.paper, dash: [6, 8] }]);
    routes.forEach((route, index) => {
      if (index !== chosen) line(wayOf(route), [{ width: 7, color: INK.paper }, { width: 3, color: INK.dark, dash: [2, 8] }]);
    });
    if (routes[chosen]) {
      line(wayOf(routes[chosen]), [{ width: 11, color: INK.paper }]);
      // Beside the roads it is dashed, as nobody keeps it
      for (const { line: road, points, kind } of routes[chosen].sections) line(points, [{ width: 6, color: kind && isWaterway(kind) ? INK.blue : INK.red, dash: road === null ? [10, 10] : undefined }]);
    }
    for (const stop of stops) dot(stop, 7, INK.paper, INK.dark);
    context.restore();
  };
}

/** Several one after another; null when there is nothing to paint */
export const together = (...painters: readonly (Painter | null | undefined)[]): Painter | null => {
  const all = painters.filter((painter) => painter !== null && painter !== undefined);
  return all.length === 0 ? null : (context, view, ratio) => all.forEach((painter) => painter(context, view, ratio));
};
