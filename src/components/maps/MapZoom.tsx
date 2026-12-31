/**
 * The corner of an open map and of the editor (plan 09, building plan 3;
 * redesign, stage 8): zooming and the whole map as painted patches below each
 * other, the compass in the same column, so that it never covers one of them.
 */
import type { ReactNode } from 'react';
import Icon from '../base/Icon';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import type { MapControls } from './useCamera';

export default function MapZoom({ lang, controls, children }: { lang: Locale; controls: MapControls; /** The compass */ children?: ReactNode }) {
  const { view: t } = getTranslations(lang).maps;
  return (
    <div className="realm-map-corner" role="group" aria-label={t.zoom} data-map-panel="">
      {children}
      <button type="button" aria-label={t.zoomIn} title={t.zoomIn} onClick={controls.zoomIn}>
        <Icon name="plus" />
      </button>
      <button type="button" aria-label={t.zoomOut} title={t.zoomOut} onClick={controls.zoomOut}>
        <Icon name="minus" />
      </button>
      <button type="button" aria-label={t.fit} title={t.fit} onClick={controls.fit}>
        <Icon name="maximize" />
      </button>
    </div>
  );
}
