/** A real length as a DM types it, in the units they see (plan 09, phase 3); null as long as it is none */
import { useState } from 'react';
import NumberField from '../base/NumberField';
import SegmentedControl from '../base/SegmentedControl';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import { formatLength } from '../../lib/maps/drawing/measures';
import { CELL_MAX } from '../../lib/maps/map';
import { lengthFrom, typedLength, type CellScale } from '../../lib/maps/measure';
import { formatMessage } from '../../lib/ui/format';
import { unitSystemFor } from '../../lib/ui/units';

export default function LengthFields({ lang, label, value, required = false, onChange }: { lang: Locale; label: string; /** An empty field gets the hint too */ required?: boolean; value: CellScale | null; onChange: (value: CellScale | null) => void }) {
  const t = getTranslations(lang).maps.grid;
  const [{ typed, far }, setTyped] = useState<{ typed: number | null; far: boolean }>(() => (value ? typedLength(value, lang) : { typed: null, far: false }));
  const metric = unitSystemFor(lang) === 'metric';
  const set = (next: { typed: number | null; far: boolean }) => {
    setTyped(next);
    onChange(next.typed === null ? null : lengthFrom(next.typed, next.far, lang));
  };
  return (
    <div className="flex flex-wrap items-end gap-2">
      <NumberField className="w-24" label={label} value={typed} min={0} step={0.01} optional onChange={(length) => set({ typed: length, far })} />
      <SegmentedControl
        label={t.unit}
        value={far ? 'far' : 'near'}
        onChange={(unit) => set({ typed, far: unit === 'far' })}
        options={[
          { value: 'near', label: metric ? t.metres : t.feet },
          { value: 'far', label: metric ? t.kilometres : t.miles },
        ]}
      />
      {value === null && (required || typed !== null) && (
        <p className="w-full text-xs text-fg-muted" role="status">
          {formatMessage(t.lengthHint, { most: formatLength(1, { value: CELL_MAX, unit: far ? 'mi' : 'ft' }, lang) })}
        </p>
      )}
    </div>
  );
}
