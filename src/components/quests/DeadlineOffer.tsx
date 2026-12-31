/**
 * A passed deadline (plan 20261221_plan_next_stage/02, 6.3): DM roles are
 * asked what it means, on the opened quest and above the quest pages. The
 * quest never ends by itself: mark it as failed (with one sentence), give it
 * more time, or ignore this deadline.
 */
import { useState } from 'react';
import ActionMenu from '../base/ActionMenu';
import Button from '../base/Button';
import NumberField from '../base/NumberField';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import Icon from '../base/Icon';
import { usePaper } from '../paper/context';
import PaperButton, { PaperAsk } from '../paper/PaperButton';
import { absoluteDay, addDays, clampDate, type CalendarPayload, type GameDate } from '../../lib/calendar';
import { STATUS_ICONS } from './statusIcons';
import { QUEST_LIMITS } from '../../lib/quests/quest';
import { formatMessage } from '../../lib/ui/format';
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
  onFail: (note: string) => void;
  onExtend: (deadline: GameDate) => void;
  onIgnore: () => void;
  /** The quest's title, where several stand in a row: what the question means then stands once below them */
  title?: string;
}

export default function DeadlineOffer({ text, calendar, dictionary, busy, onFail, onExtend, onIgnore, title }: DeadlineOfferProps) {
  const t = dictionary.quests;
  const d = t.deadlinePassed;
  // On the opened quest it takes the paper's own buttons
  const onPaper = usePaper() !== null;
  const [ask, setAsk] = useState<'fail' | 'extend' | null>(null);
  const [note, setNote] = useState('');
  const [date, setDate] = useState<GameDate>(() => addDays(calendar, calendar.current, 7));
  const chosen = clampDate(calendar, date);
  const failFields = <TextField label={t.ending.note} value={note} onChange={setNote} maxLength={QUEST_LIMITS.endNote} hint={t.ending.noteHint} />;
  const extendFields = <GameDateFields calendar={calendar} value={date} onChange={setDate} dictionary={dictionary} />;
  const tooEarly = absoluteDay(calendar, chosen) < absoluteDay(calendar, calendar.current);
  if (!onPaper && !ask) {
    return (
      <div className="realm-surface max-w-3xl px-4 py-2" role="group" aria-label={text}>
        <div className="flex items-center gap-x-3">
          <Icon name="hourglass" className="shrink-0" />
          <p className="min-w-0 flex-1 text-fg">
            {title && <b className="block">{title}</b>}
            {title ? d.short : text}
          </p>
          <Button type="button" variant="ghost" size="sm" onClick={() => setAsk('extend')} disabled={busy}>
            {d.extend}
          </Button>
          <ActionMenu
            label={formatMessage(d.more, { question: text })}
            disabled={busy}
            items={[
              { id: 'fail', label: t.ending.actions.failed, icon: STATUS_ICONS.failed, onSelect: () => setAsk('fail') },
              { id: 'ignore', label: d.ignore, icon: 'close', onSelect: onIgnore },
            ]}
          />
        </div>
        {!title && <p className="pb-1 text-fg-secondary">{d.hint}</p>}
      </div>
    );
  }
  if (!onPaper) {
    return (
      <div className="realm-surface max-w-3xl space-y-3 p-4" role="group" aria-label={text}>
        <p className="flex items-start gap-2 font-semibold text-fg">
          <Icon name="hourglass" className="mt-0.5" />
          <span>{ask === 'fail' ? t.ending.questions.failed : d.newDeadline}</span>
        </p>
        {ask === 'fail' ? failFields : extendFields}
        <div className="flex flex-wrap gap-x-6 gap-y-1">
          <Button type="button" variant="ghost" busy={busy} disabled={ask === 'extend' && tooEarly} onClick={() => (ask === 'fail' ? onFail(note) : onExtend(chosen))}>
            {ask === 'fail' ? t.ending.actions.failed : d.save}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setAsk(null)} disabled={busy}>
            {t.form.cancel}
          </Button>
        </div>
      </div>
    );
  }
  if (ask === 'fail') {
    return (
      <PaperAsk question={t.ending.questions.failed} confirm={t.ending.actions.failed} cancel={t.form.cancel} icon={STATUS_ICONS.failed} busy={busy} onConfirm={() => onFail(note)} onCancel={() => setAsk(null)}>
        {failFields}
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
        <PaperButton look="main" icon={STATUS_ICONS.failed} onClick={() => setAsk('fail')} disabled={busy}>
          {t.ending.actions.failed}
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
