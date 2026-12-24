/**
 * A map with its places (plan 09, building plan 3 and 6): the picture on a
 * canvas, names as buttons above it, so that keyboard and screen readers reach
 * every place. Names stand in the light map script and turn gold while someone
 * points at the place or its name, on focus, and while the place is open. The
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
import { haveRoom } from '../../lib/maps/view/names';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/maps.css';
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

/** Room for the window of a place, which opens beside it */
const WINDOW_ROOM = { right: 420, top: 250, bottom: 250 } as const;

/** Position on the map; the layer's scale turns it into pixels of the screen */
const placed = ({ x, y }: Point): CSSProperties => ({ transform: `translate(calc(${x}px * var(--scale)), calc(${y}px * var(--scale)))` });

export default function MapView({ lang, title, picture, places, openPlace, onPlace, onEmpty, window: placeWindow, onPoint, children }: MapViewProps) {
  const t = getTranslations(lang).maps.view;
  const wide = useWide();
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const scale = useRef(1);

  /** Names that would lie on others give way to a dot */
  const makeRoom = useCallback(() => {
    const labels = [...(layer.current?.querySelectorAll<HTMLElement>('.realm-map-name') ?? [])];
    const boxes = labels.map((label) => ({ x: Number(label.dataset.x) * scale.current, y: Number(label.dataset.y) * scale.current, width: label.offsetWidth, height: label.offsetHeight }));
    haveRoom(boxes).forEach((room, index) => labels[index].parentElement?.toggleAttribute('data-crowded', !room));
  }, []);
  const { controls, percent, problem } = useMapView(picture, { root, canvas, layer }, (now) => {
    scale.current = now;
    makeRoom();
  });
  useEffect(makeRoom, [places, makeRoom]);

  const open = places.find((place) => place.id === openPlace);
  const show = useRef(controls.show);
  show.current = controls.show;
  const [openX, openY] = [open?.x, open?.y];
  useEffect(() => {
    if (openX === undefined || openY === undefined) return;
    const height = root.current?.clientHeight ?? 0;
    // On a small screen the window can't have all the room it would like
    const room = wide ? { right: WINDOW_ROOM.right, top: Math.min(WINDOW_ROOM.top, height * 0.4), bottom: Math.min(WINDOW_ROOM.bottom, height * 0.4) } : { bottom: height * 0.62 };
    show.current({ x: openX, y: openY }, room);
  }, [openPlace, openX, openY, wide]);

  const choose = (at?: { clientX: number; clientY: number }) => {
    const point = controls.pointAt(at);
    if (point) onPoint?.(point);
  };

  return (
    <div className="realm-map" data-placing={onPoint ? '' : undefined}>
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
        <div ref={layer} className="realm-map__layer">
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
              <span className="realm-map-name" data-x={place.x} data-y={place.y}>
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
            <div className="realm-map__beside" style={placed(open)}>
              {placeWindow}
            </div>
          )}
        </div>
        {onPoint && <Icon name="crosshair" className="realm-map__middle" />}
      </div>
      <p id="realm-map-keys" className="sr-only">
        {t.keys}
      </p>
      {children}
      {problem && (
        <div className="realm-map__problem">
          <Alert tone="warning">{t.partMissing}</Alert>
        </div>
      )}
      {!wide && open && placeWindow && <div className="realm-map__below">{placeWindow}</div>}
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
