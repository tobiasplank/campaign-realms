/**
 * Campaign calendar (phase J2): the current in-game date and a month view
 * for every member; DM roles set the calendar up (months, weekdays, year
 * label) and advance the date during play.
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import { later } from '../base/Later';
import NumberField from '../base/NumberField';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import { useCalendar } from './useCalendar';
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { saveCalendar, type OpenCalendar } from '../../lib/calendar/store';
import {
  CALENDAR_LIMITS,
  addDays,
  addMonths,
  addWeek,
  clampDate,
  defaultCalendar,
  formatGameDate,
  isValidDate,
  monthGrid,
  parseCalendar,
  type CalendarMonth,
  type CalendarPayload,
  type GameDate,
} from '../../lib/calendar';

type Labels = TranslationDictionary['calendar'];

interface CalendarPanelProps {
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  isDm: boolean;
  lang: Locale;
  labels: Labels;
}

const GameTime = later(() => import('../rests/GameTime'));

export default function CalendarPanel(props: CalendarPanelProps) {
  const { labels: t } = props;
  const { calendar, clock, setClock } = useCalendar(props.campaignId, props.keys, props.identity);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  const store = async (payload: CalendarPayload, previous: OpenCalendar | null, message?: string) => {
    setBusy(true);
    try {
      setClock(await saveCalendar(props.campaignId, payload, previous, props.keys, props.identity));
      if (message) showToast(message, 'success');
      return true;
    } catch (err) {
      console.error('[calendar] Saving the calendar failed:', err);
      showToast(t.saveFailed, 'danger');
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (calendar === undefined) return <p className="text-sm text-fg-muted">{t.loading}</p>;

  if (editing) {
    return (
      <CalendarEditor
        initial={calendar?.payload ?? defaultCalendar(props.lang)}
        labels={t}
        busy={busy}
        onCancel={() => setEditing(false)}
        onSave={async (payload) => {
          // A row that held only the time becomes the calendar and keeps the time
          if (await store({ ...payload, ...(clock?.payload.time !== undefined ? { time: clock.payload.time } : {}) }, clock ?? null, t.saved)) setEditing(false);
        }}
      />
    );
  }

  // Without a calendar the row holds nothing but the time
  const saveTime = (time: number) => store({ ...(clock?.payload ?? { ...defaultCalendar(props.lang), clockOnly: true as const }), time }, clock ?? null);
  const gameTime = <GameTime lang={props.lang} time={clock?.payload.time} isDm={props.isDm} busy={busy} onTime={saveTime} />;

  if (calendar === null) {
    return (
      <div className="space-y-4">
        <div className="space-y-3 rounded-xl border border-line realm-surface p-5">
          <p className="text-sm text-fg-secondary">{props.isDm ? t.emptyDm : t.empty}</p>
          {props.isDm && (
            <Button variant="primary" icon="calendar" onClick={() => setEditing(true)}>
              {t.setUp}
            </Button>
          )}
        </div>
        {gameTime}
      </div>
    );
  }

  const payload = calendar.payload;
  const moveTo = (date: GameDate) => void store({ ...payload, current: date }, calendar);
  return (
    <div className="space-y-4">
      <section className="space-y-4 rounded-xl border border-line realm-surface p-5" aria-label={t.currentLabel}>
        <div className="space-y-1">
          <p className="text-2xs font-semibold uppercase tracking-wider text-gold">{t.currentLabel}</p>
          <p className="font-serif text-2xl font-bold text-heading" aria-live="polite">
            {formatGameDate(payload, payload.current, t.formats)}
          </p>
        </div>
        {props.isDm && (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" icon="chevron-left" disabled={busy} onClick={() => moveTo(addDays(payload, payload.current, -1))}>
              {t.previousDay}
            </Button>
            <Button size="sm" variant="primary" icon="chevron-right" disabled={busy} onClick={() => moveTo(addDays(payload, payload.current, 1))}>
              {t.nextDay}
            </Button>
            {payload.weekdays.length > 0 && (
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => moveTo(addWeek(payload, payload.current))}>
                {t.nextWeek}
              </Button>
            )}
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => moveTo(addMonths(payload, payload.current, 1))}>
              {t.nextMonth}
            </Button>
            <Button size="sm" variant="ghost" icon="pencil" disabled={busy} onClick={() => setEditing(true)}>
              {t.edit}
            </Button>
          </div>
        )}
      </section>
      {gameTime}
      <MonthView calendar={payload} labels={t} onPick={props.isDm && !busy ? moveTo : undefined} />
    </div>
  );
}

function MonthView(props: { calendar: CalendarPayload; labels: Labels; onPick?: (date: GameDate) => void }) {
  const { calendar, labels: t } = props;
  const [shown, setShown] = useState({ year: calendar.current.year, month: calendar.current.month });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- follow the current date when the DM moves it to another month
  useEffect(() => setShown({ year: calendar.current.year, month: calendar.current.month }), [calendar.current.year, calendar.current.month]);
  const month = Math.min(shown.month, calendar.months.length - 1);
  const grid = useMemo(() => monthGrid(calendar, shown.year, month), [calendar, shown.year, month]);
  const step = (delta: number) => {
    const next = addMonths(calendar, { year: shown.year, month, day: 1 }, delta);
    setShown({ year: next.year, month: next.month });
  };
  const yearText = calendar.yearLabel ? `${shown.year} ${calendar.yearLabel}` : String(shown.year);
  const isCurrent = (day: number) => calendar.current.year === shown.year && calendar.current.month === month && calendar.current.day === day;

  return (
    <section className="space-y-3 rounded-xl border border-line realm-surface p-5" aria-label={t.monthLabel}>
      <div className="flex items-center justify-between gap-2">
        <Button size="sm" variant="ghost" icon="chevron-left" onClick={() => step(-1)} aria-label={t.previousMonth} />
        <h3 className="font-serif text-lg font-semibold text-heading">
          {calendar.months[month].name} {yearText}
        </h3>
        <Button size="sm" variant="ghost" icon="chevron-right" onClick={() => step(1)} aria-label={t.nextMonthView} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full table-fixed border-collapse text-center text-sm">
          {calendar.weekdays.length > 0 && !calendar.months[month].outsideWeek && (
            <thead>
              <tr>
                {calendar.weekdays.map((name, index) => (
                  <th key={index} scope="col" className="truncate px-1 pb-2 text-2xs font-medium text-fg-muted" title={name}>
                    {name.slice(0, 3)}
                  </th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {grid.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((day, index) => (
                  <td key={index} className="p-0.5">
                    {day !== null &&
                      (props.onPick ? (
                        <button
                          type="button"
                          className={`w-full rounded-md py-1.5 hover:bg-surface-hover ${isCurrent(day) ? 'border border-line-accent bg-surface-sunken font-semibold text-accent' : 'text-fg'}`}
                          aria-current={isCurrent(day) ? 'date' : undefined}
                          aria-label={formatMessage(t.setTo, { date: formatGameDate(calendar, { year: shown.year, month, day }, t.formats) })}
                          onClick={() => props.onPick!({ year: shown.year, month, day })}
                        >
                          {day}
                        </button>
                      ) : (
                        <span className={`block rounded-md py-1.5 ${isCurrent(day) ? 'border border-line-accent bg-surface-sunken font-semibold text-accent' : 'text-fg-secondary'}`} aria-current={isCurrent(day) ? 'date' : undefined}>
                          {day}
                        </span>
                      ))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {props.onPick && <p className="text-2xs text-fg-muted">{t.pickHint}</p>}
    </section>
  );
}

function CalendarEditor(props: { initial: CalendarPayload; labels: Labels; busy: boolean; onCancel: () => void; onSave: (payload: CalendarPayload) => Promise<void> }) {
  const { labels: t } = props;
  const [months, setMonths] = useState<CalendarMonth[]>(props.initial.months.map((month) => ({ ...month })));
  const [weekdays, setWeekdays] = useState([...props.initial.weekdays]);
  const [yearLabel, setYearLabel] = useState(props.initial.yearLabel);
  const [firstWeekday, setFirstWeekday] = useState(props.initial.firstWeekday);
  const [current, setCurrent] = useState(props.initial.current);
  const [error, setError] = useState<string | null>(null);

  const monthOptions = months.map((month, index) => ({ value: String(index), label: month.name || formatMessage(t.monthFallback, { number: index + 1 }) }));
  const weekdayOptions = weekdays.map((name, index) => ({ value: String(index), label: name || formatMessage(t.weekdayFallback, { number: index + 1 }) }));

  const moveMonth = (index: number, delta: number) =>
    setMonths((list) => {
      const next = [...list];
      const [item] = next.splice(index, 1);
      next.splice(index + delta, 0, item);
      return next;
    });

  const submit = async () => {
    const draft = {
      v: 1 as const,
      months: months.map((month) => ({ ...month, name: month.name.trim() })),
      weekdays: weekdays.map((name) => name.trim()),
      yearLabel: yearLabel.trim(),
      firstWeekday: Math.min(firstWeekday, Math.max(0, weekdays.length - 1)),
      current: { year: current.year, month: 0, day: 1 },
    };
    if (draft.months.length === 0 || draft.months.some((month) => !month.name) || draft.weekdays.some((name) => !name)) return setError(t.namesRequired);
    const date = clampDate(draft, current);
    const payload = parseCalendar({ ...draft, current: date });
    if (!payload || !isValidDate(payload, date)) return setError(t.invalid);
    setError(null);
    await props.onSave(payload);
  };

  return (
    <form
      className="space-y-5 rounded-xl border border-line realm-surface p-5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h3 className="font-serif text-xl font-bold text-heading">{t.editTitle}</h3>
      <p className="text-xs text-fg-secondary">{t.editIntro}</p>
      {error && <Alert tone="danger">{error}</Alert>}

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-fg">{t.months}</legend>
        {months.map((month, index) => (
          <div key={index} className="flex flex-wrap items-end gap-2">
            <TextField className="min-w-0 flex-1 max-sm:basis-full" label={formatMessage(t.monthName, { number: index + 1 })} value={month.name} onChange={(name) => setMonths((list) => list.map((item, i) => (i === index ? { ...item, name } : item)))} maxLength={CALENDAR_LIMITS.name} />
            <NumberField className="w-28" label={t.days} value={month.days} min={1} max={CALENDAR_LIMITS.daysPerMonth} onChange={(days) => days !== null && setMonths((list) => list.map((item, i) => (i === index ? { ...item, days } : item)))} />
            <Button type="button" size="sm" variant="ghost" icon="arrow-up" disabled={index === 0} onClick={() => moveMonth(index, -1)} aria-label={t.moveUp} />
            <Button type="button" size="sm" variant="ghost" icon="arrow-down" disabled={index === months.length - 1} onClick={() => moveMonth(index, 1)} aria-label={t.moveDown} />
            <Button type="button" size="sm" variant="ghost" icon="trash" disabled={months.length === 1} onClick={() => setMonths((list) => list.filter((_, i) => i !== index))} aria-label={t.remove} />
            {weekdays.length > 0 && (
              <Checkbox className="basis-full" label={t.outsideWeek} checked={month.outsideWeek ?? false} onChange={(on) => setMonths((list) => list.map((item, i) => (i === index ? { name: item.name, days: item.days, ...(on ? { outsideWeek: true } : {}) } : item)))} />
            )}
          </div>
        ))}
        {weekdays.length > 0 && <p className="text-2xs text-fg-muted">{t.outsideWeekHint}</p>}
        {months.length < CALENDAR_LIMITS.months && (
          <Button type="button" size="sm" variant="ghost" icon="plus" onClick={() => setMonths((list) => [...list, { name: '', days: 30 }])}>
            {t.addMonth}
          </Button>
        )}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-fg">{t.weekdays}</legend>
        <p className="text-2xs text-fg-muted">{t.weekdaysHint}</p>
        {weekdays.map((name, index) => (
          <div key={index} className="flex items-end gap-2">
            <TextField className="min-w-0 flex-1" label={formatMessage(t.weekdayName, { number: index + 1 })} value={name} onChange={(value) => setWeekdays((list) => list.map((item, i) => (i === index ? value : item)))} maxLength={CALENDAR_LIMITS.name} />
            <Button type="button" size="sm" variant="ghost" icon="trash" onClick={() => setWeekdays((list) => list.filter((_, i) => i !== index))} aria-label={t.remove} />
          </div>
        ))}
        {weekdays.length < CALENDAR_LIMITS.weekdays && (
          <Button type="button" size="sm" variant="ghost" icon="plus" onClick={() => setWeekdays((list) => [...list, ''])}>
            {t.addWeekday}
          </Button>
        )}
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t.yearLabel} value={yearLabel} onChange={setYearLabel} maxLength={CALENDAR_LIMITS.yearLabel} hint={t.yearLabelHint} />
        {weekdays.length > 0 && <SelectField label={t.firstWeekday} value={String(Math.min(firstWeekday, weekdays.length - 1))} options={weekdayOptions} onChange={(value) => setFirstWeekday(Number(value))} hint={t.firstWeekdayHint} />}
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-fg">{t.currentLabel}</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <NumberField label={t.day} value={current.day} min={1} max={CALENDAR_LIMITS.daysPerMonth} onChange={(day) => day !== null && setCurrent((date) => ({ ...date, day }))} />
          <SelectField label={t.month} value={String(Math.min(current.month, months.length - 1))} options={monthOptions} onChange={(value) => setCurrent((date) => ({ ...date, month: Number(value) }))} />
          <NumberField label={t.year} value={current.year} min={-CALENDAR_LIMITS.year} max={CALENDAR_LIMITS.year} onChange={(year) => year !== null && setCurrent((date) => ({ ...date, year }))} />
        </div>
      </fieldset>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" icon="save" busy={props.busy}>
          {t.save}
        </Button>
        <Button type="button" variant="ghost" onClick={props.onCancel} disabled={props.busy}>
          {t.cancel}
        </Button>
      </div>
    </form>
  );
}

/** The current in-game date as text, for other islands (journal) */
export function currentDateText(calendar: OpenCalendar | null | undefined, labels: Labels): string | null {
  if (!calendar) return null;
  return formatGameDate(calendar.payload, calendar.payload.current, labels.formats);
}

