/**
 * Small play controls that the sheet, companions, NPCs, fights and maps share:
 * use pips, hit point pills, the amount field, class resources and the switch
 * for advantage. The panel in the head of a sheet is PlayPanel.tsx.
 */
import InfoDot from '../character/sheet/InfoDot';
import { useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import SegmentedControl from '../base/SegmentedControl';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/vocabulary';
import '../../i18n/parts/characters';
import '../../i18n/parts/sheetInfo';
import {
  PLAY_LIMITS,
  setSpentUses,
  spentHitDice,
  spentUses,
  spendUseForTempHp,
  type CharacterPlayState,
  type PlayLimits,
  type PlayResource,
} from '../../lib/play/state';
import type { CounterRecharge } from '../../lib/srd/schema';
import { localDice } from '../../lib/play/dice';
import { formatMessage } from '../../lib/ui/format';
import type { RulesLabels } from '../character/labels';
import type { RollConditions, Roller } from './useRoller';
import { countingConditions, exhaustionPenalty } from '../../lib/play/conditions';
import '../../styles/play.css';

export type PlayLabels = TranslationDictionary['characters']['play'];

const PIP_LIMIT = 10;

/**
 * Available uses as dots (filled = available). Clicking a filled pip
 * uses one, clicking an empty pip regains one. More than ten uses become a
 * stepper.
 */
export function Uses({
  name,
  count,
  spent,
  onSpent,
  t,
}: {
  name: string;
  count: number;
  spent: number;
  onSpent: (spent: number) => void;
  t: PlayLabels;
}) {
  const available = count - spent;
  if (count > PIP_LIMIT) {
    return (
      <NumberStepper
        value={available}
        min={0}
        max={count}
        onChange={(value) => onSpent(count - value)}
        label={name}
        decreaseLabel={formatMessage(t.useOne, { name })}
        increaseLabel={formatMessage(t.regainOne, { name })}
        format={(value) => `${value} / ${count}`}
      />
    );
  }
  return (
    <div className="flex flex-wrap" role="group" aria-label={name}>
      {Array.from({ length: count }, (_, index) => {
        const filled = index < available;
        return (
          <button
            key={index}
            type="button"
            className="realm-pip"
            aria-pressed={filled}
            aria-label={formatMessage(t.slotPip, { name, index: index + 1, count })}
            onClick={() => onSpent(filled ? spent + 1 : spent - 1)}
          />
        );
      })}
    </div>
  );
}

/** Editing of a hit point pill: the value turns into a number field with steppers */
export interface PillEdit {
  /** `base` is the value when editing started (temporary hit points compare with it) */
  onChange: (value: number, base: { value: number; max: number }) => void;
  disabled: boolean;
  /** Highest value the field accepts */
  limit: number;
  upLabel: string;
  downLabel: string;
}

/**
 * Hit points as a compact pill with a ring that shrinks clockwise and
 * blends from the accent to the danger color as `ratio` drops (CSS
 * `.realm-hp-ring`). With `edit` a click on the pill edits the value, which
 * applies while typing.
 */
export function HitPointPill({
  label,
  loss,
  shade,
  value,
  max,
  empty = false,
  edit,
  temp = false,
  ringMax,
}: {
  label: string;
  loss: number;
  shade: number;
  value: number;
  /** Shown as " / max"; null hides it (temporary hit points) */
  max: number | null;
  empty?: boolean;
  edit?: PillEdit;
  /** Temporary hit points: fades to grey instead of the danger color */
  temp?: boolean;
  /** 100% of the ring when it isn't `max` (temporary hit points); handed to `edit` as `base.max` */
  ringMax?: number;
}) {
  const baseMax = ringMax ?? max ?? 0;
  const [text, setText] = useState<string | null>(null);
  const [base, setBase] = useState({ value, max: baseMax });
  const editing = text !== null;
  const ring = ['realm-hp-ring', temp && 'realm-hp-ring--temp', empty && 'realm-hp-ring--empty', edit && 'realm-hp-ring--input', editing && 'realm-hp-ring--editing'].filter(Boolean).join(' ');
  const total = max !== null && <span className="text-sm text-fg-muted font-normal"> / {max}</span>;

  if (!edit) {
    return (
      <div className={ring} style={ringStyle(loss, shade)}>
        <span className="realm-hp-ring__face flex flex-col justify-center px-4 min-w-28">
          <span className="block text-2xs text-fg-muted">{label}</span>
          <span className="block font-mono text-2xl font-bold leading-tight" aria-live="polite">
            <span className="realm-hp-ring__value">{value}</span>
            {total}
          </span>
        </span>
      </div>
    );
  }

  const step = (delta: number) => {
    const next = Math.min(edit.limit, Math.max(0, value + delta));
    setText(String(next));
    edit.onChange(next, base);
  };
  return (
    // eslint-disable-next-line jsx-a11y-x/label-has-associated-control -- the label wraps the input and names it with the text span
    <label className={ring} style={ringStyle(loss, shade)}>
      <span className="realm-hp-ring__face flex flex-col justify-center px-4 min-w-28">
        <span className="block text-2xs text-fg-muted">{label}</span>
        <span className="realm-hp-ring__field font-mono text-2xl font-bold leading-tight">
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={4}
            disabled={edit.disabled}
            className="realm-hp-ring__input realm-hp-ring__value"
            // At rest as wide as its digits, so " / max" follows directly
            style={editing ? undefined : { width: `${Math.max(String(value).length, 1)}ch` }}
            value={text ?? String(value)}
            onFocus={(event) => {
              setBase({ value, max: baseMax });
              setText(String(value));
              event.target.select();
            }}
            onChange={(event) => {
              const next = event.target.value.replace(/[^0-9]/g, '');
              setText(next);
              if (next !== '') edit.onChange(Math.min(edit.limit, Number(next)), base);
            }}
            onBlur={() => setText(null)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
              else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                event.preventDefault();
                step(event.key === 'ArrowUp' ? 1 : -1);
              }
            }}
          />
          {editing ? (
            <span className="realm-hp-ring__steps">
              {/* mousedown keeps the focus in the field */}
              <button type="button" tabIndex={-1} aria-label={edit.upLabel} onMouseDown={(event) => event.preventDefault()} onClick={() => step(1)}>
                <Icon name="chevron-up" />
              </button>
              <button type="button" tabIndex={-1} aria-label={edit.downLabel} onMouseDown={(event) => event.preventDefault()} onClick={() => step(-1)}>
                <Icon name="chevron-down" />
              </button>
            </span>
          ) : (
            total
          )}
        </span>
      </span>
    </label>
  );
}

/** Ring variables: lost share of the ring and color blend, as 0..1 */
export function ringStyle(loss: number, shade: number): CSSProperties {
  const percent = (value: number) => `${Math.round(Math.min(1, Math.max(0, value)) * 1000) / 10}%`;
  return { '--realm-hp-loss': percent(loss), '--realm-hp-shade': percent(shade) } as CSSProperties;
}

/**
 * Temporary hit points: the editable pill. The ring is the share of the
 * highest value since they last ran out. The color only fades from the
 * accent to grey, never to the danger color: temporary hit points often
 * stay low for a long time.
 */
export function TempHitPointPill({
  label,
  value,
  max,
  onChange,
  disabled,
  t,
}: {
  label: string;
  value: number;
  max: number;
  /** `base` is the value when editing started */
  onChange: (value: number, base: { tempHp: number; tempMax: number }) => void;
  disabled: boolean;
  t: PlayLabels;
}) {
  const loss = max > 0 ? 1 - value / max : 1;
  return (
    <HitPointPill
      temp
      label={label}
      loss={loss}
      shade={loss}
      value={value}
      max={null}
      ringMax={max}
      empty={value === 0}
      edit={{
        onChange: (next, base) => onChange(next, { tempHp: base.value, tempMax: base.max }),
        disabled,
        limit: PLAY_LIMITS.hitPoints,
        upLabel: t.tempUp,
        downLabel: t.tempDown,
      }}
    />
  );
}

/** Whole positive numbers with themed up and down buttons inside the field */
export function AmountField({
  value,
  onChange,
  onEnter,
  inputRef,
  t,
}: {
  value: string;
  onChange: (value: string) => void;
  onEnter: () => void;
  inputRef: RefObject<HTMLInputElement | null>;
  t: PlayLabels;
}) {
  const current = Number.parseInt(value, 10);
  const step = (delta: number) => {
    const base = Number.isInteger(current) ? current : 0;
    const next = Math.min(PLAY_LIMITS.hitPoints, Math.max(1, base + delta));
    onChange(String(next));
    inputRef.current?.focus();
  };
  return (
    <div className="realm-amount col-span-2">
      <input
        ref={inputRef}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        maxLength={4}
        className="realm-input"
        placeholder={t.amount}
        aria-label={t.amount}
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/[^0-9]/g, ''))}
        onKeyDown={(event) => {
          if (event.key === 'Enter') onEnter();
          else if (event.key === 'ArrowUp') {
            event.preventDefault();
            step(1);
          } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            step(-1);
          }
        }}
      />
      <span className="realm-amount__steps">
        <button type="button" tabIndex={-1} className="realm-amount__step" aria-label={t.amountUp} onClick={() => step(1)}>
          <Icon name="chevron-up" />
        </button>
        <button type="button" tabIndex={-1} className="realm-amount__step" aria-label={t.amountDown} onClick={() => step(-1)}>
          <Icon name="chevron-down" />
        </button>
      </span>
    </div>
  );
}

export function rechargeLabel(recharge: CounterRecharge, t: PlayLabels): string {
  if (recharge === 'short') return t.rechargeShort;
  if (recharge === 'short-one') return t.rechargeShortOne;
  if (recharge === 'long') return t.rechargeLong;
  return t.rechargeNone;
}


/** Class uses with their recharge, as pips (Actions tab of the sheet) */
export function ClassResources({
  state,
  limits,
  onChange,
  dictionary,
  labels,
  visible,
  note,
  onDetails,
  hitDice = false,
}: {
  state: CharacterPlayState;
  limits: PlayLimits;
  onChange: (next: CharacterPlayState) => void;
  dictionary: TranslationDictionary;
  labels: RulesLabels;
  /** Which uses show (sheet search); all by default */
  visible?: (key: string) => boolean;
  /** Extra line under a use's name (matched search word) */
  note?: (key: string) => ReactNode;
  /** Opens a use's rules through a small "i" before the name */
  onDetails?: (use: PlayResource) => void;
  /** Hit dice below the uses: they are spent in the short rest, so here they only show */
  hitDice?: boolean;
}) {
  const t = dictionary.characters.play;
  const uses = visible ? limits.uses.filter((use) => visible(use.key)) : limits.uses;
  // Homebrew traits that give temporary hit points for a use (plan 20261215_plan_homebrew_mechanics_and_reserve.md, M3)
  const tempHpFor = (key: string) => limits.useTempHp?.find((entry) => entry.use === key)?.amount ?? 0;
  const dice = hitDice && uses.length === limits.uses.length ? limits.hitDice : [];
  if (uses.length + dice.length === 0) return null;
  return (
    <ul className="realm-surface realm-list-rule px-4">
      {uses.map((use) => {
        const name = labels.text(use.name) || use.key;
        return (
          <li key={use.key} className="realm-info-scope flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <span className="min-w-0 flex-1 text-sm leading-snug">
              <span className="inline-flex items-center text-fg">
                {onDetails && <InfoDot label={formatMessage(dictionary.sheetInfo.details, { name })} onClick={() => onDetails(use)} className="realm-info-dot--inline" />}
                {name}
              </span>
              {note?.(use.key)}
              <span className="block text-2xs text-fg-muted">{rechargeLabel(use.recharge, t)}</span>
            </span>
            {tempHpFor(use.key) > 0 && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                icon="heart"
                disabled={spendUseForTempHp(state, limits, use.key) === null}
                onClick={() => {
                  const next = spendUseForTempHp(state, limits, use.key);
                  if (next) onChange(next);
                }}
              >
                {formatMessage(t.spendUseForTempHp, { amount: tempHpFor(use.key) })}
              </Button>
            )}
            <Uses name={name} count={use.max} spent={spentUses(state, use.key)} onSpent={(spent) => onChange(setSpentUses(state, limits, use.key, spent))} t={t} />
          </li>
        );
      })}
      {dice.map((group) => {
        const name = formatMessage(t.hitDie, { die: localDice(`d${group.die}`, dictionary.characters.rolls) });
        const left = group.count - spentHitDice(state, group.die);
        return (
          <li key={group.die} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <span className="min-w-0 flex-1 text-sm leading-snug">
              {name}
              <span className="block text-2xs text-fg-muted">{t.hitDiceFor}</span>
            </span>
            {group.count > PIP_LIMIT ? (
              <span className="realm-num font-semibold">{formatMessage(t.hpOf, { value: left, max: group.count })}</span>
            ) : (
              <span className="flex flex-wrap" role="img" aria-label={formatMessage(t.hpOf, { value: left, max: group.count })}>
                {Array.from({ length: group.count }, (_, index) => (
                  <span key={index} className="realm-pip" data-filled={index < left || undefined} />
                ))}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Advantage switch for the next d20 roll, shown above the sheet */
/** `plain`: without the hint that values can be clicked, where there are none; `conditions`: names those that change the rolls by themselves */
export function RollModeSwitch({ roller, dictionary, plain = false, conditions, lang }: { roller: Roller; dictionary: TranslationDictionary; plain?: boolean; conditions?: RollConditions; lang?: string }) {
  const t = dictionary.characters.play;
  const counting = conditions ? countingConditions(conditions.active, conditions.exhaustion) : [];
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-fg-muted">
      <span>{t.rollMode}</span>
      <SegmentedControl
        label={t.rollMode}
        value={roller.mode}
        onChange={roller.setMode}
        options={[
          { value: 'normal', label: t.normal },
          { value: 'advantage', label: t.advantage },
          { value: 'disadvantage', label: t.disadvantage },
        ]}
      />
      {!plain && (
        <>
          <span className="pointer-coarse:hidden">{t.rollHint}</span>
          <span className="hidden pointer-coarse:inline">{t.rollHintTouch}</span>
        </>
      )}
      {counting.map(({ effect, conditions: named }) => (
        <p key={effect} className="flex basis-full items-center gap-1.5 text-warning">
          <Icon name="info" className="shrink-0" />
          {formatMessage(t.rollsCounting[effect], {
            conditions: new Intl.ListFormat(lang, { type: 'conjunction' }).format(named.map((condition) => dictionary.vocabulary.conditions[condition])),
            penalty: exhaustionPenalty(conditions?.exhaustion ?? 0),
          })}
        </p>
      ))}
    </div>
  );
}
