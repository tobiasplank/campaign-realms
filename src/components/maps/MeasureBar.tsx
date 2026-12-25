/** What the measured way comes to, and how it is counted (plan 09, phase 3) */
import Button from '../base/Button';
import SegmentedControl from '../base/SegmentedControl';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import { formatLength } from '../../lib/maps/drawing/measures';
import type { CellScale } from '../../lib/maps/measure';
import { formatMessage } from '../../lib/ui/format';
import type { useMeasure } from './useMeasure';

/** A length with its cells, as far as both are known */
export function measured(lang: Locale, cells: number, cell: CellScale | null): string {
  const t = getTranslations(lang).maps.measure;
  const count = formatMessage(cells === 1 ? t.oneCell : t.cells, { count: new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(cells) });
  return cell ? formatMessage(t.both, { length: formatLength(cells, cell, lang), cells: count }) : count;
}

interface MeasureBarProps {
  lang: Locale;
  cell: CellScale | null;
  /** The reader sees the grid, so a way can follow it */
  byGrid: boolean;
  measure: ReturnType<typeof useMeasure>;
}

export default function MeasureBar({ lang, cell, byGrid, measure }: MeasureBarProps) {
  const t = getTranslations(lang).maps.measure;
  const count = measure.points.length;
  return (
    <div className="realm-map__placing realm-map__measure realm-map-panel" data-map-panel="">
      <p className="min-w-0 flex-1 basis-40 px-2 text-sm text-fg" role="status">
        {count < 2 ? (count === 0 ? t.first : t.next) : <strong className="font-serif text-lg text-heading">{measured(lang, measure.cells, cell)}</strong>}
      </p>
      {byGrid && (
        <SegmentedControl
          label={t.way}
          value={measure.way}
          onChange={measure.setWay}
          options={[
            { value: 'grid', label: t.grid },
            { value: 'straight', label: t.straight },
          ]}
        />
      )}
      <span className="flex gap-1">
        <Button variant="ghost" size="sm" icon="undo" aria-label={t.back} title={t.back} disabled={count === 0} onClick={measure.back} />
        <Button variant="secondary" size="sm" onClick={measure.stop}>
          {t.stop}
        </Button>
      </span>
    </div>
  );
}
