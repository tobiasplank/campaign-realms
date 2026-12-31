/**
 * What of the roads lies on the map itself (plan 10): their names, numbers at
 * the crossings of the open road and the points of one being bent. It also
 * keeps the open road or the chosen way in sight, on phones above the sheet.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapRoads';
import type { Point } from '../../../lib/maps/grid';
import { ROAD_LIMITS } from '../../../lib/maps/network/roads';
import type { MapView } from '../../../lib/maps/tiles';
import { pointAt } from '../../../lib/maps/travel/schedule';
import { formatMessage } from '../../../lib/ui/format';
import { useWide } from '../../../lib/ui/useWide';
import type { MapControls } from '../useCamera';
import { crossingsWith } from './crossings';
import { withoutPoint, type Roads } from './useRoads';

interface RoadLayerProps {
  lang: Locale;
  roads: Roads;
  controls: MapControls;
}

const at = ({ x, y }: Point): CSSProperties => ({ transform: `translate(calc(${x}px * var(--scale)), calc(${y}px * var(--scale)))` });
const KEYS: Partial<Record<string, Point>> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };
/** Room between two points for a third one a finger can hit, in pixels of the screen */
const BETWEEN_PX = 56;
/** Kept free around what has to be seen; on phones the head of the map lies over the top */
const ROOM = { wide: 90, narrow: 36, top: 88 } as const;

interface Box extends Point {
  width: number;
  height: number;
}
function boxOf(points: readonly Point[]): Box | null {
  if (points.length === 0) return null;
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Moves the map only when something of the box is out of sight, and never comes nearer than it was */
function reveal(controls: MapControls, view: MapView, box: Box, covers: number, wide: boolean): void {
  const room = wide ? ROOM.wide : ROOM.narrow;
  const [left, top] = [(box.x - view.x) * view.scale, (box.y - view.y) * view.scale];
  const free = Math.max(120, view.height - covers);
  const above = wide ? room : Math.min(ROOM.top, free / 3);
  if (left >= room / 2 && top >= (wide ? above / 2 : above) - 1 && left + box.width * view.scale <= view.width - room / 2 && top + box.height * view.scale <= free - room / 2) return;
  const scale = Math.min(view.scale, (view.width - 2 * room) / Math.max(1, box.width), (free - above - room) / Math.max(1, box.height));
  const [width, height] = [view.width / scale, view.height / scale];
  controls.frame({ x: box.x + box.width / 2 - width / 2, y: box.y + box.height / 2 - (above + (free - above - room) / 2) / scale, width, height }, true);
}

export default function RoadLayer({ lang, roads: { mode, setMode, roads, places, ways, stops, scale, snap }, controls }: RoadLayerProps) {
  const t = getTranslations(lang).mapRoads.course;
  const wide = useWide();
  const view = useRef<MapView | null>(null);
  const [zoom, setZoom] = useState(1);
  useEffect(
    () =>
      controls.watch((next) => {
        view.current = next;
        scale.current = next.scale;
        // Only steps that change which points have room
        setZoom((before) => (Math.abs(next.scale / before - 1) > 0.1 ? next.scale : before));
      }),
    [controls, scale],
  );

  const open = mode?.kind === 'road' ? mode.id : mode?.kind === 'list' ? mode.picked : null;
  const line = roads.lines.find(({ id }) => id === open);
  const planned = mode?.kind === 'plan' && mode.picking === null;
  const way = planned ? ways.routes[ways.chosen] : undefined;
  const points = line?.points ?? (planned ? [...(way?.sections.flatMap((section) => section.points) ?? []), ...stops.filter((stop) => stop !== null)] : []);
  const box = boxOf(points);
  const shown = box && JSON.stringify(box);
  const now = useRef({ controls, box });
  now.current = { controls, box };
  useEffect(() => {
    const look = (covers: number) => {
      const { controls: camera, box: area } = now.current;
      if (view.current && area) reveal(camera, view.current, area, covers, wide);
    };
    if (shown === null) return;
    const side = wide ? null : document.querySelector<HTMLElement>('[data-map-side]');
    if (!side) return look(0);
    const watch = new ResizeObserver(() => {
      const screen = side.parentElement?.getBoundingClientRect();
      const covers = Math.max(0, (screen?.bottom ?? 0) - side.getBoundingClientRect().top);
      now.current.controls.cover(covers);
      look(covers);
    });
    watch.observe(side);
    return () => {
      watch.disconnect();
      now.current.controls.cover(0);
    };
  }, [shown, wide]);

  const held = useRef<Point | null>(null);
  if (mode === null) return null;
  if (mode.kind === 'course') {
    const secret = roads.hidden.has(mode.id);
    const move = (index: number, point: Point) => setMode({ ...mode, points: mode.points.map((old, other) => (other === index ? point : old)), picked: index });
    const count = mode.points.length;
    return (
      <>
        {count < ROAD_LIMITS.linePoints &&
          mode.points.slice(1).map((to, index) => {
            const from = mode.points[index];
            if (Math.hypot(to.x - from.x, to.y - from.y) * zoom < BETWEEN_PX) return null;
            const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
            return <button key={`between-${index}`} type="button" className="realm-map-grip realm-road-between" style={at(middle)} aria-label={formatMessage(t.between, { number: index + 1 })} data-map-panel="" onClick={() => setMode({ ...mode, points: [...mode.points.slice(0, index + 1), middle, ...mode.points.slice(index + 1)], picked: index + 1 })} />;
          })}
        {mode.points.map((point, index) => (
          <button
            key={index}
            type="button"
            className="realm-map-grip"
            style={at(point)}
            aria-label={formatMessage(t.point, { number: index + 1, count })}
            aria-pressed={mode.picked === index}
            data-map-panel=""
            onPointerDown={(event) => {
              const under = controls.pointAt(event);
              if (!under) return;
              held.current = { x: point.x - under.x, y: point.y - under.y };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              const under = held.current && controls.pointAt(event);
              if (under && held.current) move(index, { x: under.x + held.current.x, y: under.y + held.current.y });
            }}
            onPointerUp={() => {
              if (held.current) move(index, snap(point, secret, mode.id));
              held.current = null;
            }}
            onPointerCancel={() => (held.current = null)}
            onClick={() => setMode({ ...mode, picked: index })}
            onKeyDown={(event) => {
              const step = KEYS[event.key];
              if (step) {
                event.preventDefault();
                const far = event.shiftKey ? 1 : 5;
                move(index, { x: Math.max(0, point.x + step.x * far), y: Math.max(0, point.y + step.y * far) });
              } else if (event.key === 'Delete') setMode(withoutPoint({ ...mode, picked: index }));
            }}
          />
        ))}
      </>
    );
  }
  if (mode.kind !== 'list' && mode.kind !== 'road') return null;
  // A name on a place's own would hide both
  const isFree = (point: Point) => places.every(({ x, y }) => Math.hypot(x - point.x, y - point.y) * zoom > 40);
  return (
    <>
      {roads.lines.map(({ id, name, points: way }) => {
        const spot = name && ([0.5, 0.35, 0.65].map((share) => pointAt(way, share)).find(isFree) ?? pointAt(way, 0.5));
        return (
          spot && (
            <span key={id} className="realm-road-name" style={at(spot)} aria-hidden="true">
              <span>{name}</span>
            </span>
          )
        );
      })}
      {line &&
        mode.kind === 'road' &&
        crossingsWith(line, roads).map((crossing, index) => (
          <span key={`${crossing.other.id} ${crossing.x} ${crossing.y}`} className="realm-road-crossing" style={at(crossing)} aria-hidden="true">
            <span>{index + 1}</span>
          </span>
        ))}
    </>
  );
}
