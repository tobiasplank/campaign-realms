/**
 * The frame a DM lays over printed cells (plan 09, phase 3): two corners to
 * drag or to move with the arrow keys, a tenth of a pixel of the map with
 * Shift. For hexagons the two grips stand on the middle of two cells.
 */
import { useRef, type CSSProperties } from 'react';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import type { Point } from '../../lib/maps/grid';
import type { MapControls } from './useCamera';

interface GridFrameProps {
  lang: Locale;
  from: Point;
  to: Point;
  /** Two middles of cells instead of a frame */
  line: boolean;
  controls: MapControls;
  onChange: (from: Point, to: Point) => void;
}

const at = ({ x, y }: Point): CSSProperties => ({ transform: `translate(calc(${x}px * var(--scale)), calc(${y}px * var(--scale)))` });
const KEYS: Partial<Record<string, Point>> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };

export default function GridFrame({ lang, from, to, line, controls, onChange }: GridFrameProps) {
  const t = getTranslations(lang).maps.grid;
  const held = useRef<Point | null>(null);
  const grip = (point: Point, label: string, move: (next: Point) => void) => (
    <button
      type="button"
      className="realm-map-grip"
      style={at(point)}
      aria-label={label}
      data-map-panel=""
      onPointerDown={(event) => {
        const under = controls.pointAt(event);
        if (!under) return;
        // Taken where the finger lies, so the corner doesn't jump under it
        held.current = { x: point.x - under.x, y: point.y - under.y };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const under = held.current && controls.pointAt(event);
        if (under && held.current) move({ x: under.x + held.current.x, y: under.y + held.current.y });
      }}
      onPointerUp={() => (held.current = null)}
      onPointerCancel={() => (held.current = null)}
      onKeyDown={(event) => {
        const step = KEYS[event.key];
        if (!step) return;
        event.preventDefault();
        const far = event.shiftKey ? 0.1 : 1;
        move({ x: point.x + step.x * far, y: point.y + step.y * far });
      }}
    />
  );
  const [left, top, right, bottom] = [Math.min(from.x, to.x), Math.min(from.y, to.y), Math.max(from.x, to.x), Math.max(from.y, to.y)];
  return (
    <>
      {!line && <span className="realm-map-frame" style={{ ...at({ x: left, y: top }), width: `calc(${right - left}px * var(--scale))`, height: `calc(${bottom - top}px * var(--scale))` }} />}
      {grip(from, line ? t.gripFirst : t.gripStart, (next) => onChange(next, to))}
      {grip(to, line ? t.gripLast : t.gripEnd, (next) => onChange(from, next))}
    </>
  );
}
