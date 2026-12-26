/**
 * Small picture of a map for the overview: its coarsest tile, loaded once it
 * is seen. Of a map with fog players get what their group sees, in its fog.
 */
import { useEffect, useRef } from 'react';
import { coarsestTiles, drawMap } from '../../lib/maps/view/draw';
import type { MapScene } from '../../lib/maps/view/scene';
import { openTilePictures } from '../../lib/maps/view/tilePictures';
import '../../styles/maps.css';

/** Longest side in pixels, as large as a tile */
const EDGE = 512;

export default function MapPreview({ scene }: { scene: MapScene }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const veil = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const [surface, over] = [canvas.current, veil.current];
    if (!surface || !over) return;
    const { size, parts, fog, start } = scene;
    const scale = EDGE / Math.max(size.width, size.height);
    const view = { x: 0, y: 0, scale, width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) };
    let layers: { part: (typeof parts)[number]; tiles: ReturnType<typeof openTilePictures> }[] = [];
    let closed = false;
    const close = () => {
      for (const { tiles } of layers) tiles.close();
    };
    const draw = () => {
      drawMap(surface, size, view, 1, layers.map(({ part, tiles }) => ({ sheet: part.sheet, x: part.x, y: part.y, get: tiles.get })), null);
      if (layers.every(({ part, tiles }) => coarsestTiles(part.sheet).every((tile) => !part.source.place(tile) || tiles.get(tile)))) close();
    };
    const load = async () => {
      if (fog) {
        const { openFogPainter } = await import('../../lib/maps/view/fogPaint');
        if (closed) return;
        const painter = openFogPainter(over, { as: 'player', size }, () => {
          painter.draw(view, 1);
        });
        painter.set(fog, start);
        painter.draw(view, 1);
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
  }, [scene]);
  return (
    <span className="realm-map-card__picture" aria-hidden="true">
      <canvas ref={canvas} />
      <canvas ref={veil} />
    </span>
  );
}
