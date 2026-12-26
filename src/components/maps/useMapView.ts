/**
 * The view of a finished map (plan 09, building plan 3): the camera
 * (`useCamera`) moves it, its tiles are drawn on the canvas and the layer
 * with the names follows.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Point } from '../../lib/maps/grid';
import type { MapView } from '../../lib/maps/tiles';
import { besidePoint, toScreen } from '../../lib/maps/view/camera';
import { drawMap, neededTiles, type SheetPictures } from '../../lib/maps/view/draw';
import type { FogPainter, FogPicture, FogStroke } from '../../lib/maps/view/fogPaint';
import type { MapScene } from '../../lib/maps/view/scene';
import { openTilePictures, type TilePictures } from '../../lib/maps/view/tilePictures';
import { useCamera, type MapControls, type MapSurface, type MapTool } from './useCamera';

/** Open tiles kept, about 1 MB each */
const TILES_KEPT = { fine: 180, coarse: 80 } as const;
/** Between the window beside a place and the rim of the map or the name */
const WINDOW_RIM = 12;
const WINDOW_GAP = 16;

/** Fog a DM role sees over the map, and the tool that changes it */
export interface MapFogTool {
  fog: FogPicture;
  tool: RefObject<MapTool | null>;
  /** What is being drawn; read at every picture */
  stroke: RefObject<FogStroke | null>;
  /** Draws again; filled in here */
  redraw: RefObject<() => void>;
  /** The point of the map in the middle of the screen; filled in here */
  middle: RefObject<() => Point | null>;
}

interface Refs {
  root: RefObject<HTMLDivElement | null>;
  canvas: RefObject<HTMLCanvasElement | null>;
  /** Over it, for fog */
  veil: RefObject<HTMLCanvasElement | null>;
  /** Stands over the canvas; its variable `--scale` places what lies on the map */
  layer: RefObject<HTMLDivElement | null>;
}

/** Keeps the tiles of every part: a part that changes shows its old tiles until the new ones are there */
function openParts(options: Parameters<typeof openTilePictures>[1]) {
  const parts = new Map<string, { part: MapScene['parts'][number]; tiles: TilePictures; loading: boolean }>();
  return {
    parts,
    set: (scene: MapScene) => {
      for (const part of scene.parts) {
        const there = parts.get(part.id);
        if (there) {
          if (there.part.source !== part.source) there.tiles.change(part.source);
          there.part = part;
          continue;
        }
        const tiles = openTilePictures(part.source, {
          ...options,
          onLoading: (loading) => {
            const one = parts.get(part.id);
            if (one) one.loading = loading;
            options.onLoading?.([...parts.values()].some((other) => other.loading));
          },
        });
        parts.set(part.id, { part, tiles, loading: false });
      }
      for (const [id, { tiles }] of parts) {
        if (scene.parts.some((part) => part.id === id)) continue;
        tiles.close();
        parts.delete(id);
      }
    },
  };
}

export function useMapView(scene: MapScene, { root, canvas, veil, layer }: Refs, onMove: (view: MapView, zoomed: boolean) => void, tool?: MapFogTool): { controls: MapControls; percent: number; loading: boolean; problem: boolean } {
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState(false);
  const moving = useRef(onMove);
  moving.current = onMove;
  const shown = useRef(scene);
  const update = useRef<((scene: MapScene) => void) | null>(null);
  const fogged = useRef<((fog: FogPicture) => void) | null>(null);
  const drawnFog = useRef<FogPicture | null>(null);
  const drawing = useRef(tool);
  drawing.current = tool;

  const open = (request: () => void): MapSurface | null => {
    const [surface, over, names] = [canvas.current, veil.current, layer.current];
    if (!surface || !over || !names) return null;
    setProblem(false);
    setLoading(false);
    let closed = false;
    let watched: HTMLElement | null = null;
    const size = new ResizeObserver(request);
    const { parts, set } = openParts({ onChange: request, onLoading: setLoading, onProblem: () => setProblem(true), kept: window.matchMedia('(pointer: coarse)').matches ? TILES_KEPT.coarse : TILES_KEPT.fine });
    set(shown.current);
    let painter: FogPainter | null = null;
    /** Its own file: most maps have no fog. Until it is there nothing of the map shows either, so players never see a hard edge. */
    const paintFog = (fog: FogPicture) => {
      drawnFog.current = fog;
      void import('../../lib/maps/view/fogPaint').then(
        ({ openFogPainter }) => {
          if (closed || !drawnFog.current) return;
          painter ??= openFogPainter(over, { as: shown.current.fog ? 'player' : 'dm', size: shown.current.size }, request);
          painter.set(drawnFog.current, shown.current.start);
          request();
        },
        () => setProblem(true),
      );
    };
    fogged.current = paintFog;
    const fog = shown.current.fog ?? drawing.current?.fog;
    if (fog) paintFog(fog);
    update.current = (next) => {
      set(next);
      if (next.fog) paintFog(next.fog);
      request();
    };
    if (drawing.current) drawing.current.redraw.current = request;
    // Without these pictures the map stands on the page alone. What a group sees has no sheet: it would tell where the map ends.
    let sheet: SheetPictures | null = null;
    if (!shown.current.fog) {
      const [parchment, edge] = ['parchment', 'edge'].map((name) => Object.assign(new Image(), { src: `/maps/${name}.webp` }));
      void Promise.all([parchment.decode(), edge.decode()]).then(
        () => {
          if (closed) return;
          sheet = { parchment, edge };
          request();
        },
        () => console.error('[maps] Loading the parchment failed'),
      );
    }
    return {
      draw: ({ view, target, ratio, zoomed }) => {
        const layers = [...parts.values()];
        if (painter || !shown.current.fog) drawMap(surface, shown.current.size, view, ratio, layers.map(({ part, tiles }) => ({ sheet: part.sheet, x: part.x, y: part.y, get: tiles.get })), sheet);
        // While gliding, only what is needed at its end
        for (const { part, tiles } of layers) tiles.want(neededTiles(part.sheet, { ...target, x: target.x - part.x, y: target.y - part.y }, ratio));
        painter?.draw(view, ratio, drawing.current?.stroke.current);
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
        update.current = null;
        fogged.current = null;
        painter?.close();
        for (const { tiles } of parts.values()) tiles.close();
      },
    };
  };
  // Before the camera's own effects, which draw what stands here
  useEffect(() => {
    if (shown.current === scene) return;
    const same = shown.current.id === scene.id;
    shown.current = scene;
    if (same) update.current?.(scene);
  }, [scene]);
  const fog = tool?.fog;
  useEffect(() => {
    if (fog && fog !== drawnFog.current) fogged.current?.(fog);
  }, [fog]);
  const camera = useCamera(scene, root, open, tool?.tool);
  if (tool) tool.middle.current = () => camera.controls.pointAt();
  return { ...camera, loading, problem };
}
