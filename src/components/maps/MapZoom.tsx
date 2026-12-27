/** Zoom bar of an open map and of the editor (plan 09, building plan 3). */
import ZoomBar from '../base/ZoomBar';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import type { MapControls } from './useCamera';

export default function MapZoom({ lang, controls, percent }: { lang: Locale; controls: MapControls; percent: number }) {
  return <ZoomBar labels={getTranslations(lang).maps.view} controls={controls} percent={percent} className="realm-map__zoom realm-map-panel" />;
}
