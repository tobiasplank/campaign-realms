/** The column of the tool "Roads" (plan 10): the list, one road, or a route. Loaded when it is opened. */
import type { Locale } from '../../../i18n';
import type { MapScale } from '../../../lib/maps/network/route';
import RoadList from './RoadList';
import RoadPanel from './RoadPanel';
import RoutePanel from './RoutePanel';
import type { Roads } from './useRoads';

interface RoadsSideProps {
  lang: Locale;
  roads: Roads;
  scale: MapScale | null;
  drawn: boolean;
  busy: boolean;
  onScale?: () => void;
  onClose: () => void;
}

export default function RoadsSide({ lang, roads, scale, drawn, busy, onScale, onClose }: RoadsSideProps) {
  const { mode } = roads;
  const id = mode?.kind === 'road' || mode?.kind === 'course' ? mode.id : null;
  const line = id === null ? undefined : roads.roads.lines.find((one) => one.id === id);
  return (
    // While a road is set point by point the column only shows where it leads back to
    <div inert={roads.busy}>
      {mode?.kind === 'plan' ? <RoutePanel lang={lang} roads={roads} scale={scale} onScale={onScale} onClose={onClose} /> : line && roads.canEdit ? <RoadPanel key={line.source ?? line.id} lang={lang} roads={roads} line={line} scale={scale} busy={busy} onClose={onClose} /> : <RoadList lang={lang} roads={roads} scale={scale} drawn={drawn} onClose={onClose} />}
    </div>
  );
}
