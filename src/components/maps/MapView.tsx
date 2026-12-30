/**
 * A map with its places (plan 09, building plan 3 and 6): the picture on a
 * canvas, names as buttons above it, so that keyboard and screen readers reach
 * every place. Names lie on the map like ink: always at the same spot and as large
 * as the picture under them. They turn gold while someone points at the place or
 * its name, on focus, and while the place is open. The
 * window of the open place moves with the map; on phones it stands at the bottom.
 */
import { useCallback, useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Icon from '../base/Icon';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import type { Point } from '../../lib/maps/grid';
import type { MapGridSettings } from '../../lib/maps/map';
import { inkScale } from '../../lib/maps/view/names';
import type { MapScene } from '../../lib/maps/view/scene';
import { formatMessage } from '../../lib/ui/format';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import MapZoom from './MapZoom';
import type { MapControls } from './useCamera';
import { useMapView, type MapFogTool, type MapLayers } from './useMapView';
import { useWide } from '../../lib/ui/useWide';

export interface ShownPlace {
  /** Id of the mark */
  id: string;
  name: string;
  x: number;
  y: number;
  /** Players don't see it (DM roles) */
  hidden?: boolean;
}

interface MapViewProps {
  lang: Locale;
  title: string;
  /** The same map keeps its id; a new object only when something changed */
  scene: MapScene;
  /** Fog as DM roles see and change it; stays or stays away while the map is open */
  fog?: MapFogTool;
  /** Degrees the north is turned clockwise from the top */
  north: number;
  places: readonly ShownPlace[];
  /** Mark whose place is open */
  openPlace: string | null;
  /** Point of something else whose window is open, such as a figure */
  openPoint?: Point | null;
  onPlace: (id: string) => void;
  /** A click beside the places */
  onEmpty?: () => void;
  /** Window of the open place */
  window?: ReactNode;
  /** While a place is put on the map: gets the point someone chose */
  onPoint?: (point: Point) => void;
  /** What the keys do, when it isn't moving and opening */
  keysText?: string;
  grid?: MapGridSettings | null;
  /** Drawn over grid, picture and fog, below the names */
  over?: MapLayers['over'];
  /** What lies on the map and can be moved, such as the frame over printed cells */
  onMap?: (controls: MapControls) => ReactNode;
  /** Tells the zoom in percent, at the start and after every change */
  onZoom?: (percent: number) => void;
  /** Starts measuring; missing where nothing can be measured */
  onMeasure?: () => void;
  /** Bars over the map */
  children?: ReactNode;
}

/** Room for the window of a place, which opens beside it, with its gaps */
const WINDOW_WIDTH = 390;
/** Kept free above a place whose window stands at the bottom */
const TOP_ROOM = 80;
/** Between a name and the window below */
const NAME_GAP = 10;
/** Room for the name below a figure */
const FIGURE_NAME = 32;
/** From a place to its name, as in maps.late.css */
const NAME_TOP = 14;

/** Position on the map; the layer's scale turns it into pixels of the screen */
const placed = ({ x, y }: Point): CSSProperties => ({ transform: `translate(calc(${x}px * var(--scale)), calc(${y}px * var(--scale)))` });

export default function MapView({ lang, title, scene, fog, north, places, openPlace, openPoint = null, onPlace, onEmpty, window: placeWindow, onPoint, keysText, grid = null, over = null, onMap, onZoom, onMeasure, children }: MapViewProps) {
  const t = getTranslations(lang).maps.view;
  const wide = useWide();
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const veil = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const scale = useRef(1);

  const ink = inkScale(scene.size);
  /** How far the open place's name reaches, on screen; a quarter of the screen at most, so its window stays near the place */
  const openName = useCallback(() => {
    const [width, height] = [root.current?.clientWidth ?? 0, root.current?.clientHeight ?? 0];
    const figure = layer.current?.querySelector<HTMLElement>('.realm-figure[aria-expanded="true"]');
    const name = layer.current?.querySelector<HTMLElement>('.realm-map-place[aria-expanded="true"] .realm-map-name');
    const size = scale.current * ink;
    // A figure's name stands below it in its own size
    const reach = figure ? { half: Math.min(width / 4, Math.max(figure.offsetWidth, figure.querySelector<HTMLElement>('.realm-figure__name')?.offsetWidth ?? 0) / 2), height: Math.min(height / 4, figure.offsetHeight / 2 + FIGURE_NAME) } : { half: Math.min(width / 4, ((name?.offsetWidth ?? 0) / 2) * size), height: Math.min(height / 4, ((name?.offsetHeight ?? 0) + NAME_TOP) * size) };
    // The window beside an open place starts behind its name
    const beside = layer.current?.querySelector<HTMLElement>('.realm-map__beside');
    if (beside) beside.dataset.half = String(reach.half);
    return reach;
  }, [ink]);
  const layers = useMemo(() => ({ grid, over }), [grid, over]);
  const { controls, percent, loading, problem } = useMapView(
    scene,
    { root, canvas, veil, layer },
    layers,
    (camera, zoomed) => {
      scale.current = camera.scale;
      if (zoomed) openName();
    },
    fog,
  );

  useEffect(() => onZoom?.(percent), [onZoom, percent]);

  const slow = useDelayedFlag(loading);

  const open: Point | undefined = openPoint ?? places.find((place) => place.id === openPlace);
  const view = useRef(controls);
  view.current = controls;
  const [openX, openY] = [open?.x, open?.y];
  useEffect(() => {
    const box = root.current;
    if (!box || openX === undefined || openY === undefined) return;
    const point = { x: openX, y: openY };
    if (wide) {
      view.current.show(point, { right: WINDOW_WIDTH + openName().half });
      return;
    }
    const below = box.parentElement?.querySelector<HTMLElement>('.realm-map__below');
    if (!below) return;
    // It grows when its picture and numbers arrive; place and name stay above it
    const watch = new ResizeObserver(() => {
      const covers = Math.max(0, box.getBoundingClientRect().bottom - below.getBoundingClientRect().top);
      view.current.cover(covers);
      const bottom = covers + openName().height + NAME_GAP;
      // On a very small screen the name counts more than the picture above it
      view.current.show(point, { bottom, top: Math.min(TOP_ROOM, Math.max(0, box.clientHeight - bottom)) });
    });
    watch.observe(below);
    return () => {
      watch.disconnect();
      view.current.cover(0);
    };
  }, [openPlace, openX, openY, wide, openName]);

  const choose = (at?: { clientX: number; clientY: number }) => {
    const point = controls.pointAt(at);
    if (point) onPoint?.(point);
  };

  return (
    <div className="realm-map" data-placing={onPoint ? '' : undefined} data-tool={fog ? '' : undefined}>
      {/* First, so that the keyboard goes on from the way back to the places */}
      {children}
      {/* eslint-disable-next-line jsx-a11y-x/no-noninteractive-element-interactions -- the map itself is an application: Enter puts a place in its middle */}
      <div
        ref={root}
        className="realm-map__screen"
        role="application"
        aria-label={formatMessage(t.label, { title })}
        aria-describedby="realm-map-keys"
        // eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex -- the map itself is moved with the keys (role application)
        tabIndex={0}
        onClick={(event) => {
          if (onPoint) choose(event);
          else if (event.target === veil.current) onEmpty?.();
        }}
        onKeyDown={
          onPoint &&
          ((event) => {
            if (event.key !== 'Enter' || event.target !== event.currentTarget) return;
            event.preventDefault();
            choose();
          })
        }
      >
        <canvas ref={canvas} className="realm-map__canvas" aria-hidden="true" />
        <canvas ref={veil} className="realm-map__canvas" aria-hidden="true" />
        <div ref={layer} className="realm-map__layer" style={{ '--ink': ink } as CSSProperties}>
          {places.map((place) => (
            <button
              key={place.id}
              type="button"
              className="realm-map-place"
              style={placed(place)}
              data-mark={place.id}
              aria-expanded={openPlace === place.id}
              onClick={() => onPlace(place.id)}
              onFocus={(event) => event.currentTarget.matches(':focus-visible') && !open && controls.show(place)}
            >
              <span className="realm-map-name">
                {place.hidden && (
                  <>
                    <Icon name="eye-off" className="realm-map-name__hidden" />
                    <span className="sr-only">{t.hiddenPlace} </span>
                  </>
                )}
                {place.name}
              </span>
            </button>
          ))}
          {onMap?.(controls)}
          {wide && open && placeWindow && (
            <div className="realm-map__beside" style={placed(open)} data-x={open.x} data-y={open.y}>
              {placeWindow}
            </div>
          )}
        </div>
        {(onPoint || fog) && <Icon name="crosshair" className="realm-map__middle" />}
      </div>
      <p id="realm-map-keys" className="sr-only">
        {keysText ?? t.keys}
      </p>
      <div className="realm-map__notes">
        {problem && <Alert tone="warning">{t.partMissing}</Alert>}
        <div role="status">
          {slow && (
            <p className="realm-map__loading realm-map-panel">
              <Icon name="loader" className="animate-spin text-accent" />
              {t.loading}
            </p>
          )}
        </div>
      </div>
      {!wide && open && placeWindow && <div className="realm-map__below">{placeWindow}</div>}
      <img src="/maps/compass.webp" width="88" height="88" className="realm-map__compass" style={north === 0 ? undefined : { rotate: `${north}deg` }} alt={north === 0 ? t.compass : formatMessage(t.compassTurned, { degrees: Math.round(north) })} />
      <MapZoom lang={lang} controls={controls} percent={percent} onMeasure={onMeasure} />
    </div>
  );
}
