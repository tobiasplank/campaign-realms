/**
 * When someone comes into the fight (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 6, house rule): the round, worked out from distance and Speed if wished,
 * and whether players know of it already. For a prepared encounter and for
 * the running fight.
 */
import { useState } from 'react';
import '../../i18n/parts/arrivals';
import type { TranslationDictionary } from '../../i18n/en';
import { roundsAway } from '../../lib/encounters/arrivals';
import type { Arrival } from '../../lib/encounters/latecomers';
import { ARRIVAL_ROUNDS } from '../../lib/encounters/prepared';
import { formatMessage } from '../../lib/ui/format';
import { formatMeasure } from '../../lib/ui/units';
import Button from '../base/Button';
import NumberStepper from '../base/NumberStepper';
import Toggle from '../base/Toggle';
import '../../styles/fight.css';

const DISTANCE = { min: 30, max: 3000, step: 30 } as const;
const SPEED = { min: 5, max: 300, step: 5 } as const;
/** Of whoever has no Speed here */
const COMMON_SPEED = 30;

interface ArrivalFieldsProps {
  dictionary: TranslationDictionary;
  lang: string;
  /** The round that runs; 1 before the fight */
  from: number;
  value: Arrival;
  onChange: (value: Arrival) => void;
  /** Players may not know of them yet */
  secret: boolean;
  /** In feet; null while it isn't known */
  speed: number | null;
}

export default function ArrivalFields({ dictionary, lang, from, value, onChange, secret, speed: known }: ArrivalFieldsProps) {
  const t = dictionary.arrivals;
  const [distance, setDistance] = useState<number | null>(null);
  const [ownSpeed, setSpeed] = useState<number | null>(null);
  const speed = ownSpeed ?? Math.max(SPEED.min, known ?? COMMON_SPEED);
  const feet = (amount: number) => formatMeasure(amount, 'foot', lang);
  const first = Math.max(ARRIVAL_ROUNDS.min, from + 1);
  const last = from + ARRIVAL_ROUNDS.max;
  const work = (away: number, pace: number) => {
    setDistance(away);
    const rounds = roundsAway(away, pace);
    if (rounds !== null) onChange({ ...value, round: Math.min(last, Math.max(first, from + rounds)) });
  };
  return (
    <div className="space-y-3">
      <div className="realm-fight-amount">
        <NumberStepper value={value.round} min={first} max={last} onChange={(round) => onChange({ ...value, round })} label={t.title} decreaseLabel={t.earlier} increaseLabel={t.later} typeable />
        {distance === null && (
          <Button onClick={() => work(DISTANCE.min * 4, speed)}>{t.fromDistance}</Button>
        )}
      </div>
      {distance !== null && (
        <div className="realm-surface realm-list-rule realm-fight-switches">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm">{t.distance}</span>
            <NumberStepper {...DISTANCE} value={distance} onChange={(next) => work(next, speed)} label={t.distance} decreaseLabel={t.closer} increaseLabel={t.further} format={feet} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm">{t.speed}</span>
            <NumberStepper
              {...SPEED}
              value={speed}
              onChange={(next) => {
                setSpeed(next);
                work(distance, next);
              }}
              label={t.speed}
              decreaseLabel={t.slower}
              increaseLabel={t.faster}
              format={feet}
            />
          </div>
          <p className="text-2xs text-fg-secondary" aria-live="polite">
            {roundsAway(distance, speed) === 0 ? t.near : formatMessage(t.dash, { distance: feet(2 * speed), round: value.round })}
          </p>
        </div>
      )}
      {secret && (
        <div className="realm-surface realm-list-rule realm-fight-switches">
          <Toggle checked={value.announced} onChange={(announced) => onChange({ ...value, announced })} label={t.announce} description={formatMessage(t.announceHint, { round: value.round })} />
        </div>
      )}
    </div>
  );
}
