/**
 * Load and supplies of the inventory tab, as three painted strokes (redesign,
 * stage 6): the carried weight against the
 * carrying capacity, then food and water of the day against what the character
 * needs (SRD "Malnutrition", "Dehydration") with a mark at half, below which
 * the SRD consequences apply. The day ends with the Long Rest
 * (`longRestEndingDay`). Food and water are sliders: a click or drag sets the
 * value, arrow keys move it in steps (5 % of the need). Eating and drinking
 * something carried goes through "Use" and the portrait.
 */
import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/supplies';
import { formatMessage } from '../../../lib/ui/format';
import { formatMeasure, formatUnits } from '../../../lib/ui/units';
import '../../../styles/sheet.css';

interface NeedsBarsProps {
  food: number;
  foodNeed: number;
  water: number;
  waterNeed: number;
  weight: number;
  capacity: number;
  fasting: number;
  /** Stat blocks keep no food and water: only the load shows */
  loadOnly?: boolean;
  dictionary: TranslationDictionary;
  lang: string;
  onSetFood?: (pounds: number) => void;
  onSetWater?: (gallons: number) => void;
}

export default function NeedsBars({ food, foodNeed, water, waterNeed, weight, capacity, fasting, loadOnly = false, dictionary, lang, onSetFood, onSetWater }: NeedsBarsProps) {
  const t = dictionary.needs;
  const over = weight > capacity;
  return (
    <div className="space-y-2">
      <FillSlider label={t.load} tone={over ? 'over' : 'load'} value={weight} max={capacity} text={(carried) => formatMessage(t.ofNeed, { amount: formatUnits(carried, 'pound', lang, 1), need: formatMeasure(capacity, 'pound', lang, 1) })} />
      {over && <p className="text-2xs text-danger">{t.overloaded}</p>}
      {!loadOnly && (
        <>
          <FillSlider
            label={t.foodToday}
            tone="food"
            half
            hint={t.setHint}
            value={food}
            max={foodNeed}
            text={(eaten) => formatMessage(t.ofNeed, { amount: formatUnits(eaten, 'pound', lang), need: formatMeasure(foodNeed, 'pound', lang) })}
            onSet={onSetFood}
          />
          <FillSlider
            label={t.waterToday}
            tone="water"
            half
            hint={t.setHint}
            value={water}
            max={waterNeed}
            text={(drunk) => formatMessage(t.ofNeed, { amount: formatUnits(drunk, 'gallon', lang), need: formatMeasure(waterNeed, 'gallon', lang) })}
            onSet={onSetWater}
          />
          {fasting > 0 && <p className="text-2xs text-warning">{formatMessage(t.fasting, { days: fasting })}</p>}
          {onSetFood && <p className="text-2xs text-fg-muted">{t.dayHint}</p>}
        </>
      )}
    </div>
  );
}

/** Steps of a settable bar: 5 % each */
const SECTIONS = 20;

/**
 * Slider behavior of a settable fill level: pointer drag or click in 5 % steps (saved when the
 * pointer is let go), arrow keys, Page keys, Home and End.
 */
function useFillSlider(value: number, max: number, onSet?: (value: number) => void) {
  const [draft, setDraft] = useState<number | null>(null);
  const shownValue = draft ?? value;
  const percent = max > 0 ? Math.min(100, (shownValue / max) * 100) : 0;
  const step = max / SECTIONS;
  const snap = (next: number) => Math.max(0, Math.min(max, Math.round(next / step) * step));
  const fromPointer = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return snap(((event.clientX - rect.left) / rect.width) * max);
  };
  const commit = (next: number) => {
    setDraft(null);
    if (onSet && Math.abs(next - value) > 1e-9) onSet(Math.round(next * 1000) / 1000);
  };
  const sliderProps = onSet
    ? {
        role: 'slider' as const,
        tabIndex: 0,
        'aria-orientation': 'horizontal' as const,
        onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          setDraft(fromPointer(event));
        },
        onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
          if (draft !== null) setDraft(fromPointer(event));
        },
        onPointerUp: (event: PointerEvent<HTMLDivElement>) => {
          if (draft !== null) commit(fromPointer(event));
        },
        onPointerCancel: () => setDraft(null),
        onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
          const moves: Record<string, number> = { ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step, PageUp: max / 4, PageDown: -max / 4 };
          if (event.key === 'Home') commit(0);
          else if (event.key === 'End') commit(max);
          else if (moves[event.key] !== undefined) commit(snap(value + moves[event.key]));
          else return;
          event.preventDefault();
        },
      }
    : { role: 'meter' as const };
  return { shownValue, percent, dragging: draft !== null, sliderProps };
}

interface FillSliderProps {
  label: string;
  value: number;
  max: number;
  text: (value: number) => string;
  onSet?: (value: number) => void;
  /** One color at every level; without it the stroke fades from full to empty */
  tone?: 'load' | 'over' | 'food' | 'water';
  /** A mark at half */
  half?: boolean;
  /** How to set it, on hover */
  hint?: string;
}

/**
 * A horizontal fill level: food and water of the day, and in the item details
 * water in a vessel, fuel in a lamp, load in a pack. With `onSet` it moves
 * in 5 % steps and shows a handle.
 */
export function FillSlider({ label, value, max, text, onSet, tone, half = false, hint }: FillSliderProps) {
  const { shownValue, percent, dragging, sliderProps } = useFillSlider(value, max, onSet);
  return (
    <div data-tone={tone}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-fg">{label}</span>
        <span className="font-semibold text-fg tabular-nums">{text(shownValue)}</span>
      </div>
      <div
        className="realm-fill-slider"
        data-settable={onSet ? true : undefined}
        data-dragging={dragging || undefined}
        style={{ '--need-level': percent } as CSSProperties}
        title={onSet && hint}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.round(shownValue * 100) / 100}
        aria-valuetext={text(shownValue)}
        {...sliderProps}
      >
        <span className="realm-fill-slider__track" />
        {half && <span className="realm-fill-slider__half" aria-hidden="true" />}
        {onSet && <span className="realm-fill-slider__thumb" style={{ left: `${percent}%` }} aria-hidden="true" />}
      </div>
    </div>
  );
}
