/**
 * The frame a DM lays over printed cells (plan 09, phase 3): two corners to
 * drag or to move with the arrow keys, a tenth of a pixel of the map with
 * Shift. For hexagons and for a known distance the two grips stand alone, and
 * at the far end of the map there is only one.
 */
import { useEffect, useRef, type CSSProperties } from 'react';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import type { Point } from '../../lib/maps/grid';
import type { MapControls } from './useCamera';
import type { GridTool } from './useGridSettings';
import { useWide } from '../../lib/ui/useWide';

interface GridFrameProps {
  lang: Locale;
  tool: GridTool;
  /** The frame lies over squares, not between two hexagons */
  squares: boolean;
  controls: MapControls;
  onChange: (tool: GridTool) => void;
}

const at = ({ x, y }: Point): CSSProperties => ({ transform: `translate(calc(${x}px * var(--scale)), calc(${y}px * var(--scale)))` });
const KEYS: Partial<Record<string, Point>> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };

/** Pixels between a grip and the panel or the rim of a phone */
const GRIP_ROOM = 32;

export default function GridFrame({ lang, tool, squares, controls, onChange }: GridFrameProps) {
  const t = getTranslations(lang).maps.grid;
  const held = useRef<Point | null>(null);
  const { kind, from, to } = tool;
  const wide = useWide();
  const now = useRef({ controls, from, to });
  now.current = { controls, from, to };
  // What lies on the map comes into view: the far end mostly lies outside it, and on phones the panel covers the lower half
  useEffect(() => {
    const reveal = (below: number) => {
      const { controls: view, from: start, to: end } = now.current;
      for (const point of [start, end]) view.show(point, below > 0 ? { left: GRIP_ROOM, right: GRIP_ROOM, bottom: below + GRIP_ROOM } : {});
    };
    const panel = wide ? null : document.querySelector('.realm-map-grid-panel');
    if (!panel) return reveal(0);
    const watch = new ResizeObserver(() => {
      const box = panel.getBoundingClientRect();
      const covers = Math.max(0, (panel.parentElement?.getBoundingClientRect().bottom ?? box.bottom) - box.top);
      now.current.controls.cover(covers);
      reveal(covers);
    });
    watch.observe(panel);
    return () => {
      watch.disconnect();
      now.current.controls.cover(0);
    };
  }, [kind, wide]);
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
  const [first, last] = kind === 'end' ? ['', t.gripFar] : kind === 'known' ? [t.gripFrom, t.gripTo] : squares ? [t.gripStart, t.gripEnd] : [t.gripFirst, t.gripLast];
  return (
    <>
      {kind === 'fit' && squares && <span className="realm-map-frame" style={{ ...at({ x: left, y: top }), width: `calc(${right - left}px * var(--scale))`, height: `calc(${bottom - top}px * var(--scale))` }} />}
      {kind !== 'end' && grip(from, first, (next) => onChange({ ...tool, from: next }))}
      {grip(to, last, (next) => onChange({ ...tool, to: next }))}
    </>
  );
}
