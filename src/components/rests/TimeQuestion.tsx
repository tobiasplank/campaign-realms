/**
 * "What time is it in the game?": six parts of the day or the exact time.
 * Asked before the first rest; later only by a press on "Now".
 */
import { useState } from 'react';
import Button from '../base/Button';
import { DigitField } from '../campaign/workspace/TimeFields';
import type { TranslationDictionary } from '../../i18n/en';
import { DAY_PARTS, DAY_PART_TIMES } from '../../lib/calendar/time';
import { clockText } from '../../lib/rests/texts';
import { formatMessage } from '../../lib/ui/format';

interface TimeQuestionProps {
  /** null when nobody has said it yet */
  time: number | null;
  busy: boolean;
  onAnswer: (time: number) => void;
  onBack?: () => void;
  t: TranslationDictionary['rests'];
}

export default function TimeQuestion({ time, busy, onAnswer, onBack, t }: TimeQuestionProps) {
  const start = time ?? DAY_PART_TIMES.afternoon;
  const [hour, setHour] = useState<number | null>(Math.floor(start / 60));
  const [minute, setMinute] = useState<number | null>(start % 60);
  const chosen = (hour ?? 0) * 60 + (minute ?? 0);
  return (
    <form
      className="mx-auto max-w-xl space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        onAnswer(chosen);
      }}
    >
      <div>
        <h3 className="font-serif text-2xl font-medium text-heading">{t.ask.title}</h3>
        <p className="text-sm text-fg-secondary">{time === null ? t.ask.first : t.ask.again}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {DAY_PARTS.map(({ id }) => (
          <button
            key={id}
            type="button"
            className="realm-surface realm-day-part"
            aria-pressed={DAY_PART_TIMES[id] === chosen}
            onClick={() => {
              setHour(Math.floor(DAY_PART_TIMES[id] / 60));
              setMinute(DAY_PART_TIMES[id] % 60);
            }}
          >
            <b>{t.dayParts[id]}</b>
            <span>{formatMessage(t.clock, { time: clockText(DAY_PART_TIMES[id]) })}</span>
          </button>
        ))}
      </div>
      <div className="flex justify-center gap-5">
        <DigitField label={t.ask.hour} value={hour} max={23} onChange={setHour} />
        <DigitField label={t.ask.minutes} value={minute} max={59} onChange={setMinute} />
      </div>
      <div className="flex flex-col items-center gap-1">
        <Button type="submit" variant="primary" className="w-full max-w-80" busy={busy}>
          {t.ask.done}
        </Button>
        {onBack && (
          <Button variant="ghost" onClick={onBack} disabled={busy}>
            {t.ask.back}
          </Button>
        )}
      </div>
    </form>
  );
}
