/** Materials to choose from, as small pictures with their names (plan 20261224_plan_map_drawing.md, section 7). */
import { useId } from 'react';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapDrawing';
import { MATERIALS, type MaterialId } from '../../../lib/maps/drawing/materials';

interface SwatchesProps {
  lang: Locale;
  label: string;
  choices: readonly MaterialId[];
  value: string;
  onChange: (id: MaterialId) => void;
  /** Classes of the columns */
  columns?: string;
}

export default function Swatches({ lang, label, choices, value, onChange, columns = 'grid-cols-3' }: SwatchesProps) {
  const names = getTranslations(lang).mapDrawing.materials;
  const id = useId();
  return (
    <div>
      <p id={id} className="mb-2 text-sm font-semibold text-fg">
        {label}
      </p>
      <div className={`grid gap-2 ${columns}`} role="group" aria-labelledby={id}>
        {choices.map((choice) => (
          <button key={choice} type="button" className={choice === value ? 'realm-draw-swatch realm-chosen' : 'realm-draw-swatch'} aria-pressed={choice === value} onClick={() => onChange(choice)}>
            {/* All of them stand below each other in one picture */}
            <span className="realm-draw-swatch__cut">
              <span className="realm-draw-swatch__picture" style={{ backgroundPositionY: `${(MATERIALS.findIndex((material) => material.id === choice) / (MATERIALS.length - 1)) * 100}%` }} />
            </span>
            <span>{names[choice]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
