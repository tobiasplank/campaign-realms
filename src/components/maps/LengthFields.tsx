/** A real length as a DM types it, in the units they see (plan 09, phase 3); null as long as it is none */
import { useState } from 'react';
import NumberField from '../base/NumberField';
import SegmentedControl from '../base/SegmentedControl';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import { lengthFrom, typedLength, type CellScale } from '../../lib/maps/measure';
import { unitSystemFor } from '../../lib/ui/units';

export default function LengthFields({ lang, label, value, onChange }: { lang: Locale; label: string; value: CellScale | null; onChange: (value: CellScale | null) => void }) {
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
    </div>
  );
}
