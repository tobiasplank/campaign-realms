/** What the next clicks on the map do while a road is drawn or bent, or a stop is chosen (plan 10) */
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import SegmentedControl from '../../base/SegmentedControl';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapRoads';
import { ROAD_KINDS, ROAD_LIMITS } from '../../../lib/maps/network/roads';
import { withoutPoint, type Roads } from './useRoads';

interface RoadBarProps {
  lang: Locale;
  roads: Roads;
  busy: boolean;
}

export default function RoadBar({ lang, roads, busy }: RoadBarProps) {
  const t = getTranslations(lang).mapRoads;
  const { mode, setMode, trip, change, back, finish } = roads;
  if (mode?.kind === 'plan' && mode.picking !== null && mode.picking !== 'own') {
    return (
      <div className="realm-map-bar realm-map-panel" data-map-panel="">
        <p className="min-w-0 flex-1 basis-48 text-fg" role="status">
          {mode.picking === 'from' ? t.route.pickFrom : mode.picking === 'to' ? t.route.pickTo : t.route.pickVia}
        </p>
        <Button variant="ghost" onClick={back}>
          {t.route.pickCancel}
        </Button>
      </div>
    );
  }
  const own = mode?.kind === 'plan' && mode.picking === 'own';
  if (!own && mode?.kind !== 'draw' && mode?.kind !== 'course') return null;
  const points = own ? trip.own : mode.kind === 'draw' ? mode.points : [];
  const done = () => (own ? setMode({ kind: 'plan', picking: null }) : void finish());
  const undo = () => (own ? change({ own: trip.own.slice(0, -1) }) : mode.kind === 'draw' && setMode({ ...mode, points: mode.points.slice(0, -1) }));
  const says = mode.kind === 'course' ? t.course.text : points.length >= ROAD_LIMITS.linePoints ? t.draw.most : points.length === 0 ? (own ? t.route.ownFirst : t.draw.first) : own ? t.route.ownNext : t.draw.next;
  return (
    <div className="realm-map-bar realm-map-panel" data-map-panel="">
      <p className="min-w-0 flex-1 basis-48 text-fg" role="status">
        {says}
        {mode.kind !== 'course' && points.length < 2 && <span className="block text-xs text-fg-secondary">{t.draw.snaps}</span>}
        {own && <span className="block text-xs text-fg-secondary">{t.route.ownHint}</span>}
      </p>
      {mode.kind === 'draw' && (
        <div className="flex flex-wrap items-end gap-x-5 gap-y-2">
          <SegmentedControl label={t.draw.kind} value={mode.line} onChange={(line) => setMode({ ...mode, line })} options={ROAD_KINDS.map((kind) => ({ value: kind, label: t.kinds[kind] }))} />
          <Checkbox label={t.draw.hidden} checked={mode.secret} onChange={(secret) => setMode({ ...mode, secret })} />
        </div>
      )}
      <span className="flex flex-wrap items-center gap-x-3 max-sm:w-full max-sm:justify-between">
        {mode.kind !== 'course' && (
          <Button variant="ghost" icon="undo" disabled={points.length === 0} onClick={undo}>
            {t.draw.undo}
          </Button>
        )}
        {mode.kind === 'course' && (
          <Button variant="ghost" icon="trash" disabled={mode.picked === null || mode.points.length <= 2} onClick={() => setMode(withoutPoint(mode))}>
            {t.course.remove}
          </Button>
        )}
        <Button variant="ghost" disabled={busy} onClick={back}>
          {t.draw.cancel}
        </Button>
        <Button variant="primary" busy={busy} disabled={mode.kind !== 'course' && points.length < 2} onClick={done}>
          {mode.kind === 'course' ? t.course.save : t.draw.done}
        </Button>
      </span>
    </div>
  );
}
