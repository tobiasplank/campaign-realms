/**
 * A map with its places (plan 09, building plan 3 and 6): the picture on a
 * canvas, names as buttons above it, so that keyboard and screen readers reach
 * every place. Names lie on the map like ink: always at the same spot and as large
 * as the picture under them. They turn gold while someone points at the place or
 * its name, on focus, and while the place is open. The
 * window of the open place moves with the map; on phones it stands at the bottom.
 */
import { useCallback, useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import type { Point } from '../../lib/maps/grid';
import type { MapPicture } from '../../lib/maps/map';
import { inkScale } from '../../lib/maps/view/names';
import { formatMessage } from '../../lib/ui/format';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import { useMapView } from './useMapView';
import { useWide } from './useWide';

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
  /** Must stay the same object while the same map is shown */
  picture: MapPicture;
  /** Degrees the north is turned clockwise from the top */
  north: number;
  places: readonly ShownPlace[];
  /** Mark whose place is open */
  openPlace: string | null;
  onPlace: (id: string) => void;
  /** A click beside the places */
  onEmpty?: () => void;
  /** Window of the open place */
  window?: ReactNode;
  /** While a place is put on the map: gets the point someone chose */
  onPoint?: (point: Point) => void;
  /** Bars over the map */
  children?: ReactNode;
}

/** Room for the window of a place, which opens beside it, with its gaps */
const WINDOW_WIDTH = 390;
/** Kept free above a place whose window stands at the bottom */
const TOP_ROOM = 80;
/** Between a name and the window below */
const NAME_GAP = 10;
/** From a place to its name, as in maps.late.css */
const NAME_TOP = 14;

/** Position on the map; the layer's scale turns it into pixels of the screen */
const placed = ({ x, y }: Point): CSSProperties => ({ transform: `translate(calc(${x}px * var(--scale)), calc(${y}px * var(--scale)))` });

export default function MapView({ lang, title, picture, north, places, openPlace, onPlace, onEmpty, window: placeWindow, onPoint, children }: MapViewProps) {
  const t = getTranslations(lang).maps.view;
  const wide = useWide();
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const scale = useRef(1);

  const ink = inkScale(picture);
  /** How far the open place's name reaches, on screen; a quarter of the screen at most, so its window stays near the place */
  const openName = useCallback(() => {
    const name = layer.current?.querySelector<HTMLElement>('[aria-expanded="true"] .realm-map-name');
    const [width, height] = [root.current?.clientWidth ?? 0, root.current?.clientHeight ?? 0];
    const size = scale.current * ink;
    const reach = { half: Math.min(width / 4, ((name?.offsetWidth ?? 0) / 2) * size), height: Math.min(height / 4, ((name?.offsetHeight ?? 0) + NAME_TOP) * size) };
    // The window beside an open place starts behind its name
    const beside = layer.current?.querySelector<HTMLElement>('.realm-map__beside');
    if (beside) beside.dataset.half = String(reach.half);
    return reach;
  }, [ink]);
  const { controls, percent, loading, problem } = useMapView(picture, { root, canvas, layer }, (camera, zoomed) => {
    scale.current = camera.scale;
    if (zoomed) openName();
  });

  const slow = useDelayedFlag(loading);

  const open = places.find((place) => place.id === openPlace);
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
    <div className="realm-map" data-placing={onPoint ? '' : undefined}>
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
          else if (event.target === canvas.current) onEmpty?.();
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
              onFocus={(event) => event.currentTarget.matches(':focus-visible') && openPlace === null && controls.show(place)}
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
          {wide && open && placeWindow && (
            <div className="realm-map__beside" style={placed(open)} data-x={open.x} data-y={open.y}>
              {placeWindow}
            </div>
          )}
        </div>
        {onPoint && <Icon name="crosshair" className="realm-map__middle" />}
      </div>
      <p id="realm-map-keys" className="sr-only">
        {t.keys}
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
      <div className="realm-map__zoom realm-map-panel" role="group" aria-label={t.zoom}>
        <Button variant="ghost" size="sm" aria-label={t.zoomOut} title={t.zoomOut} onClick={controls.zoomOut}>
          <Icon name="minus" />
        </Button>
        <span className="min-w-12 text-center text-sm font-semibold tabular-nums">{formatMessage(t.percent, { percent })}</span>
        <Button variant="ghost" size="sm" aria-label={t.zoomIn} title={t.zoomIn} onClick={controls.zoomIn}>
          <Icon name="plus" />
        </Button>
        <Button variant="ghost" size="sm" aria-label={t.fit} title={t.fit} onClick={controls.fit}>
          <Icon name="maximize" />
        </Button>
      </div>
    </div>
  );
}
