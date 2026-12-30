/** What a DM role sets for an open map (redesign, stage 8), each with its value: who sees it, title and folder, grid and scale, its drawing. Loaded when it is opened. */
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import { mapIcon } from '../../lib/icons/maps';
import { MapPanel, MapRow } from './MapPage';

interface ThisMapPanelProps {
  lang: Locale;
  title: string;
  folder: string;
  /** Null on a map with fog: there each group has a view of its own */
  seenBy: 'party' | 'selected' | 'gm' | null;
  /** Its scale, or that there is no grid */
  scale: string;
  busy: boolean;
  onAudience: () => void;
  onEdit: () => void;
  onGrid: () => void;
  /** Missing where the map was uploaded */
  onDraw?: () => void;
  onClose: () => void;
}

export default function ThisMapPanel({ lang, title, folder, seenBy, scale, busy, onAudience, onEdit, onGrid, onDraw, onClose }: ThisMapPanelProps) {
  const { open: t, seen, grid } = getTranslations(lang).maps;
  return (
    <MapPanel title={t.thisMap} closeLabel={t.close} onClose={onClose} id="map">
      <div className="realm-surface realm-list-rule px-4">
        {seenBy ? <MapRow icon={seenBy === 'gm' ? 'eye-off' : 'eye'} title={t.seenBy} line={seen[seenBy]} disabled={busy} onClick={onAudience} /> : <MapRow icon="fog" title={t.seenBy} line={seen.fog} />}
        <MapRow icon="pencil" title={t.edit} line={[title, folder].filter(Boolean).join(' · ')} disabled={busy} onClick={onEdit} />
        <MapRow icon={mapIcon('grid-lines')} title={grid.title} line={scale} disabled={busy} onClick={onGrid} />
        {onDraw && <MapRow icon={mapIcon('brush')} title={t.draw} disabled={busy} onClick={onDraw} />}
      </div>
    </MapPanel>
  );
}
