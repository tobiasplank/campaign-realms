/**
 * The windows of a rest (redesign, stage 6). A Short Rest first asks how many
 * Hit Dice to spend and names what comes back anyway; after either rest the
 * window shows what it brought: hit points, slots, uses, Hit Dice. After a
 * Short Rest more Hit Dice can follow one by one. What came back is the
 * difference of the play state before and after (`restGains`), so the window
 * knows no rules of its own.
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import type { RestAbout } from './RestQuestion';
import type { RulesLabels } from '../character/labels';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/rest';
import { localDice } from '../../lib/play/dice';
import { restGains, type RestGain } from '../../lib/play/restGains';
import { shortRest, spendHitDice, spentHitDice, type CharacterPlayState, type PlayLimits } from '../../lib/play/state';
import { formatMessage } from '../../lib/ui/format';
import AmountStepper from './AmountStepper';
import HitPointBar from './HitPointBar';
import type { Roller } from './useRoller';
import '../../styles/play.css';

/** Longer rows of dots would only be counted, not seen */
const DOTS_MAX = 6;

/** A rest that is over: the state it began with and what the day brought */
export interface RestDone {
  before: CharacterPlayState;
  /** A Long Rest ended a day with food and water: Exhaustion levels it brought and why */
  day?: { gained: number; notes: string };
}

interface RestDialogProps {
  state: CharacterPlayState;
  limits: PlayLimits;
  roller: Roller;
  /** The Long Rest just taken; without it the window begins with a Short Rest */
  long?: RestDone;
  /** The Short Rest with its Hit Dice is over */
  onRest: (next: CharacterPlayState) => void;
  /** Another Hit Die after it */
  onChange: (next: CharacterPlayState) => void;
  /** What the rules let change after this rest, and the way there */
  choices?: { about: RestAbout; open: () => void } | null;
  onClose: () => void;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
}

type Rolled = { die: number; value: number }[];

export default function RestDialog({ state, limits, roller, long, onRest, onChange, choices, onClose, labels, dictionary }: RestDialogProps) {
  const t = dictionary.rest;
  const p = dictionary.characters.play;
  const [short, setShort] = useState<RestDone | null>(null);
  const [rolled, setRolled] = useState<Rolled>([]);
  const done = long ?? short;

  /** Rolls Hit Dice of one size and heals by them */
  const spend = (from: CharacterPlayState, die: number, count: number): CharacterPlayState => {
    const entry = roller.formula('hit-die', formatMessage(p.hitDieLabel, { die: localDice(`d${die}`, dictionary.characters.rolls) }), `${count}d${die}`);
    const result = entry ? spendHitDice(from, limits, die, entry.dice) : null;
    if (!entry || !result) return from;
    setRolled((current) => [...current, ...entry.dice.map((value) => ({ die, value }))]);
    return result.state;
  };

  const finish = (counts: Readonly<Record<number, number>>) => {
    let next = state;
    for (const { die } of limits.hitDice) if ((counts[die] ?? 0) > 0) next = spend(next, die, counts[die]);
    setShort({ before: state });
    onRest(shortRest(next, limits));
  };

  return (
    <Dialog open unsaved={false} title={long ? t.longDone : short ? t.shortDone : p.shortRest} onClose={onClose} closeLabel={dictionary.ui.close} size="sm">
      {done ? (
        <RestOver
          done={done}
          state={state}
          limits={limits}
          rolled={rolled}
          another={long || roller.asks ? undefined : (die) => onChange(spend(state, die, 1))}
          choices={choices}
          onClose={onClose}
          labels={labels}
          dictionary={dictionary}
        />
      ) : (
        <ShortRest state={state} limits={limits} asks={roller.asks === true} onFinish={finish} labels={labels} dictionary={dictionary} />
      )}
    </Dialog>
  );
}

/** Before a Short Rest: Hit Dice to spend, and what comes back without them */
function ShortRest({ state, limits, asks, onFinish, labels, dictionary }: { state: CharacterPlayState; limits: PlayLimits; asks: boolean; onFinish: (counts: Record<number, number>) => void; labels: RulesLabels; dictionary: TranslationDictionary }) {
  const t = dictionary.rest;
  const rolls = dictionary.characters.rolls;
  const [counts, setCounts] = useState<Record<number, number | null>>({});
  const back = useMemo(() => restGains(state, shortRest(state, limits), limits), [state, limits]);
  // Asked rolls come back only to the owner: a DM role grants the rest, the player spends Hit Dice on their own sheet
  const groups = asks ? [] : limits.hitDice.map(({ die, count }) => ({ die, count, left: count - spentHitDice(state, die) })).filter(({ left }) => left > 0);
  const chosen = groups.map(({ die, left }) => ({ die, count: Math.min(left, counts[die] ?? 0) })).filter(({ count }) => count > 0);
  const dice = chosen.reduce((sum, { count }) => sum + count, 0);
  const bonus = dice * limits.conModifier;
  const formula = [localDice(chosen.map(({ die, count }) => `${count}d${die}`).join(' + '), rolls), bonus !== 0 && `${bonus > 0 ? '+' : '\u2212'} ${Math.abs(bonus)}`].filter(Boolean).join(' ');
  const finish = () => onFinish(Object.fromEntries(chosen.map(({ die, count }) => [die, count])));
  const [before, after] = formatMessage(t.heals, { formula: '\n' }).split('\n');
  const names = [...back.rows.map((row) => gainName(row, limits, labels, dictionary)), ...(back.tempHp > 0 ? [t.tempHp] : [])];
  const single = groups.length === 1 ? groups[0] : null;
  const leftLine = (group: { die: number; count: number; left: number }) => formatMessage(t.left, { left: group.left - Math.min(group.left, counts[group.die] ?? 0), count: group.count, die: localDice(`d${group.die}`, rolls) });

  return (
    <div className="space-y-4">
      <p className="text-sm text-fg-secondary">{asks ? t.askedHint : groups.length > 0 ? t.ask : t.noDice}</p>
      {single ? (
        <div className="space-y-2 text-center">
          <AmountStepper value={counts[single.die] ?? null} onChange={(value) => setCounts({ [single.die]: value })} onEnter={finish} min={0} max={single.left} label={t.dice} downLabel={t.fewer} upLabel={t.more} />
          <p className="text-xs text-fg-secondary" aria-live="polite">
            {leftLine(single)}
            {dice > 0 && (
              <>
                {' '}
                {before}
                <strong className="text-fg">{formula}</strong>
                {after}
              </>
            )}
          </p>
        </div>
      ) : (
        groups.length > 0 && (
          <ul className="realm-surface realm-list-rule px-4">
            {groups.map((group) => {
              const name = formatMessage(t.hitDice, { die: localDice(`d${group.die}`, rolls) });
              return (
                <li key={group.die} className="flex min-h-14 items-center justify-between gap-3 py-1">
                  <span>
                    <span className="block text-sm font-semibold">{name}</span>
                    <span className="block text-2xs text-fg-secondary">{leftLine(group)}</span>
                  </span>
                  <NumberStepper value={Math.min(group.left, counts[group.die] ?? 0)} min={0} max={group.left} onChange={(value) => setCounts((current) => ({ ...current, [group.die]: value }))} label={name} decreaseLabel={t.fewer} increaseLabel={t.more} />
                </li>
              );
            })}
          </ul>
        )
      )}
      <div className="realm-surface flex items-center gap-3 px-4 py-3">
        <Icon name="rotate-ccw" className="shrink-0 text-fg-muted" />
        <div className="min-w-0">
          <p className="text-sm font-semibold">{t.back}</p>
          <p className="text-xs text-fg-secondary">{names.length > 0 ? names.join(', ') : t.backDice}</p>
        </div>
      </div>
      <div className="flex flex-col items-center gap-2 pb-1">
        <Button variant="primary" className="w-full max-w-80" onClick={finish}>
          {dice > 0 ? t.roll : groups.length > 0 ? t.withoutDice : t.start}
        </Button>
        {dice > 0 && <Button onClick={() => onFinish({})}>{t.withoutDice}</Button>}
      </div>
    </div>
  );
}

const gainName = (row: RestGain, limits: PlayLimits, labels: RulesLabels, dictionary: TranslationDictionary): string => {
  const t = dictionary.rest;
  if (row.kind === 'slots') return formatMessage(t.slots, { level: row.level });
  if (row.kind === 'pact') return formatMessage(dictionary.characters.play.pactSlots, { level: row.level });
  if (row.kind === 'hit-dice') return formatMessage(t.hitDice, { die: localDice(`d${row.die}`, dictionary.characters.rolls) });
  const use = limits.uses.find(({ key }) => key === row.key);
  return (use && labels.text(use.name)) || row.key;
};

/** After a rest: what it brought */
function RestOver({
  done,
  state,
  limits,
  rolled,
  another,
  choices,
  onClose,
  labels,
  dictionary,
}: {
  done: RestDone;
  state: CharacterPlayState;
  limits: PlayLimits;
  rolled: Rolled;
  another?: (die: number) => void;
  choices: RestDialogProps['choices'];
  onClose: () => void;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
}) {
  const t = dictionary.rest;
  const rolls = dictionary.characters.rolls;
  const gains = restGains(done.before, state, limits);
  const hpGained = gains.hp.now - gains.hp.before;
  // The stroke begins where the rest began and fills up before the eyes of the player
  const [shown, setShown] = useState(gains.hp.before);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(gains.hp.now));
    return () => cancelAnimationFrame(frame);
  }, [gains.hp.now]);
  const left = limits.hitDice.flatMap(({ die, count }) => (another ? Array.from({ length: Math.max(0, count - spentHitDice(state, die)) }, () => die) : []));
  const sizes = gains.hp.now < limits.maxHp ? [...new Set(left)] : [];
  const healed = rolled.reduce((sum, { value }) => sum + Math.max(1, value + limits.conModifier), 0);
  const dieName = (die: number) => localDice(`d${die}`, rolls);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <HitPointBar hp={shown} max={limits.maxHp} temp={state.tempHp} tempValue={`+${state.tempHp}`}>
            {formatMessage(dictionary.characters.play.hpOf, { value: gains.hp.now, max: limits.maxHp })}
          </HitPointBar>
        </div>
        {hpGained > 0 && (
          <p className="realm-num text-2xl font-semibold text-success">
            <span aria-hidden="true">+{hpGained}</span>
            <span className="sr-only">{formatMessage(t.gainedHp, { amount: hpGained })}</span>
          </p>
        )}
      </div>
      {done.day && (done.day.gained > 0 ? <Alert tone="warning">{formatMessage(t.exhausted, { levels: done.day.gained, notes: done.day.notes })}</Alert> : <p className="text-sm text-fg-secondary">{t.newDay}</p>)}
      {rolled.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm text-fg-secondary" aria-live="polite">{formatMessage(t.healed, { amount: healed, left: left.length })}</p>
          <ul className="flex flex-wrap gap-2" aria-hidden="true">
            {rolled.map(({ value }, index) => (
              <li key={index} className="realm-rest-die realm-num" data-rolled>
                {value}
              </li>
            ))}
            {left.slice(0, Math.max(0, 8 - rolled.length)).map((die, index) => (
              <li key={`left-${index}`} className="realm-rest-die realm-num">
                {dieName(die)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {(gains.rows.length > 0 || gains.exhaustion || gains.tempHp > 0) && (
        <ul className="realm-surface realm-list-rule px-4">
          {gains.rows.map((row) => (
            <li key={`${row.kind}-${'level' in row ? row.level : 'key' in row ? row.key : row.die}`} className="flex min-h-12 items-center gap-3 py-1 text-sm">
              <span className="min-w-0 flex-1">{gainName(row, limits, labels, dictionary)}</span>
              <span className="sr-only">{formatMessage(t.gained, { left: row.left, max: row.max, gained: row.gained })}</span>
              <span className="flex items-center gap-3" aria-hidden="true">
                {row.max > DOTS_MAX ? (
                  <span className="realm-num font-semibold">{formatMessage(dictionary.characters.play.hpOf, { value: row.left, max: row.max })}</span>
                ) : (
                  <span className="flex">
                    {Array.from({ length: row.max }, (_, index) => (
                      <span key={index} className="realm-pip" data-filled={index < row.left || undefined} />
                    ))}
                  </span>
                )}
                <span className="realm-num min-w-7 text-right font-semibold text-success">+{row.gained}</span>
              </span>
            </li>
          ))}
          {gains.tempHp > 0 && (
            <li className="flex min-h-12 items-center justify-between gap-3 py-1 text-sm">
              <span>{t.tempHp}</span>
              <span className="realm-num font-semibold text-success">+{gains.tempHp}</span>
            </li>
          )}
          {gains.exhaustion && (
            <li className="flex min-h-12 items-center justify-between gap-3 py-1 text-sm">
              <span>{t.exhaustion}</span>
              <span className="font-semibold">{gains.exhaustion.now === 0 ? dictionary.characters.conditions.none : formatMessage(t.exhaustionLevel, { level: gains.exhaustion.now })}</span>
            </li>
          )}
        </ul>
      )}
      {hpGained <= 0 && rolled.length === 0 && gains.rows.length === 0 && !gains.exhaustion && gains.tempHp === 0 && <p className="text-sm text-fg-secondary">{t.nothing}</p>}
      {choices && <p className="text-sm text-fg-secondary">{t.mayChange[choices.about]}</p>}
      <div className="flex flex-col items-center gap-2 pb-1">
        {sizes.map((die, index) => (
          <Button key={die} variant={index === 0 && !choices ? 'primary' : 'ghost'} className={index === 0 && !choices ? 'w-full max-w-80' : undefined} onClick={() => another?.(die)}>
            {formatMessage(t.another, { die: dieName(die) })}
          </Button>
        ))}
        {choices && (
          <Button variant="primary" className="w-full max-w-80" onClick={choices.open}>
            {t[choices.about]}
          </Button>
        )}
        <Button variant={sizes.length > 0 || choices ? 'ghost' : 'primary'} className={sizes.length > 0 || choices ? undefined : 'w-full max-w-80'} onClick={onClose}>
          {sizes.length > 0 ? t.enough : t.close}
        </Button>
      </div>
    </div>
  );
}
