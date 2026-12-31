/** All roads the reader knows on this map, and the ways to draw one and to plan a route (plan 10) */
import Button from '../../base/Button';
import type { IconName } from '../../base/Icon';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapRoads';
import { mapIcon } from '../../../lib/icons/maps';
import { isWaterway, type RoadLine } from '../../../lib/maps/network/roads';
import type { MapScale } from '../../../lib/maps/network/route';
import { compareLabels } from '../../../lib/ui/collate';
import { MapPanel, MapRow } from '../MapPage';
import { milesText, roadMiles, roadName } from './roadTexts';
import type { Roads } from './useRoads';

interface RoadListProps {
  lang: Locale;
  roads: Roads;
  scale: MapScale | null;
  /** The map comes from a drawing */
  drawn: boolean;
  onClose: () => void;
}

export default function RoadList({ lang, roads: { roads, canEdit, setMode, mode }, scale, drawn, onClose }: RoadListProps) {
  const t = getTranslations(lang).mapRoads;
  const { lines, hidden } = roads;
  const picked = mode?.kind === 'list' ? mode.picked : null;
  const iconOf = ({ id, kind }: RoadLine): IconName => (hidden.has(id) ? 'eye-off' : isWaterway(kind) ? mapIcon('waves') : 'footprints');
  const lineOf = (line: RoadLine): string => {
    const miles = roadMiles(line, scale);
    return [t.kinds[line.kind], line.terrain && line.terrain !== 'grassland' && t.terrains[line.terrain], miles !== null && milesText(miles, lang), hidden.has(line.id) && t.dmOnly].filter(Boolean).join(', ');
  };
  // Those with a name first
  const sorted = [...lines].sort((a, b) => Number(!a.name) - Number(!b.name) || compareLabels(roadName(a, lang), roadName(b, lang), lang));
  return (
    <MapPanel title={t.title} closeLabel={t.close} onClose={onClose} id="roads">
      {lines.length > 0 && (
        <Button variant="primary" icon={mapIcon('route')} className="w-full" onClick={() => setMode({ kind: 'plan', picking: null })}>
          {t.plan}
        </Button>
      )}
      {canEdit && (
        <Button variant={lines.length > 0 ? 'ghost' : 'primary'} icon="plus" className="self-start justify-self-start" onClick={() => setMode({ kind: 'draw', line: 'road', secret: false, points: [] })}>
          {t.add}
        </Button>
      )}
      {lines.length === 0 && (
        <div className="space-y-2 text-fg-secondary">
          <p>{t.empty}</p>
          {canEdit && <p>{drawn ? t.emptyDrawn : t.emptyPicture}</p>}
        </div>
      )}
      {sorted.length > 0 && (
        <ul className="realm-surface realm-list-rule px-4">
          {sorted.map((line) => (
            <li key={line.id} className={line.id === picked ? 'realm-chosen' : undefined}>
              <MapRow icon={iconOf(line)} title={roadName(line, lang)} line={lineOf(line)} onClick={() => setMode(canEdit ? { kind: 'road', id: line.id } : { kind: 'list', picked: line.id === picked ? null : line.id })} />
            </li>
          ))}
        </ul>
      )}
    </MapPanel>
  );
}
