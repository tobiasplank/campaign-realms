/** Zoom bar of an open map and of the editor (plan 09, building plan 3). */
import Button from '../base/Button';
import Icon from '../base/Icon';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import { formatMessage } from '../../lib/ui/format';
import type { MapControls } from './useCamera';

export default function MapZoom({ lang, controls, percent }: { lang: Locale; controls: MapControls; percent: number }) {
  const t = getTranslations(lang).maps.view;
  return (
    <div className="realm-map__zoom realm-map-panel" role="group" aria-label={t.zoom} data-map-panel="">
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
  );
}
