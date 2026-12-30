/**
 * Play controls in the header of the character page: hit points, death
 * saves and rests (hit dice are spent in the short rest), next to the core
 * values passed as `stats`. Class uses (`ClassResources`) live in the
 * Actions tab of the sheet. Heroic Inspiration is
 * the frame around the portrait (InspirationPortrait.tsx). Works on a
 * `CharacterPlayState` (src/lib/play/state.ts); the page stores every change
 * encrypted in the `state` section.
 */
import InfoDot from '../character/sheet/InfoDot';
import DetailDrawer from '../base/DetailDrawer';
import { StatFacts } from '../character/sheet/CoreStats';
import SegmentRing from './SegmentRing';
import { HitPointPotion, InlineNumber } from './Vitals';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import { later } from '../base/Later';
import Icon from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import SegmentedControl from '../base/SegmentedControl';
import SplitButton from '../base/SplitButton';
import StepSlider from '../base/StepSlider';
import Toggle from '../base/Toggle';
import type { RestKind } from '../../lib/srd/schema';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/supplies';
import {
  applyDamage,
  applyDeathSave,
  currentHp,
  heal,
  isDead,
  isDying,
  isStable,
  longRestEndingDay,
  PLAY_LIMITS,
  setDeathSaves,
  setSpentUses,
  setTempHp,
  shortRest,
  spendHitDice,
  spentHitDice,
  spentUses,
  spendUseForTempHp,
  type CharacterPlayState,
  type PlayLimits,
  type PlayResource,
  setCurrentHp,
} from '../../lib/play/state';
import type { CounterRecharge } from '../../lib/srd/schema';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import type { RulesLabels } from '../character/labels';
import type { Roller } from './useRoller';
import { localDice } from '../../lib/play/dice';
import { endDay } from '../../lib/play/sustenance';
import { useSrdPictures } from '../../lib/srd/useSrdPicture';
import { whenIdle } from '../../lib/ui/whenIdle';
import '../../styles/play.css';

const CorrectDeath = later(() => import('./CorrectDeath'));

export type PlayLabels = TranslationDictionary['characters']['play'];

interface PlayPanelProps {
  state: CharacterPlayState;
  limits: PlayLimits;
  onChange: (next: CharacterPlayState) => void;
  roller: Roller;
  dictionary: TranslationDictionary;
  /** Names of item charges rolled back at the Long Rest */
  labels: RulesLabels;
  /**
   * Core values around the hit points (CoreStats): gets the potion column and
   * the rest buttons to place between the shield and the capsules
   */
  stats?: (potion: ReactNode, rests: ReactNode) => ReactNode;
  /** `hero`: no own surface and heading, for the sheet head */
  variant?: 'panel' | 'hero';
  className?: string;
  /** What a finished rest leaves in the state besides its own effects (choices that stay open) */
  afterRest?: (rest: RestKind, state: CharacterPlayState) => CharacterPlayState;
  /** Called after a long rest (choices the rules let change then) */
  onLongRest?: () => void;
  /** Called after a short rest (Memorize Spell) */
  onShortRest?: () => void;
  /** The reader may correct a death (no Dungeon Master above them; S0, B1) */
  correctsDeath?: boolean;
  /** Food and water a day needs and the Constitution save bonus: the Long Rest ends the day (plan 20261220, 4.3) */
  dayNeeds?: { food: number; water: number; conSave: number };
  /** A stat block: its rests are its own, it has no hit dice and makes no death saves */
  creature?: { shortRest: () => void; longRest: () => void };
}

const PIP_LIMIT = 10;

/**
 * Available uses as octagon pips (filled = available). Clicking a filled pip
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
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={name}>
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

/** Three death save marks as diamonds: green for successes, red for failures */
function DeathMarks({
  kind,
  name,
  marked,
  onMarked,
  t,
}: {
  kind: 'success' | 'failure';
  name: string;
  marked: number;
  onMarked: (marked: number) => void;
  t: PlayLabels;
}) {
  return (
    <div className="flex gap-1" role="group" aria-label={name}>
      {[0, 1, 2].map((index) => {
        const on = index < marked;
        return (
          <button
            key={index}
            type="button"
            className={`realm-death-mark realm-death-mark--${kind}`}
            aria-pressed={on}
            aria-label={formatMessage(t.slotPip, { name, index: index + 1, count: 3 })}
            onClick={() => onMarked(on ? marked - 1 : marked + 1)}
          />
        );
      })}
    </div>
  );
}

export function rechargeLabel(recharge: CounterRecharge, t: PlayLabels): string {
  if (recharge === 'short') return t.rechargeShort;
  if (recharge === 'short-one') return t.rechargeShortOne;
  if (recharge === 'long') return t.rechargeLong;
  return t.rechargeNone;
}

/**
 * Short rest: one bar per hit die size, dragged to the right to choose how
 * many hit dice to spend. Hit dice spent earlier are locked at the left end
 * and only come back with a long rest. Finishing rolls the new dice, heals
 * and applies the short rest.
 */
function ShortRestPanel({
  state,
  limits,
  roller,
  onFinish,
  onCancel,
  dictionary,
}: {
  state: CharacterPlayState;
  limits: PlayLimits;
  roller: Roller;
  onFinish: (next: CharacterPlayState, healed: number) => void;
  onCancel: () => void;
  dictionary: TranslationDictionary;
}) {
  const t = dictionary.characters.play;
  const rolls = dictionary.characters.rolls;
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const total = (die: number) => Math.max(chosen[String(die)] ?? 0, spentHitDice(state, die));

  const finish = () => {
    let next = state;
    let healed = 0;
    // Asked rolls come back only to the owner: a DM role grants the rest, the player spends hit dice on their own sheet
    for (const group of roller.asks ? [] : limits.hitDice) {
      const count = total(group.die) - spentHitDice(next, group.die);
      if (count < 1) continue;
      const die = localDice(`d${group.die}`, rolls);
      const entry = roller.formula('hit-die', formatMessage(t.hitDieLabel, { die }), `${count}d${group.die}`);
      const result = entry ? spendHitDice(next, limits, group.die, entry.dice) : null;
      if (!result) continue;
      next = result.state;
      healed += result.healed;
    }
    onFinish(shortRest(next, limits), healed);
  };

  return (
    <div className="space-y-4 rounded-lg border border-line-accent bg-surface-sunken p-4">
      <p className="text-xs text-fg-muted">{roller.asks ? t.shortRestAskedHint : t.shortRestHint}</p>
      <ul className="space-y-4">
        {(roller.asks ? [] : limits.hitDice).map((group) => {
          const spent = spentHitDice(state, group.die);
          const value = total(group.die);
          const die = localDice(`d${group.die}`, rolls);
          const left = group.count - value;
          const status = [
            spent > 0 ? formatMessage(t.hitDiceSpent, { spent }) : null,
            value > spent ? formatMessage(t.hitDiceSpend, { count: value - spent }) : null,
            formatMessage(t.hitDiceLeft, { left, count: group.count }),
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <li key={group.die} className="space-y-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                <span className="font-semibold text-fg">{formatMessage(t.hitDiceBar, { die })}</span>
                <span className="text-fg-muted" aria-hidden="true">{status}</span>
              </div>
              <StepSlider
                value={value}
                min={spent}
                max={group.count}
                onChange={(next) => setChosen((current) => ({ ...current, [String(group.die)]: next }))}
                label={formatMessage(t.hitDiceBar, { die })}
                valueText={status}
              />
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          {t.shortRestCancel}
        </Button>
        <Button variant="primary" size="sm" icon="hourglass" onClick={finish}>
          {t.shortRestFinish}
        </Button>
      </div>
    </div>
  );
}

export default function PlayPanel({ state, limits, onChange, roller, dictionary, labels, stats, className, afterRest = (_rest, rested) => rested, onLongRest, onShortRest, correctsDeath = false, variant = 'panel', dayNeeds, creature }: PlayPanelProps) {
  const t = dictionary.characters.play;
  const [amount, setAmount] = useState('');
  const [critical, setCritical] = useState(false);
  const [resting, setResting] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);
  const hp = currentHp(state, limits);
  const dying = isDying(state, limits);
  const dead = isDead(state);
  const stable = isStable(state);
  const value = Number.parseInt(amount, 10);
  const validAmount = Number.isInteger(value) && value > 0;
  const heading = 'font-serif font-bold text-heading';
  const info = dictionary.characters.info;
  const [detail, setDetail] = useState<'hp' | null>(null);
  const closeDetail = useCallback(() => setDetail(null), []);
  // What a death shows is there on every sheet: asking for it only then would tell the server ([SEC-1])
  useSrdPictures('death');
  useEffect(() => whenIdle(CorrectDeath.preload), []);

  const applyAmount = (kind: 'damage' | 'heal' | 'temp') => {
    if (!validAmount) return;
    if (kind === 'damage') onChange(applyDamage(state, limits, value, dying && critical));
    else if (kind === 'heal') onChange(heal(state, limits, value));
    // Temporary hit points don't stack: the higher value stays
    else if (value > state.tempHp) onChange(setTempHp(state, value));
    else showToast(formatMessage(t.tempKept, { amount: state.tempHp }));
    setAmount('');
    setCritical(false);
  };

  const rollDeathSave = () => {
    const entry = roller.d20('death-save', t.deathSaveLabel, 0);
    if (!entry) return;
    // A natural 20 or 1 counts as such; Exhaustion can lower the rest below 10
    const value = entry.natural === 'critical' ? 20 : entry.natural === 'fumble' ? 1 : Math.min(19, Math.max(2, entry.total));
    onChange(applyDeathSave(state, limits, value));
  };

  const longRestButton = (
    <ConfirmButton variant="secondary" size="sm" icon="bed" confirmLabel={t.longRestConfirm} disabled={dead} onConfirm={async () => {
      if (creature) {
        creature.longRest();
        showToast(t.longRestDone);
        return;
      }
      // Item charges that come back by a roll ("1d6 + 1 daily at dawn") are rolled now; asked rolls
      // can't come back here, so then they all come back
      const regained: Record<string, number> = {};
      for (const use of roller.asks ? [] : limits.uses) {
        if (!use.regain || spentUses(state, use.key) === 0) continue;
        const entry = roller.formula('counter', formatMessage(t.chargesRegained, { item: labels.text(use.name) || use.key }), use.regain);
        if (entry) regained[use.key] = entry.total;
      }
      // The rest ends the day: a Constitution save when the day had some food but less than half (asked rolls count as passed)
      const n = dictionary.needs;
      let foodSave: number | undefined;
      if (dayNeeds && state.sustenance && !roller.asks && endDay(state.sustenance, dayNeeds).foodSave) foodSave = roller.d20('save', n.foodSave, dayNeeds.conSave)?.total;
      const { state: rested, day } = longRestEndingDay(state, limits, dayNeeds ?? null, regained, foodSave);
      onChange(afterRest('long', rested));
      setResting(false);
      if (!day) showToast(t.longRestDone);
      else if (day.gained === 0) showToast(n.restNewDay);
      else {
        const notes = [day.thirsty ? n.thirsty : null, day.hungry ? n.hungry : null, day.starving ? n.starving : null].filter(Boolean).join(' ');
        showToast(formatMessage(n.restExhausted, { levels: day.gained, notes }), 'warning');
      }
      onLongRest?.();
    }}>
      {t.longRest}
    </ConfirmButton>
  );
  const rests = (
    <div className="realm-vitals__rests">
      <Button variant="secondary" size="sm" icon="hourglass" disabled={dead} aria-expanded={creature ? undefined : resting} onClick={() => {
        if (!creature) return setResting((value) => !value);
        creature.shortRest();
        showToast(t.shortRestDone);
      }}>
        {t.shortRest}
      </Button>
      {longRestButton}
    </div>
  );

  // The potion, and next to it a stack as high as the flask: amount, damage, healing
  const potion = (
    <>
      <div className="realm-vitals__col">
        <div className="realm-info-host realm-info-host--corner flex">
          <InfoDot label={formatMessage(info.details, { name: t.hitPoints })} onClick={() => setDetail('hp')} />
          <HitPointPotion
            hp={hp}
            max={limits.maxHp}
            temp={state.tempHp}
            label={t.hitPoints}
            value={
              <InlineNumber
                value={hp}
                limit={limits.maxHp}
                onChange={(next) => onChange(setCurrentHp(state, limits, next))}
                disabled={dead}
                label={`${t.hitPoints}: ${t.current}`}
                className="realm-potion__input"
              />
            }
            tempValue={
              <>
                <span aria-hidden="true">+</span>
                <InlineNumber
                  value={state.tempHp}
                  limit={PLAY_LIMITS.hitPoints}
                  onChange={(next) => onChange(setTempHp(state, next))}
                  disabled={dead}
                  label={t.tempHp}
                  className="realm-potion__input"
                />
              </>
            }
          />
        </div>
        <span className="realm-vitals__caption">{t.hitPoints}</span>
      </div>
      <div className="realm-vitals__stack">
        <AmountField value={amount} onChange={setAmount} onEnter={() => applyAmount('damage')} inputRef={amountRef} t={t} />
        <Button variant="danger" size="sm" icon="swords" className="justify-center" disabled={!validAmount || dead} onClick={() => applyAmount('damage')}>
          {t.damage}
        </Button>
        {/* Heal, with the amount as temporary hit points in the arrow menu */}
        <SplitButton
          icon="heart"
          disabled={!validAmount || dead}
          onClick={() => applyAmount('heal')}
          menuLabel={t.healOptions}
          items={[{ id: 'temp', label: t.asTempHp, icon: 'shield', onSelect: () => applyAmount('temp') }]}
        >
          {t.heal}
        </SplitButton>
      </div>
    </>
  );

  const body = (
    <>
      {stats ? stats(potion, rests) : (
        <div className="realm-vitals">
          {potion}
          <div className="realm-vitals__col realm-vitals__col--capsules">{rests}</div>
        </div>
      )}
      {state.tempHp > 0 && (
        <p className="sr-only" aria-live="polite">
          {t.tempHp}: {state.tempHp}
        </p>
      )}

      {resting && !dead && (
        <ShortRestPanel
          state={state}
          limits={limits}
          roller={roller}
          dictionary={dictionary}
          onCancel={() => setResting(false)}
          onFinish={(next, healed) => {
            onChange(afterRest('short', next));
            setResting(false);
            showToast(healed > 0 ? `${formatMessage(t.healedBy, { amount: healed })} ${t.shortRestDone}` : t.shortRestDone);
            onShortRest?.();
          }}
        />
      )}

      {dying && !dead && !creature && <Toggle checked={critical} onChange={setCritical} label={t.critical} size="sm" />}
      {dead && <CorrectDeath state={state} limits={limits} onChange={onChange} corrects={correctsDeath} dictionary={dictionary} />}

      {dying && !creature && (
        <div className="space-y-2">
          <h3 className={heading}>{t.deathSaves}</h3>
          <div className="flex flex-wrap items-center gap-6">
            <div className="space-y-1">
              <p className="text-2xs text-fg-muted">{t.successes}</p>
              <DeathMarks
                kind="success"
                name={t.successes}
                marked={state.deathSaves.successes}
                onMarked={(marked) => onChange(setDeathSaves(state, marked, state.deathSaves.failures))}
                t={t}
              />
            </div>
            <div className="space-y-1">
              <p className="text-2xs text-fg-muted">{t.failures}</p>
              <DeathMarks
                kind="failure"
                name={t.failures}
                marked={state.deathSaves.failures}
                onMarked={(marked) => onChange(setDeathSaves(state, state.deathSaves.successes, marked))}
                t={t}
              />
            </div>
            {!roller.asks && (
              <Button variant="secondary" size="sm" icon="dices" disabled={dead || stable} onClick={rollDeathSave}>
                {t.rollDeathSave}
              </Button>
            )}
          </div>
        </div>
      )}
      <DetailDrawer open={detail !== null} title={t.hitPoints} onClose={closeDetail} closeLabel={dictionary.ui.close}>
        {detail === 'hp' && (
          <div className="space-y-3">
            <StatFacts
              rows={[
                [info.stats.current, String(hp)],
                [info.stats.maximum, String(limits.maxHp)],
                [t.tempHp, String(state.tempHp)],
                ...limits.hitDice.map((group): [string, string] => [`${info.stats.hitDice} (d${group.die})`, `${group.count - spentHitDice(state, group.die)} / ${group.count}`]),
              ]}
            />
            <p className="text-sm text-fg-secondary">{info.stats.hp}</p>
            <p className="text-sm text-fg-secondary">{info.stats.temp}</p>
          </div>
        )}
      </DetailDrawer>
    </>
  );
  if (variant === 'hero') return <div className={`space-y-4${className ? ` ${className}` : ''}`}>{body}</div>;
  return (
    <section className={`p-4 rounded-xl realm-surface border border-line space-y-4${className ? ` ${className}` : ''}`} aria-labelledby="play-heading">
      <h2 id="play-heading" className={`${heading} text-lg`}>
        {t.hitPoints}
      </h2>
      {body}
    </section>
  );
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
}) {
  const t = dictionary.characters.play;
  const uses = visible ? limits.uses.filter((use) => visible(use.key)) : limits.uses;
  // Homebrew traits that give temporary hit points for a use (plan 20261215_plan_homebrew_mechanics_and_reserve.md, M3)
  const tempHpFor = (key: string) => limits.useTempHp?.find((entry) => entry.use === key)?.amount ?? 0;
  if (uses.length === 0) return null;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {uses.map((use) => {
        const name = labels.text(use.name) || use.key;
        return (
          <li key={use.key} className="realm-tile realm-info-scope flex flex-wrap items-center gap-3 p-3">
            <span className="min-w-0 flex-1 text-xs">
              <span className="inline-flex items-center text-fg font-semibold">
                {onDetails && <InfoDot label={formatMessage(dictionary.characters.info.details, { name })} onClick={() => onDetails(use)} className="realm-info-dot--inline" />}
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
            <SegmentRing name={name} count={use.max} spent={spentUses(state, use.key)} onSpent={(spent) => onChange(setSpentUses(state, limits, use.key, spent))} t={t} />
          </li>
        );
      })}
    </ul>
  );
}

/** Advantage switch for the next d20 roll, shown above the sheet */
/** `plain`: without the hint that values can be clicked, where there are none */
export function RollModeSwitch({ roller, dictionary, plain = false }: { roller: Roller; dictionary: TranslationDictionary; plain?: boolean }) {
  const t = dictionary.characters.play;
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
      {!plain && <span className="text-fg-faint">{t.rollHint}</span>}
    </div>
  );
}
