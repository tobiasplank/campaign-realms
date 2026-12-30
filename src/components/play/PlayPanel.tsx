/**
 * Play controls in the head of the character page: hit points as a brush
 * stroke beside the Armor Class (`armor`), damage, healing and both rests
 * (hit dice are spent in the short rest), death saves. Class uses
 * (`ClassResources`) live in the Actions tab of the sheet. Works on a
 * `CharacterPlayState` (src/lib/play/state.ts); the page stores every change
 * encrypted in the `state` section.
 */
import { InlineNumber } from './Vitals';
import HitPointBar from './HitPointBar';
import { characterPool, type HitPointChange } from '../../lib/play/hitPointPool';
import { useEffect, useState, type ReactNode } from 'react';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import Dialog from '../base/Dialog';
import StepSlider from '../base/StepSlider';
import type { RestKind } from '../../lib/srd/schema';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/supplies';
import {
  applyDeathSave,
  currentHp,
  isDead,
  isDying,
  isStable,
  longRestEndingDay,
  PLAY_LIMITS,
  setDeathSaves,
  setTempHp,
  shortRest,
  spendHitDice,
  spentHitDice,
  spentUses,
  type CharacterPlayState,
  type PlayLimits,
  setCurrentHp,
} from '../../lib/play/state';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import type { RulesLabels } from '../character/labels';
import type { Roller } from './useRoller';
import { localDice } from '../../lib/play/dice';
import { endDay } from '../../lib/play/sustenance';
import { useSrdPictures } from '../../lib/srd/useSrdPicture';
import { whenIdle } from '../../lib/ui/whenIdle';
import type { PlayLabels } from './playParts';
import '../../styles/play.css';
import '../../styles/sheet.css';

const CorrectDeath = later(() => import('./CorrectDeath'));
const HitPointDialog = later(() => import('./HitPointDialog'));

interface PlayPanelProps {
  state: CharacterPlayState;
  limits: PlayLimits;
  onChange: (next: CharacterPlayState) => void;
  roller: Roller;
  dictionary: TranslationDictionary;
  /** Names of item charges rolled back at the Long Rest */
  labels: RulesLabels;
  /** The Armor Class, beside the hit points */
  armor?: ReactNode;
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

/** Three death save marks as circles: a check for successes, a cross for failures */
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
    <div className="flex gap-1.5" role="group" aria-label={name}>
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
            {on && <Icon name={kind === 'success' ? 'check' : 'close'} />}
          </button>
        );
      })}
    </div>
  );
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
    <div className="space-y-4">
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
        <Button variant="primary" size="sm" onClick={finish}>
          {t.shortRestFinish}
        </Button>
      </div>
    </div>
  );
}

export default function PlayPanel({ state, limits, onChange, roller, dictionary, labels, armor, afterRest = (_rest, rested) => rested, onLongRest, onShortRest, correctsDeath = false, dayNeeds, creature }: PlayPanelProps) {
  const t = dictionary.characters.play;
  const [change, setChange] = useState<HitPointChange | null>(null);
  const [resting, setResting] = useState(false);
  const hp = currentHp(state, limits);
  const dying = isDying(state, limits);
  const dead = isDead(state);
  const stable = isStable(state);
  // What a death shows is there on every sheet: asking for it only then would tell the server ([SEC-1])
  useSrdPictures('death');
  useEffect(
    () =>
      whenIdle(() => {
        CorrectDeath.preload();
        HitPointDialog.preload();
      }),
    [],
  );

  const rollDeathSave = () => {
    const entry = roller.d20('death-save', t.deathSaveLabel, 0);
    if (!entry) return;
    // A natural 20 or 1 counts as such; Exhaustion can lower the rest below 10
    const value = entry.natural === 'critical' ? 20 : entry.natural === 'fumble' ? 1 : Math.min(19, Math.max(2, entry.total));
    onChange(applyDeathSave(state, limits, value));
  };

  const longRestButton = (
    <ConfirmButton variant="secondary" icon="moon-star" className="realm-sheet-deed" confirmLabel={t.longRestConfirm} disabled={dead} onConfirm={async () => {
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
  // The stroke says "31 of 44", the first number takes typing
  const [lead, rest] = formatMessage(t.hpOf, { value: '\n', max: limits.maxHp }).split('\n');
  return (
    <>
    <div className="space-y-4">
      <div className="space-y-1">
        <div className="flex items-center gap-4">
          <div className="min-w-0 flex-1">
            <HitPointBar
              hp={hp}
              max={limits.maxHp}
              temp={state.tempHp}
              tempValue={
                <>
                  <span aria-hidden="true">+</span>
                  <InlineNumber value={state.tempHp} limit={PLAY_LIMITS.hitPoints} onChange={(next) => onChange(setTempHp(state, next))} disabled={dead} label={t.tempHp} className="realm-hp-bar__input" />
                </>
              }
            >
              {lead}
              <InlineNumber value={hp} limit={limits.maxHp} onChange={(next) => onChange(setCurrentHp(state, limits, next))} disabled={dead} label={`${t.hitPoints}: ${t.current}`} className="realm-hp-bar__input" />
              {rest}
            </HitPointBar>
          </div>
          {armor}
        </div>
        {dying && !creature && !dead && <p className="text-xs text-fg-secondary">{t.downLine}</p>}
        {state.tempHp > 0 && (
          <p className="text-2xs text-fg-muted" aria-live="polite">
            {formatMessage(t.tempLine, { amount: state.tempHp })}
          </p>
        )}
      </div>

      {dead && <CorrectDeath state={state} limits={limits} onChange={onChange} corrects={correctsDeath} dictionary={dictionary} />}

      {dying && !creature && (
        <section className="realm-surface space-y-2 px-4 py-3" aria-label={t.deathSaves}>
          <h3 className="font-serif text-lg font-medium text-heading">{t.deathSaves}</h3>
          <div className="realm-list-rule">
          {(['successes', 'failures'] as const).map((kind) => (
            <div key={kind} className="flex min-h-13 items-center justify-between gap-3 text-sm">
              <span>
                {t[kind]} <span className="whitespace-nowrap text-2xs text-fg-secondary">{formatMessage(t.deathCount, { count: state.deathSaves[kind] })}</span>
              </span>
              <DeathMarks
                kind={kind === 'successes' ? 'success' : 'failure'}
                name={t[kind]}
                marked={state.deathSaves[kind]}
                onMarked={(marked) => onChange(kind === 'successes' ? setDeathSaves(state, marked, state.deathSaves.failures) : setDeathSaves(state, state.deathSaves.successes, marked))}
                t={t}
              />
            </div>
          ))}
          </div>
          {!roller.asks && !dead && !stable && (
            <Button variant="primary" className="mt-4 w-full" onClick={rollDeathSave}>
              {t.rollDeathSave}
            </Button>
          )}
          {!dead && !stable && <p className="text-center text-xs text-fg-secondary">{t.deathHint}</p>}
          {!dead && (
            <Button className="w-full" aria-haspopup="dialog" onClick={() => setChange('heal')}>
              {t.getHealed}
            </Button>
          )}
        </section>
      )}

      <div className="realm-surface realm-sheet-deeds">
        <Button icon="minus" className="realm-sheet-deed" disabled={dead} aria-haspopup="dialog" onClick={() => setChange('damage')}>
          {t.damage}
        </Button>
        <Button icon="plus" className="realm-sheet-deed" disabled={dead} aria-haspopup="dialog" onClick={() => setChange('heal')}>
          {t.heal}
        </Button>
        <Button icon="flame" className="realm-sheet-deed" disabled={dead} aria-haspopup={creature ? undefined : 'dialog'} onClick={() => {
          if (!creature) return setResting(true);
          creature.shortRest();
          showToast(t.shortRestDone);
        }}>
          {t.shortRest}
        </Button>
        {longRestButton}
      </div>
    </div>

      {change && !dead && <HitPointDialog
          kind={change}
          pool={characterPool(state, limits, onChange, creature !== undefined)}
          hitDice={limits.hitDice.map(({ die, count }) => ({ die, count, left: count - spentHitDice(state, die) }))}
          onClose={() => setChange(null)}
          dictionary={dictionary}
        />}
      <Dialog open={resting && !dead} title={t.shortRest} onClose={() => setResting(false)} closeLabel={dictionary.ui.close} size="sm">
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
      </Dialog>
    </>
  );
}
