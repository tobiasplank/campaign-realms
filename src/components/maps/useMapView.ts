/**
 * The view of a finished map (plan 09, building plan 3): the camera
 * (`useCamera`) moves it, its tiles are drawn on the canvas and the layer
 * with the names follows.
 */
import { useRef, useState, type RefObject } from 'react';
import type { MapPicture } from '../../lib/maps/map';
import type { MapView } from '../../lib/maps/tiles';
import { besidePoint, toScreen } from '../../lib/maps/view/camera';
import { drawMap, neededTiles, type SheetPictures } from '../../lib/maps/view/draw';
import { openTilePictures, type TilePictures } from '../../lib/maps/view/tilePictures';
import { useCamera, type MapControls, type MapSurface } from './useCamera';

/** Open tiles kept, about 1 MB each */
const TILES_KEPT = { fine: 180, coarse: 80 } as const;
/** Between the window beside a place and the rim of the map or the name */
const WINDOW_RIM = 12;
const WINDOW_GAP = 16;

interface Refs {
  root: RefObject<HTMLDivElement | null>;
  canvas: RefObject<HTMLCanvasElement | null>;
  /** Stands over the canvas; its variable `--scale` places what lies on the map */
  layer: RefObject<HTMLDivElement | null>;
}

export function useMapView(picture: MapPicture, { root, canvas, layer }: Refs, onMove: (view: MapView, zoomed: boolean) => void): { controls: MapControls; percent: number; loading: boolean; problem: boolean } {
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState(false);
  const moving = useRef(onMove);
  moving.current = onMove;

  const open = (request: () => void): MapSurface | null => {
    const [surface, names] = [canvas.current, layer.current];
    if (!surface || !names) return null;
    setProblem(false);
    setLoading(false);
    let closed = false;
    let watched: HTMLElement | null = null;
    const size = new ResizeObserver(request);
    const tiles: TilePictures = openTilePictures(picture, { onChange: request, onLoading: setLoading, onProblem: () => setProblem(true), kept: window.matchMedia('(pointer: coarse)').matches ? TILES_KEPT.coarse : TILES_KEPT.fine });
    // Without these pictures the map stands on the page alone
    let sheet: SheetPictures | null = null;
    const [parchment, edge] = ['parchment', 'edge'].map((name) => Object.assign(new Image(), { src: `/maps/${name}.webp` }));
    void Promise.all([parchment.decode(), edge.decode()]).then(
      () => {
        if (closed) return;
        sheet = { parchment, edge };
        request();
      },
      () => console.error('[maps] Loading the parchment failed'),
    );
    return {
      draw: ({ view, target, ratio, zoomed }) => {
        drawMap(surface, picture, view, ratio, tiles.get, sheet);
        // While gliding, only what is needed at its end
        tiles.want(neededTiles(picture, target, ratio));
        names.style.transform = `translate(${-view.x * view.scale}px, ${-view.y * view.scale}px)`;
        if (zoomed) names.style.setProperty('--scale', String(view.scale));
        moving.current(view, zoomed);
        const panel = names.querySelector<HTMLElement>('[data-half] > *');
        if (panel !== watched) {
          if (watched) size.unobserve(watched);
          // It grows when its picture and numbers arrive
          if (panel) size.observe(panel);
          watched = panel;
        }
        if (panel?.parentElement) {
          const { x, y, half } = panel.parentElement.dataset;
          const gap = Number(half ?? 0) + WINDOW_GAP;
          const { left, shift } = besidePoint(view, toScreen(view, { x: Number(x), y: Number(y) }), { width: panel.offsetWidth, height: panel.offsetHeight }, gap, WINDOW_RIM);
          panel.style.left = `${left ? -gap - panel.offsetWidth : gap}px`;
          panel.style.top = `${shift}px`;
        }
      },
      close: () => {
        closed = true;
        size.disconnect();
        tiles.close();
      },
    };
  };
  return { ...useCamera(picture, root, open), loading, problem };
}
