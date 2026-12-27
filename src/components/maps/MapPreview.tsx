/**
 * Small picture of a map for the overview: its coarsest tile, loaded once it
 * is seen. It fills its box and lies on a narrow sheet of parchment, as an open
 * map does. Of a map with fog players get what their group sees, in its fog,
 * where most of it is uncovered;
 * the sheet goes around every preview, so it tells nothing about where a map ends.
 */
import { useEffect, useRef } from 'react';
import { coarsestTiles, drawMap, filledBy, SHEET_RIM, type SheetPictures } from '../../lib/maps/view/draw';
import type { MapScene } from '../../lib/maps/view/scene';
import { sheetPictures } from '../../lib/maps/view/sheet';
import { openTilePictures } from '../../lib/maps/view/tilePictures';
import '../../styles/maps.css';

/** Parchment around it, in CSS pixels */
const RIM = 5;
/** The sheet is drawn smaller by this than around an open map: its grain, its edge and the border that melts into it */
const SMALLER = 2;
const PIXEL_RATIO_MAX = 2;

interface MapPreviewProps {
  scene: MapScene;
  rim?: number;
}

export default function MapPreview({ scene, rim = RIM }: MapPreviewProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const veil = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const [surface, over] = [canvas.current, veil.current];
    if (!surface || !over) return;
    const { size, parts, fog, start } = scene;
    let layers: { part: (typeof parts)[number]; tiles: ReturnType<typeof openTilePictures> }[] = [];
    let closed = false;
    let sheet: SheetPictures | null = null;
    const close = () => {
      for (const { tiles } of layers) tiles.close();
    };
    const ratio = Math.min(PIXEL_RATIO_MAX, window.devicePixelRatio || 1);
    /** The box as it is when the preview comes into sight; later it only grows and shrinks with its card */
    const place = () => {
      const box = { width: Math.max(1, surface.clientWidth), height: Math.max(1, surface.clientHeight) };
      return { box, inner: { width: Math.max(1, box.width - 2 * rim), height: Math.max(1, box.height - 2 * rim) } };
    };
    let { box, inner } = place();
    const draw = () => {
      const part = filledBy(size, inner, fog?.cells);
      const scale = part.scale * SMALLER;
      const view = { x: (-rim * SMALLER) / scale, y: (-rim * SMALLER) / scale, scale, width: box.width * SMALLER, height: box.height * SMALLER, rim: (rim * SMALLER) / SHEET_RIM };
      drawMap(surface, part, view, ratio / SMALLER, layers.map(({ part: { sheet: tiles, x, y }, tiles: { get } }) => ({ sheet: tiles, x: x - part.x, y: y - part.y, get })), sheet);
      if (layers.every(({ part, tiles }) => coarsestTiles(part.sheet).every((tile) => !part.source.place(tile) || tiles.get(tile)))) close();
    };
    const load = async () => {
      ({ box, inner } = place());
      // Without the parchment the map lies on the card alone
      sheet = await sheetPictures().catch(() => null);
      if (closed) return;
      if (fog) {
        const { openFogPainter } = await import('../../lib/maps/view/fogPaint');
        if (closed) return;
        const { x, y, scale } = filledBy(size, inner, fog.cells);
        const view = { x, y, scale, ...inner };
        const painter = openFogPainter(over, { as: 'player', size }, () => {
          painter.draw(view, ratio);
        });
        painter.set(fog, start);
        painter.draw(view, ratio);
      }
      layers = parts.map((part) => ({ part, tiles: openTilePictures(part.source, { onChange: draw, onProblem: () => undefined, kept: 4 }) }));
      for (const { part, tiles } of layers) tiles.want(coarsestTiles(part.sheet));
    };
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      load().catch(() => console.error('[maps] Drawing the preview of a map failed'));
    });
    observer.observe(surface);
    return () => {
      closed = true;
      observer.disconnect();
      close();
    };
  }, [scene, rim]);
  return (
    <span className="realm-map-card__picture" aria-hidden="true">
      <canvas ref={canvas} />
      <canvas ref={veil} style={{ inset: `${rim}px`, width: `calc(100% - ${2 * rim}px)`, height: `calc(100% - ${2 * rim}px)` }} />
    </span>
  );
}
