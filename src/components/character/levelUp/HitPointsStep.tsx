/**
 * Hit points of the new levels: the fixed value or a roll of the level's Hit
 * Die. A roll counts once made; it stands before the die begins to roll, the
 * movement only shows it. A press anywhere shows the end of it.
 */
import { useEffect, useState, type CSSProperties } from 'react';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/advancing';
import type { LevelUpHitPoints, LevelUpPlan } from '../../../lib/rules/srd521/advancement';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { deriveFromResolved } from '../../../lib/rules/srd521/derive';
import { averageHitDie, laterLevelDice, levelHitPoints } from '../../../lib/rules/srd521/hitPoints';
import { formatMessage } from '../../../lib/ui/format';
import { reducedMotion } from '../../../lib/ui/motion';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import HitPointBar from '../../play/HitPointBar';
import { useRollStream } from '../../play/RollStream';
import type { RulesLabels } from '../labels';
import { ChoiceHead, ChoiceList, ChoiceRow } from '../wizard/choice';
import { rollDie } from '../wizard/StepContent';
import { Splashes } from './LevelCoin';
import type { LevelInfo } from './plan';
import '../../../styles/level-up.css';

interface HitPointsStepProps {
  levels: readonly LevelInfo[];
  plan: LevelUpPlan;
  onChange: (plan: LevelUpPlan) => void;
  /** While the die is in the air nothing on the page may tell what it will show */
  onRolling: (rolling: boolean) => void;
  content: RulesContent;
  t: TranslationDictionary['levelUp']['hitPointsStep'];
  labels: RulesLabels;
}

/** The Hit Die of a new level */
const dieOf = (info: LevelInfo) => laterLevelDice(info.resolvedAfter)[info.level - 2] ?? 0;

export default function HitPointsStep({ levels, plan, onChange, onRolling, content, t, labels }: HitPointsStepProps) {
  /** The level whose hit points move right now */
  const [moving, setMoving] = useState<number | null>(null);
  /** The die in the air: the page still shows what stood before it */
  const [flies, setFlies] = useState(false);
  useEffect(() => {
    if (!flies) return;
    const timer = window.setTimeout(() => setFlies(false), FILL_MS.roll);
    return () => {
      window.clearTimeout(timer);
      onRolling(false);
    };
  }, [flies, onRolling]);
  const stream = useRollStream();
  useEffect(() => {
    if (moving === null) return;
    const stop = () => {
      setMoving(null);
      setFlies(false);
    };
    // Not the press that rolls: it is still on its way to the window
    const timer = window.setTimeout(() => window.addEventListener('click', stop));
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('click', stop);
    };
  }, [moving]);

  const set = (index: number, value: LevelUpHitPoints) => {
    const flying = value !== 'fixed' && !reducedMotion();
    // Together with the roll, or the page would draw its result once
    if (flying) onRolling(true);
    onChange({ ...plan, hitPoints: plan.hitPoints.map((entry, at) => (at === index ? value : entry)) });
    if (reducedMotion()) return;
    setMoving(index);
    setFlies(flying);
  };
  const roll = (info: LevelInfo) => {
    const die = dieOf(info);
    const result = rollDie(die);
    set(info.index, result);
    stream?.({ occasion: { kind: 'hit-points', level: info.level }, formula: `1d${die}`, dice: [result] });
  };

  const constitution = (info: LevelInfo) => deriveFromResolved(info.resolvedAfter, content).abilities.con.modifier;
  const many = levels.length > 1;
  const first = levels[0];
  return (
    <div className="realm-level-step">
      <WizardStepHeader title={t.title} description={formatMessage(many ? t.textMany : t.text, { die: dieOf(first), modifier: labels.modifier(constitution(levels[levels.length - 1])) })} />
      {levels.map((info) => {
        const die = dieOf(info);
        const modifier = constitution(info);
        const value = plan.hitPoints[info.index] ?? null;
        const rolled = typeof value === 'number';
        const fixed = averageHitDie(die);
        const total = levelHitPoints(die, 'fixed', modifier);
        const title = many ? formatMessage(t.level, { level: info.level }) : t.title;
        return (
          <section key={info.level} className="space-y-4" aria-label={title} data-open-choice={value === null || undefined}>
            {many && <ChoiceHead title={title} />}
            <ChoiceList label={title} role="radio">
              <ChoiceRow
                role="radio"
                title={t.fixed}
                text={fixed + modifier < 1 ? t.leastText : formatMessage(t.fixedText, { value: fixed, modifier: labels.modifier(modifier), total })}
                checked={value === 'fixed'}
                disabled={rolled}
                onSelect={() => value !== 'fixed' && set(info.index, 'fixed')}
              />
              <ChoiceRow role="radio" title={formatMessage(t.roll, { die })} text={t.rollText} checked={rolled} onSelect={() => !rolled && roll(info)} />
            </ChoiceList>
            {value !== null && (
              <Result
                key={String(value)}
                value={value}
                die={die}
                modifier={modifier}
                before={deriveFromResolved(info.resolvedBefore, content).hitPoints.max}
                after={deriveFromResolved(info.resolvedAfter, content).hitPoints.max}
                playing={moving === info.index}
                flies={moving === info.index && flies}
                t={t}
                labels={labels}
              />
            )}
          </section>
        );
      })}
    </div>
  );
}

interface ResultProps extends Pick<HitPointsStepProps, 't' | 'labels'> {
  value: number | 'fixed';
  die: number;
  modifier: number;
  /** The maximum before and after this level */
  before: number;
  after: number;
  playing: boolean;
  /** Its die has not come to rest yet */
  flies: boolean;
}

/** What the die shows in flight: every side can come, the same way every time */
const flying = (die: number) => Array.from({ length: 8 }, (_, index) => ((index * 7 + 2) % die) + 1);

/** When the bar begins to fill: after a roll once its sum stands, and only then the page names the new maximum */
const FILL_MS = { roll: 2350, fixed: 150 };

function Result({ value, die, modifier, before, after, playing, flies, t, labels }: ResultProps) {
  const rolled = value !== 'fixed';
  const total = levelHitPoints(die, value, modifier);
  // Such as Dwarven Toughness, or a higher Constitution that also counts for the levels before
  const extra = after - before - total;
  const [begun, setBegun] = useState(!playing);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => setBegun(true), FILL_MS.fixed);
    return () => window.clearTimeout(timer);
  }, [playing]);
  const filled = begun && !flies;
  const [lead, tail] = t.bar.split('{value}');
  return (
    <div className="realm-level-result" data-play={playing ? 'on' : undefined} aria-live="polite">
      {rolled && (
        <>
          <div className="realm-level-die" data-sides={die} aria-hidden="true">
            {playing && (
              <span className="realm-level-die__flight">
                <span className="realm-level-die__body" />
                {flying(die).map((side, index) => (
                  <i key={index} style={{ '--at': index } as CSSProperties}>
                    {side}
                  </i>
                ))}
              </span>
            )}
            <b>{value}</b>
            <Splashes count={18} />
          </div>
          <p className="realm-level-result__sum">
            <span>{formatMessage(t.rolled, { value })}</span> <span>{labels.modifier(modifier).replace(/^./, '$& ')}</span> <strong>{value + modifier < 1 ? t.least : formatMessage(t.total, { total })}</strong>
          </p>
        </>
      )}
      {/* The sentence below says it; a press that shows the end fills the bar at once */}
      <div className="realm-level-result__bar" aria-hidden="true">
        <HitPointBar key={playing ? 'moves' : 'stands'} hp={filled || !playing ? after : before} max={after}>
          {lead}
          <i className="realm-count" data-counting={(playing && filled) || undefined} style={{ '--from': before, '--to': filled || !playing ? after : before } as CSSProperties} />
          {tail}
        </HitPointBar>
      </div>
      <p className={`realm-level-result__max${flies ? ' invisible' : ''}`}>
        {formatMessage(t.max, { before, after })} {extra > 0 && formatMessage(t.extra, { extra: labels.modifier(extra) })} {rolled && t.locked}
      </p>
    </div>
  );
}
