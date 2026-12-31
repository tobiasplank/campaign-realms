/**
 * The screen of a map for the table (plan 07b): its canvas, the names over it
 * like ink, as on the page of a map (MapView.tsx), and the buttons that zoom.
 * The names are read out as a list; nothing opens from here.
 */
import type { CSSProperties, ReactNode, RefObject } from 'react';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import type { MapSize } from '../../lib/maps/tiles';
import { inkScale } from '../../lib/maps/view/names';
import type { ShownPlace } from '../../lib/presentation/mapPiece';
import MapZoom from '../maps/MapZoom';
import type { MapControls } from '../maps/useCamera';

interface Props {
  screen: RefObject<HTMLDivElement | null>;
  canvas: RefObject<HTMLCanvasElement | null>;
  /** Over it, for fog */
  veil?: RefObject<HTMLCanvasElement | null>;
  /** The names; whoever draws the map moves it (as in useMapView.ts) */
  layer: RefObject<HTMLUListElement | null>;
  lang: Locale;
  label: string;
  size: MapSize;
  /** In pixels of the map */
  places: readonly ShownPlace[];
  /** Null: nobody moves the map */
  controls: MapControls | null;
  children?: ReactNode;
}

export default function MapNames({ screen, canvas, veil, layer, lang, label, size, places, controls, children }: Props) {
  const t = getTranslations(lang).maps.view;
  return (
    <div className="realm-map" data-still={controls ? undefined : ''}>
      {/* eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex -- the map itself is moved with the keys (role application) */}
      <div ref={screen} className="realm-map__screen" {...(controls ? { role: 'application', tabIndex: 0 } : { role: 'group' })} aria-label={label}>
        <canvas ref={canvas} className="realm-map__canvas" aria-hidden="true" />
        {veil && <canvas ref={veil} className="realm-map__canvas" aria-hidden="true" />}
        <ul ref={layer} className="realm-map__layer" style={{ '--ink': inkScale(size) } as CSSProperties}>
          {places.map(({ x, y, name }, index) => (
            <li key={index} className="realm-map-place" style={{ transform: `translate(calc(${x}px * var(--scale)), calc(${y}px * var(--scale)))` }}>
              <span className="realm-map-name">{name}</span>
            </li>
          ))}
        </ul>
        {children}
      </div>
      {controls && (
        <>
          <p className="sr-only">{t.keys}</p>
          <MapZoom lang={lang} controls={controls} />
        </>
      )}
    </div>
  );
}
