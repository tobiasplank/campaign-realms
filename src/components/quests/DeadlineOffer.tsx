/**
 * A passed deadline (plan 20261221_plan_next_stage/02, 6.3): DM roles are
 * asked what it means, on the opened quest and above the quest pages. The
 * quest never expires by itself: let it expire (with one sentence), give it
 * more time, or ignore this deadline.
 */
import { useState } from 'react';
import Button from '../base/Button';
import NumberField from '../base/NumberField';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import Icon from '../base/Icon';
import { usePaper } from '../paper/context';
import PaperButton, { PaperAsk } from '../paper/PaperButton';
import { absoluteDay, addDays, clampDate, type CalendarPayload, type GameDate } from '../../lib/calendar';
import { QUEST_LIMITS } from '../../lib/quests/quest';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/quests';
import '../../i18n/parts/world';

/** Day, month and year of the campaign calendar */
export function GameDateFields({ calendar, value, onChange, dictionary }: { calendar: CalendarPayload; value: GameDate; onChange: (date: GameDate) => void; dictionary: TranslationDictionary }) {
  const c = dictionary.calendar;
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-2">
      <NumberField label={c.day} value={value.day} onChange={(day) => onChange({ ...value, day: day ?? 1 })} min={1} max={calendar.months[value.month]?.days ?? 1} />
      <SelectField
        label={c.month}
        value={String(value.month)}
        onChange={(month) => onChange(clampDate(calendar, { ...value, month: Number(month) }))}
        options={calendar.months.map((month, index) => ({ value: String(index), label: month.name }))}
      />
      <NumberField label={c.year} value={value.year} onChange={(year) => onChange({ ...value, year: year ?? value.year })} min={-99_999} max={99_999} />
    </div>
  );
}

interface DeadlineOfferProps {
  /** What passed, e.g. "The deadline has passed." */
  text: string;
  calendar: CalendarPayload;
  dictionary: TranslationDictionary;
  busy: boolean;
  onExpire: (note: string) => void;
  onExtend: (deadline: GameDate) => void;
  onIgnore: () => void;
}

export default function DeadlineOffer({ text, calendar, dictionary, busy, onExpire, onExtend, onIgnore }: DeadlineOfferProps) {
  const t = dictionary.quests;
  const d = t.deadlinePassed;
  // On the opened quest it takes the paper's own buttons
  const onPaper = usePaper() !== null;
  const [ask, setAsk] = useState<'expire' | 'extend' | null>(null);
  const [note, setNote] = useState('');
  const [date, setDate] = useState<GameDate>(() => addDays(calendar, calendar.current, 7));
  const chosen = clampDate(calendar, date);
  const expireFields = <TextField label={t.ending.note} value={note} onChange={setNote} maxLength={QUEST_LIMITS.endNote} hint={t.ending.noteHint} />;
  const extendFields = <GameDateFields calendar={calendar} value={date} onChange={setDate} dictionary={dictionary} />;
  const tooEarly = absoluteDay(calendar, chosen) < absoluteDay(calendar, calendar.current);
  if (!onPaper) {
    return (
      <div className="realm-surface max-w-3xl space-y-3 p-4" role="group" aria-label={text}>
        <p className="flex items-start gap-2 font-semibold text-fg">
          <Icon name="hourglass" className="mt-0.5" />
          <span>{ask === 'expire' ? t.ending.questions.expired : ask === 'extend' ? d.newDeadline : text}</span>
        </p>
        {ask === 'expire' ? expireFields : ask === 'extend' ? extendFields : <p className="text-fg-secondary">{d.hint}</p>}
        <div className="flex flex-wrap gap-x-6 gap-y-1">
          {ask ? (
            <>
              <Button type="button" variant="ghost" busy={busy} disabled={ask === 'extend' && tooEarly} onClick={() => (ask === 'expire' ? onExpire(note) : onExtend(chosen))}>
                {ask === 'expire' ? t.ending.actions.expired : d.save}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setAsk(null)} disabled={busy}>
                {t.form.cancel}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="ghost" onClick={() => setAsk('extend')} disabled={busy}>
                {d.extend}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setAsk('expire')} disabled={busy}>
                {t.ending.actions.expired}
              </Button>
              <Button type="button" variant="ghost" onClick={onIgnore} disabled={busy}>
                {d.ignore}
              </Button>
            </>
          )}
        </div>
      </div>
    );
  }
  if (ask === 'expire') {
    return (
      <PaperAsk question={t.ending.questions.expired} confirm={t.ending.actions.expired} cancel={t.form.cancel} icon="hourglass" busy={busy} onConfirm={() => onExpire(note)} onCancel={() => setAsk(null)}>
        {expireFields}
      </PaperAsk>
    );
  }
  if (ask === 'extend') {
    return (
      <PaperAsk
        question={d.newDeadline}
        confirm={d.save}
        cancel={t.form.cancel}
        icon="calendar"
        busy={busy}
        disabled={tooEarly}
        onConfirm={() => onExtend(chosen)}
        onCancel={() => setAsk(null)}
      >
        {extendFields}
      </PaperAsk>
    );
  }
  return (
    <div className="realm-ask" role="group" aria-label={text}>
      <p className="realm-ask__question flex items-start gap-2">
        <Icon name="hourglass" className="mt-0.5" />
        <span>{text}</span>
      </p>
      <p className="text-xs text-fg-secondary">{d.hint}</p>
      <div className="realm-paper__row">
        <PaperButton look="main" icon="hourglass" onClick={() => setAsk('expire')} disabled={busy}>
          {t.ending.actions.expired}
        </PaperButton>
        <PaperButton icon="calendar" onClick={() => setAsk('extend')} disabled={busy}>
          {d.extend}
        </PaperButton>
        <PaperButton onClick={onIgnore} disabled={busy}>
          {d.ignore}
        </PaperButton>
      </div>
    </div>
  );
}
