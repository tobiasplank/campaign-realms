/**
 * The preview of a map in "Present" (plan 07b): what everyone will see, drawn
 * from the same version that is shown (mapSheet.ts), and for a map with fog
 * whose view it is. Loaded late with the styles of open maps.
 */
import { useMemo, useRef } from 'react';
import Alert from '../base/Alert';
import SelectField from '../base/SelectField';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/presentation';
import { formatMessage } from '../../lib/ui/format';
import { useMapView } from '../maps/useMapView';
import type { MapVersion, PresentMap } from './loadMapRows';
import MapNames from './MapNames';
import styles from '../../styles/maps.late.css?url';
import '../../styles/table.css';

export { styles };

const NOTHING = () => undefined;

interface Props {
  map: PresentMap;
  /** Its `stageId`; the first when missing */
  chosen: string | undefined;
  lang: Locale;
  onChoose: (stageId: string) => void;
}

export default function MapChoice({ map, chosen, lang, onChoose }: Props) {
  const { present: p, map: t } = getTranslations(lang).presentation;
  const { versions } = map;
  const version = versions.find(({ stageId }) => stageId === chosen) ?? versions[0];
  if (!version) return <Alert tone="info">{t.nothingHint}</Alert>;
  return (
    <>
      {versions.length > 1 && <SelectField label={t.whose} value={version.stageId} options={versions.map(({ stageId, name }) => ({ value: stageId, label: name }))} onChange={onChoose} />}
      {!map.open && <Alert tone="info">{!map.fog ? p.notOpenHint : formatMessage(t.fogHint, { group: version.name })}</Alert>}
      <Preview key={version.stageId} version={version} title={map.title} lang={lang} />
    </>
  );
}

function Preview({ version, title, lang }: { version: MapVersion; title: string; lang: Locale }) {
  const t = getTranslations(lang).presentation.map;
  const [root, canvas, veil, layer] = [useRef<HTMLDivElement>(null), useRef<HTMLCanvasElement>(null), useRef<HTMLCanvasElement>(null), useRef<HTMLUListElement>(null)];
  const { scene, grid, places } = version.sheet;
  const layers = useMemo(() => ({ grid, over: null }), [grid]);
  const { controls, problem } = useMapView(scene, { root, canvas, veil, layer }, layers, NOTHING);
  return (
    <div className="realm-table-map" data-preview="">
      <div className="realm-table-map__place" style={{ '--map-ratio': scene.size.width / scene.size.height } as React.CSSProperties}>
        <MapNames screen={root} canvas={canvas} veil={veil} layer={layer} lang={lang} label={formatMessage(t.previewOf, { title })} size={scene.size} places={places} controls={controls} />
      </div>
      {problem && <Alert tone="warning">{t.previewFailed}</Alert>}
    </div>
  );
}
