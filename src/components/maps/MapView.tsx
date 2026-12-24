/**
 * A map with its places (plan 09, building plan 3): the picture on a canvas,
 * names as buttons above it, so that keyboard and screen readers reach every
 * place. Names stand in the light map script and turn gold while someone
 * points at the place or its name, on focus, and while the place is open.
 */
import { useCallback, useEffect, useRef, type CSSProperties } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import type { MapPicture } from '../../lib/maps/map';
import { haveRoom } from '../../lib/maps/view/names';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/maps.css';
import { useMapView } from './useMapView';

export interface ShownPlace {
  /** Id of the mark */
  id: string;
  name: string;
  x: number;
  y: number;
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
}

/** Position on the map; the layer's scale turns it into pixels of the screen */
const placed = ({ x, y }: ShownPlace): CSSProperties => ({ transform: `translate(calc(${x}px * var(--scale)), calc(${y}px * var(--scale)))` });

export default function MapView({ lang, title, picture, places, openPlace, onPlace }: MapViewProps) {
  const t = getTranslations(lang).maps.view;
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

  return (
    <div className="realm-map">
      {/* eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex -- the map itself is moved with the keys (role application) */}
      <div ref={root} className="realm-map__screen" role="application" aria-label={formatMessage(t.label, { title })} aria-describedby="realm-map-keys" tabIndex={0}>
        <canvas ref={canvas} className="realm-map__canvas" aria-hidden="true" />
        <div ref={layer} className="realm-map__layer">
          {places.map((place) => (
            <button
              key={place.id}
              type="button"
              className="realm-map-place"
              style={placed(place)}
              aria-expanded={openPlace === place.id}
              onClick={() => onPlace(place.id)}
              onFocus={(event) => event.currentTarget.matches(':focus-visible') && controls.show(place)}
            >
              <span className="realm-map-name" data-x={place.x} data-y={place.y}>
                {place.name}
              </span>
            </button>
          ))}
        </div>
      </div>
      <p id="realm-map-keys" className="sr-only">
        {t.keys}
      </p>
      {problem && (
        <div className="realm-map__problem">
          <Alert tone="warning">{t.partMissing}</Alert>
        </div>
      )}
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
