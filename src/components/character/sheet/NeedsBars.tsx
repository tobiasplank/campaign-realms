/**
 * Load and supplies of the inventory tab (phase F2): the carried weight
 * against the carrying capacity as a labelled bar, and food and water of the
 * day against what the character needs (SRD "Malnutrition", "Dehydration")
 * as a loaf and a water skin that fill from the bottom. "Eat" and "Drink"
 * open the consumables; "End day" applies the SRD consequences and starts
 * the meters over. Food and water are sliders: a click or drag sets
 * the value at that height, arrow keys move it in steps (5 % of the need;
 * food, a pint of water). On hover they split into 5 % sections with a
 * handle that is dragged from the bottom up.
 */
import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import Button from '../../base/Button';
import Icon, { type IconName } from '../../base/Icon';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import { formatMeasure, formatUnits } from '../../../lib/ui/units';

interface NeedsBarsProps {
  food: number;
  foodNeed: number;
  water: number;
  waterNeed: number;
  weight: number;
  capacity: number;
  fasting: number;
  dictionary: TranslationDictionary;
  lang: string;
  /** Absent where the sheet isn't played */
  onEndDay?: () => void;
  onSetFood?: (pounds: number) => void;
  onSetWater?: (gallons: number) => void;
  /** Opens the consumables to eat or drink something */
  onUse?: () => void;
}

export default function NeedsBars({ food, foodNeed, water, waterNeed, weight, capacity, fasting, dictionary, lang, onEndDay, onSetFood, onSetWater, onUse }: NeedsBarsProps) {
  const t = dictionary.characters.needs;
  const over = weight > capacity;
  const load = capacity > 0 ? Math.min(100, (weight / capacity) * 100) : 0;
  return (
    <div className="realm-needs">
      {/* Carried weight against the carrying capacity, as a labelled bar */}
      <div className="realm-carry" data-over={over || undefined}>
        <p className="realm-carry__head">
          <Icon name="weight" className="text-gold" />
          <span className="realm-num text-2xl font-bold text-heading">{formatUnits(weight, 'pound', lang)}</span>
          <span className="text-xs text-fg-muted">{formatMessage(t.ofCapacity, { capacity: formatMeasure(capacity, 'pound', lang) })}</span>
        </p>
        <div
          className="realm-carry__bar"
          role="meter"
          aria-label={t.weight}
          aria-valuemin={0}
          aria-valuemax={capacity}
          aria-valuenow={Math.round(weight * 100) / 100}
          aria-valuetext={formatMessage(t.weightText, { weight: formatMeasure(weight, 'pound', lang), capacity: formatMeasure(capacity, 'pound', lang) })}
        >
          <span className="realm-carry__fill" style={{ width: `${load}%` }} />
        </div>
        <div className="realm-carry__scale" aria-hidden="true">
          <span>0</span>
          <span className={over ? 'text-danger' : undefined}>{over ? t.overloaded : t.unburdened}</span>
          <span>{formatMeasure(capacity, 'pound', lang)}</span>
        </div>
      </div>
      <div className="realm-needs__row">
        <NeedBar
          shape="loaf"
          label={t.food}
          caption={t.foodToday}
          hint={t.setHint}
          icon="utensils"
          value={food}
          max={foodNeed}
          text={(eaten) => formatMessage(t.foodText, { eaten: formatMeasure(eaten, 'pound', lang), need: formatMeasure(foodNeed, 'pound', lang) })}
          state={(eaten) => needState(eaten, foodNeed)}
          onSet={onSetFood}
          shown={null}
        />
        <NeedBar
          shape="skin"
          label={t.water}
          caption={t.waterToday}
          hint={t.setHint}
          icon="droplet"
          value={water}
          max={waterNeed}
          text={(drunk) => formatMessage(t.waterText, { drunk: formatMeasure(drunk, 'gallon', lang), need: formatMeasure(waterNeed, 'gallon', lang) })}
          state={(drunk) => needState(drunk, waterNeed)}
          onSet={onSetWater}
          shown={null}
        />
        <div className="realm-needs__actions">
          {onUse && (
            <>
              <Button size="sm" variant="secondary" icon="utensils" onClick={onUse}>
                {t.eat}
              </Button>
              <Button size="sm" variant="secondary" icon="droplet" onClick={onUse}>
                {t.drink}
              </Button>
            </>
          )}
          {onEndDay && (
            <Button size="sm" variant="ghost" icon="moon" onClick={onEndDay} title={t.endDayHint}>
              {t.endDay}
            </Button>
          )}
        </div>
      </div>
      {fasting > 0 && <p className="text-2xs text-warning">{formatMessage(t.fasting, { days: fasting })}</p>}
    </div>
  );
}

type NeedState = 'empty' | 'low' | 'ok' | 'over';

/** Nothing yet, below half the need (SRD consequences) or enough */
const needState = (value: number, need: number): NeedState => (value <= 0 ? 'empty' : value < need / 2 ? 'low' : 'ok');

/** Sections a settable bar splits into on hover: 5 % each */
const SECTIONS = 20;

/**
 * Slider behavior shared by the food and water bars and the fill sliders in
 * the item details: pointer drag or click in 5 % steps (saved when the
 * pointer is let go), arrow keys, Page keys, Home and End.
 */
function useFillSlider(value: number, max: number, orientation: 'vertical' | 'horizontal', onSet?: (value: number) => void) {
  const [draft, setDraft] = useState<number | null>(null);
  const shownValue = draft ?? value;
  const percent = max > 0 ? Math.min(100, (shownValue / max) * 100) : 0;
  const step = max / SECTIONS;
  const snap = (next: number) => Math.max(0, Math.min(max, Math.round(next / step) * step));
  const fromPointer = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const share = orientation === 'vertical' ? (rect.bottom - event.clientY) / rect.height : (event.clientX - rect.left) / rect.width;
    return snap(share * max);
  };
  const commit = (next: number) => {
    setDraft(null);
    if (onSet && Math.abs(next - value) > 1e-9) onSet(Math.round(next * 1000) / 1000);
  };
  const sliderProps = onSet
    ? {
        role: 'slider' as const,
        tabIndex: 0,
        'aria-orientation': orientation,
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

/**
 * A horizontal fill level for the item details (water in a vessel, fuel in a
 * lamp, load in a pack). With `onSet` it works like the food and water bars:
 * on hover it splits into 5 % sections with a handle to drag.
 */
export function FillSlider({ label, value, max, text, onSet }: { label: string; value: number; max: number; text: (value: number) => string; onSet?: (value: number) => void }) {
  const { shownValue, percent, dragging, sliderProps } = useFillSlider(value, max, 'horizontal', onSet);
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-fg">{label}</span>
        <span className="text-fg-muted tabular-nums">{text(shownValue)}</span>
      </div>
      <div
        className="realm-fill-slider"
        data-settable={onSet ? true : undefined}
        data-dragging={dragging || undefined}
        style={{ '--need-level': percent } as CSSProperties}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.round(shownValue * 100) / 100}
        aria-valuetext={text(shownValue)}
        {...sliderProps}
      >
        <span className="realm-fill-slider__track">
          <span className="realm-fill-slider__fill" style={{ width: `${percent}%` }} />
          {onSet && <span className="realm-fill-slider__sections" aria-hidden="true" />}
        </span>
        {onSet && <span className="realm-fill-slider__thumb" style={{ left: `${percent}%` }} aria-hidden="true" />}
      </div>
    </div>
  );
}

/**
 * One bar. With `onSet` it is a vertical slider: on hover it shows its
 * sections and a handle; dragging the handle (or clicking) moves it from the
 * bottom up in 5 % steps, arrow keys too. The value is saved when the
 * pointer is let go.
 */
function NeedBar({
  label,
  hint,
  icon,
  value,
  max,
  text,
  state,
  onSet,
  shown,
  shape,
  caption,
}: {
  /** Drawn as a loaf of bread or a water skin that fills from the bottom */
  shape?: 'loaf' | 'skin';
  /** Line under the value ("Food today") */
  caption?: string;
  label: string;
  hint: string;
  icon: IconName;
  value: number;
  max: number;
  text: (value: number) => string;
  /** State for a value, so colors follow the handle while dragging */
  state: (value: number) => NeedState;
  onSet?: (value: number) => void;
  /** Text under the bar instead of the percentage */
  shown: string | null;
}) {
  const { shownValue, percent, dragging, sliderProps: slider } = useFillSlider(value, max, 'vertical', onSet);
  return (
    <div className={shape ? `realm-need realm-need--vessel realm-need--${shape}` : 'realm-need'} data-state={state(shownValue)} data-graded={onSet ? true : undefined} style={onSet ? ({ '--need-level': percent } as CSSProperties) : undefined} data-dragging={dragging || undefined} title={onSet ? `${text(shownValue)} · ${hint}` : text(shownValue)}>
      <div
        className="realm-need__rail"
        data-settable={onSet ? true : undefined}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.round(shownValue * 100) / 100}
        aria-valuetext={text(shownValue)}
        {...slider}
      >
        <span className="realm-need__track">
          <span className="realm-need__fill" style={{ height: `${percent}%` }} />
          {onSet && <span className="realm-need__sections" aria-hidden="true" />}
          {onSet && <span className="realm-need__half" aria-hidden="true" />}
        </span>
        {onSet && <span className="realm-need__thumb" style={{ bottom: `${percent}%` }} aria-hidden="true" />}
      </div>
      {!shape && <Icon name={icon} className="realm-need__icon" />}
      <span className="realm-need__value">{shown ?? `${Math.round(percent)} %`}</span>
      {caption && <span className="realm-need__caption">{caption}</span>}
    </div>
  );
}
