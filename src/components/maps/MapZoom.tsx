/** Zoom bar of an open map and of the editor (plan 09, building plan 3). */
import Button from '../base/Button';
import Icon from '../base/Icon';
import ZoomBar from '../base/ZoomBar';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import { mapIcon } from '../../lib/icons/maps';
import type { MapControls } from './useCamera';

export default function MapZoom({ lang, controls, percent, onMeasure }: { lang: Locale; controls: MapControls; percent: number; onMeasure?: () => void }) {
  const { view, measure } = getTranslations(lang).maps;
  return (
    <ZoomBar labels={view} controls={controls} percent={percent} className="realm-map__zoom realm-map-panel">
      {onMeasure && (
        <Button variant="ghost" size="sm" aria-label={measure.start} title={measure.start} onClick={onMeasure}>
          <Icon name={mapIcon('ruler')} />
        </Button>
      )}
    </ZoomBar>
  );
}
