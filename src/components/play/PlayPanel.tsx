/**
 * Play controls of the character page: hit points, death saves, Heroic
 * Inspiration, hit dice, rests, spell slots, class uses and the player's own
 * trackers. Works on a `CharacterPlayState` (src/lib/play/state.ts); the page
 * stores every change encrypted in the `state` section.
 */
import { useRef, useState, type CSSProperties, type FormEvent, type RefObject } from 'react';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import Toggle from '../base/Toggle';
import type { TranslationDictionary } from '../../i18n/en';
import {
  addTracker,
  applyDamage,
  applyDeathSave,
  currentHp,
  heal,
  isDead,
  isDying,
  isStable,
  longRest,
  PLAY_LIMITS,
  removeTracker,
  setDeathSaves,
  setSpentPact,
  setSpentSlots,
  setSpentUses,
  setTempHp,
  setTrackerUsed,
  shortRest,
  spendHitDie,
  spentHitDice,
  spentUses,
  TRACKER_RECHARGES,
  type CharacterPlayState,
  type PlayLimits,
  type TrackerRecharge,
} from '../../lib/play/state';
import type { CounterRecharge } from '../../lib/srd/schema';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import type { RulesLabels } from '../character/labels';
import { localDice, type Roller } from './useRoller';

type PlayLabels = TranslationDictionary['characters']['play'];

interface PlayPanelProps {
  state: CharacterPlayState;
  limits: PlayLimits;
  onChange: (next: CharacterPlayState) => void;
  roller: Roller;
  dictionary: TranslationDictionary;
  labels: RulesLabels;
  saving: boolean;
}

const PIP_LIMIT = 10;

/**
 * Available uses as octagon pips (filled = available). Clicking a filled pip
 * uses one, clicking an empty pip regains one. More than ten uses become a
 * stepper.
 */
function Uses({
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

/**
 * Hit points as a compact pill with a ring that shrinks clockwise and
 * blends from the accent to the danger color as `ratio` drops (CSS
 * `.realm-hp-ring`). Temporary hit points use the same pill in their own
 * color, with a full ring while any are left.
 */
function HitPointPill({ label, loss, shade, value, max, empty = false }: { label: string; loss: number; shade: number; value: number; max: number; empty?: boolean }) {
  return (
    <div className={empty ? 'realm-hp-ring realm-hp-ring--empty' : 'realm-hp-ring'} style={ringStyle(loss, shade)}>
      <span className="realm-hp-ring__face flex flex-col justify-center px-4 min-w-28">
        <span className="block text-2xs text-fg-muted">{label}</span>
        <span className="block font-mono text-2xl font-bold leading-tight" aria-live="polite">
          <span className="realm-hp-ring__value">{value}</span>
          <span className="text-sm text-fg-muted font-normal"> / {max}</span>
        </span>
      </span>
    </div>
  );
}

/** Ring variables: lost share of the ring and color blend, as 0..1 */
function ringStyle(loss: number, shade: number): CSSProperties {
  const percent = (value: number) => `${Math.round(Math.min(1, Math.max(0, value)) * 1000) / 10}%`;
  return { '--realm-hp-loss': percent(loss), '--realm-hp-shade': percent(shade) } as CSSProperties;
}

/**
 * Temporary hit points: the value is a number field inside the pill and
 * applies while typing. The ring is the share of the highest value since
 * they last ran out. The color only fades from the accent to grey, never to
 * the danger color: temporary hit points often stay low for a long time.
 */
function TempHitPointPill({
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
  const [text, setText] = useState<string | null>(null);
  const [base, setBase] = useState({ tempHp: value, tempMax: max });
  const empty = value === 0;
  const loss = max > 0 ? 1 - value / max : 1;
  // While focused the value shows as a small number field with steppers
  const editing = text !== null;
  const step = (delta: number) => {
    const next = Math.min(PLAY_LIMITS.hitPoints, Math.max(0, value + delta));
    setText(String(next));
    onChange(next, base);
  };
  return (
    <label
      className={`realm-hp-ring realm-hp-ring--temp realm-hp-ring--input${empty ? ' realm-hp-ring--empty' : ''}${editing ? ' realm-hp-ring--editing' : ''}`}
      style={ringStyle(loss, loss)}
    >
      <span className="realm-hp-ring__face flex flex-col justify-center px-4 min-w-28">
        <span className="block text-2xs text-fg-muted">{label}</span>
        <span className="realm-hp-ring__field font-mono text-2xl font-bold leading-tight">
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={4}
            disabled={disabled}
            className="realm-hp-ring__input realm-hp-ring__value"
            value={text ?? String(value)}
            onFocus={(event) => {
              setBase({ tempHp: value, tempMax: max });
              setText(String(value));
              event.target.select();
            }}
            onChange={(event) => {
              const next = event.target.value.replace(/[^0-9]/g, '');
              setText(next);
              if (next !== '') onChange(Math.min(PLAY_LIMITS.hitPoints, Number(next)), base);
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
          {editing && (
            <span className="realm-hp-ring__steps">
              {/* mousedown keeps the focus in the field */}
              <button type="button" tabIndex={-1} aria-label={t.tempUp} onMouseDown={(event) => event.preventDefault()} onClick={() => step(1)}>
                <Icon name="chevron-up" />
              </button>
              <button type="button" tabIndex={-1} aria-label={t.tempDown} onMouseDown={(event) => event.preventDefault()} onClick={() => step(-1)}>
                <Icon name="chevron-down" />
              </button>
            </span>
          )}
        </span>
      </span>
    </label>
  );
}

/** Whole positive numbers with themed up and down buttons inside the field */
function AmountField({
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

/** Three death save marks: hearts for successes, skulls for failures */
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
          >
            <Icon name={kind === 'success' ? 'heart-pulse' : 'skull'} />
          </button>
        );
      })}
    </div>
  );
}

function rechargeLabel(recharge: CounterRecharge | TrackerRecharge, t: PlayLabels): string {
  if (recharge === 'short') return t.rechargeShort;
  if (recharge === 'short-one') return t.rechargeShortOne;
  if (recharge === 'long') return t.rechargeLong;
  return t.rechargeNone;
}

function TrackerForm({ onAdd, t }: { onAdd: (name: string, max: number, recharge: TrackerRecharge) => void; t: PlayLabels }) {
  const [name, setName] = useState('');
  const [max, setMax] = useState(1);
  const [recharge, setRecharge] = useState<TrackerRecharge>('long');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    onAdd(name, max, recharge);
    setName('');
    setMax(1);
  };
  return (
    <form className="grid gap-2 sm:grid-cols-[1fr_auto] items-end" onSubmit={submit}>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-fg">
        <span>{t.trackerName}</span>
        <input className="realm-input" value={name} maxLength={PLAY_LIMITS.trackerName} onChange={(event) => setName(event.target.value)} />
      </label>
      <NumberStepper
        value={max}
        min={1}
        max={PLAY_LIMITS.trackerMax}
        onChange={setMax}
        label={t.trackerMax}
        decreaseLabel={formatMessage(t.useOne, { name: t.trackerMax })}
        increaseLabel={formatMessage(t.regainOne, { name: t.trackerMax })}
      />
      <SelectField
        label={t.trackerRecharge}
        value={recharge}
        options={TRACKER_RECHARGES.map((value) => ({ value, label: rechargeLabel(value, t) }))}
        onChange={setRecharge}
      />
      <Button type="submit" size="sm" icon="plus" disabled={!name.trim()}>
        {t.addTracker}
      </Button>
    </form>
  );
}

export default function PlayPanel({ state, limits, onChange, roller, dictionary, labels, saving }: PlayPanelProps) {
  const t = dictionary.characters.play;
  const rolls = dictionary.characters.rolls;
  const [amount, setAmount] = useState('');
  const [critical, setCritical] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);
  const hp = currentHp(state, limits);
  const dying = isDying(state, limits);
  const dead = isDead(state);
  const stable = isStable(state);
  const value = Number.parseInt(amount, 10);
  const validAmount = Number.isInteger(value) && value > 0;
  const heading = 'font-serif font-bold text-heading';
  const hasSlots = limits.slots.some((count) => count > 0) || limits.pact !== null;

  const applyAmount = (kind: 'damage' | 'heal') => {
    if (!validAmount) return;
    if (kind === 'damage') onChange(applyDamage(state, limits, value, dying && critical));
    else onChange(heal(state, limits, value));
    setAmount('');
    setCritical(false);
  };

  const rollDeathSave = () => {
    const entry = roller.d20('death-save', t.deathSaveLabel, 0);
    // With advantage the kept die counts, which is the natural value
    const natural = entry.total;
    onChange(applyDeathSave(state, limits, natural));
  };

  const useHitDie = (die: number) => {
    const entry = roller.formula('hit-die', formatMessage(t.hitDieLabel, { die: localDice(`d${die}`, rolls) }), `1d${die}`);
    if (!entry) return;
    const result = spendHitDie(state, limits, die, entry.total);
    if (!result) return;
    onChange(result.state);
    showToast(formatMessage(t.healedBy, { amount: result.healed }));
  };

  const addOwnTracker = (name: string, max: number, recharge: TrackerRecharge) => {
    const id = `t-${Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
    onChange(addTracker(state, { id, name, max, recharge }));
  };

  return (
    <section className="p-5 rounded-xl border border-line bg-surface space-y-6" aria-labelledby="play-heading">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="play-heading" className={`${heading} text-lg`}>
          {t.hitPoints}
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          {saving && (
            <span className="flex items-center gap-1.5 text-2xs text-fg-muted">
              <Icon name="loader" className="animate-spin" />
              {t.saving}
            </span>
          )}
          <Button variant="secondary" size="sm" icon="hourglass" disabled={dead} onClick={() => {
            onChange(shortRest(state, limits));
            showToast(t.shortRestDone);
          }}>
            {t.shortRest}
          </Button>
          <ConfirmButton variant="secondary" size="sm" icon="bed" confirmLabel={t.longRestConfirm} disabled={dead} onConfirm={async () => {
            onChange(longRest(state, limits));
            showToast(t.longRestDone);
          }}>
            {t.longRest}
          </ConfirmButton>
        </div>
      </header>

      {/* Hit points: the pills match the height of the amount field with its buttons */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-stretch gap-3">
          <HitPointPill label={t.current} loss={limits.maxHp > 0 ? 1 - hp / limits.maxHp : 1} shade={limits.maxHp > 0 ? 1 - hp / limits.maxHp : 1} value={hp} max={limits.maxHp} />
          <TempHitPointPill label={t.tempHp} value={state.tempHp} max={state.tempMax} onChange={(value, base) => onChange(setTempHp(state, value, base))} disabled={dead} t={t} />
          <div className="inline-grid grid-cols-2 gap-2">
            <AmountField value={amount} onChange={setAmount} onEnter={() => applyAmount('damage')} inputRef={amountRef} t={t} />
            <Button variant="danger" size="sm" icon="swords" disabled={!validAmount || dead} onClick={() => applyAmount('damage')}>
              {t.damage}
            </Button>
            <Button variant="primary" size="sm" icon="heart" disabled={!validAmount || dead} onClick={() => applyAmount('heal')}>
              {t.heal}
            </Button>
          </div>
        </div>
        {dying && !dead && <Toggle checked={critical} onChange={setCritical} label={t.critical} size="sm" />}
      </div>

      {dying && (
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
            <Button variant="secondary" size="sm" icon="dices" disabled={dead || stable} onClick={rollDeathSave}>
              {t.rollDeathSave}
            </Button>
          </div>
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        {/* Hit dice and inspiration */}
        <div className="space-y-3">
          <h3 className={heading}>{t.hitDice}</h3>
          <ul className="space-y-2">
            {limits.hitDice.map((group) => {
              const left = group.count - spentHitDice(state, group.die);
              const die = localDice(`d${group.die}`, rolls);
              return (
                <li key={group.die} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-fg-secondary">{formatMessage(t.hitDiceLeft, { die, left, count: group.count })}</span>
                  <Button variant="ghost" size="sm" icon="dices" disabled={left === 0 || dead || hp >= limits.maxHp} onClick={() => useHitDie(group.die)}>
                    {formatMessage(t.spendHitDie, { die })}
                  </Button>
                </li>
              );
            })}
          </ul>
          <Toggle checked={state.inspiration} onChange={(checked) => onChange({ ...state, inspiration: checked })} label={t.inspiration} variant="gold" size="sm" />
        </div>

        {/* Spell slots */}
        {hasSlots && (
          <div className="space-y-3">
            <h3 className={heading}>{t.spellSlots}</h3>
            <ul className="space-y-2">
              {limits.slots.map((count, index) =>
                count > 0 ? (
                  <li key={index} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-fg-secondary">{formatMessage(t.slotLevel, { level: index + 1 })}</span>
                    <Uses
                      name={formatMessage(t.slotLevel, { level: index + 1 })}
                      count={count}
                      spent={state.spentSlots[index] ?? 0}
                      onSpent={(spent) => onChange(setSpentSlots(state, limits, index + 1, spent))}
                      t={t}
                    />
                  </li>
                ) : null,
              )}
              {limits.pact && (
                <li className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-fg-secondary">{formatMessage(t.pactSlots, { level: limits.pact.level })}</span>
                  <Uses
                    name={formatMessage(t.pactSlots, { level: limits.pact.level })}
                    count={limits.pact.count}
                    spent={state.spentPact}
                    onSpent={(spent) => onChange(setSpentPact(state, limits, spent))}
                    t={t}
                  />
                </li>
              )}
            </ul>
          </div>
        )}
      </div>

      {/* Class uses and own trackers */}
      <div className="space-y-3">
        <h3 className={heading}>{t.resources}</h3>
        <ul className="space-y-3">
          {limits.uses.map((use) => {
            const name = labels.text(use.name) || use.key;
            return (
              <li key={use.key} className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs">
                  <span className="text-fg font-semibold">{name}</span>
                  <span className="block text-2xs text-fg-muted">{rechargeLabel(use.recharge, t)}</span>
                </span>
                <Uses name={name} count={use.max} spent={spentUses(state, use.key)} onSpent={(spent) => onChange(setSpentUses(state, limits, use.key, spent))} t={t} />
              </li>
            );
          })}
          {state.trackers.map((tracker) => (
            <li key={tracker.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs">
                <span className="text-fg font-semibold">{tracker.name}</span>
                <span className="block text-2xs text-fg-muted">{rechargeLabel(tracker.recharge, t)}</span>
              </span>
              <span className="flex items-center gap-2">
                <Uses name={tracker.name} count={tracker.max} spent={tracker.used} onSpent={(spent) => onChange(setTrackerUsed(state, tracker.id, spent))} t={t} />
                <button
                  type="button"
                  className="realm-btn realm-btn--ghost realm-btn--sm"
                  aria-label={formatMessage(t.removeTracker, { name: tracker.name })}
                  onClick={() => onChange(removeTracker(state, tracker.id))}
                >
                  <Icon name="trash" />
                </button>
              </span>
            </li>
          ))}
        </ul>
        {state.trackers.length < PLAY_LIMITS.trackers && (
          <details className="rounded-lg border border-line-subtle px-3 py-2">
            <summary className="cursor-pointer text-xs font-semibold text-fg-secondary">{t.addTracker}</summary>
            <div className="pt-3">
              <TrackerForm onAdd={addOwnTracker} t={t} />
            </div>
          </details>
        )}
      </div>
    </section>
  );
}

/** Advantage switch for the next d20 roll, shown above the sheet */
export function RollModeSwitch({ roller, dictionary }: { roller: Roller; dictionary: TranslationDictionary }) {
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
      <span className="text-fg-faint">{t.rollHint}</span>
    </div>
  );
}
