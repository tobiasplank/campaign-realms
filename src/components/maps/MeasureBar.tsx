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
    <div className="realm-map-bar realm-map-panel" data-map-panel="">
      <p className="min-w-0 flex-1 basis-48 text-fg" role="status">
        {count < 2 ? (count === 0 ? t.first : t.next) : <strong className="font-serif text-xl font-medium text-heading">{measured(lang, measure.cells, cell)}</strong>}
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
      <span className="flex flex-wrap gap-x-4 max-sm:w-full max-sm:justify-between">
        <Button variant="ghost" icon="undo" disabled={count === 0} onClick={measure.back}>
          {t.back}
        </Button>
        <Button variant="ghost" icon="check" onClick={measure.stop}>
          {t.stop}
        </Button>
      </span>
    </div>
  );
}
