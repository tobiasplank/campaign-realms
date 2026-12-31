/**
 * The campaign calendar as DM roles set it up (phase J2; redesign, plan
 * 20261230_plan_redesign_foundation.md): months, weekdays and the date in the
 * game, each in a tab. Loads when it is opened.
 */
import { useState, type ReactNode } from 'react';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import FormPage from '../base/FormPage';
import NumberField from '../base/NumberField';
import SelectField from '../base/SelectField';
import Tabs, { tabPanelProps } from '../base/Tabs';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import { CALENDAR_LIMITS, clampDate, isValidDate, parseCalendar, type CalendarMonth, type CalendarPayload } from '../../lib/calendar';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/campaign.css';
import '../../styles/world.css';

interface CalendarEditorProps {
  initial: CalendarPayload;
  labels: TranslationDictionary['calendar'];
  busy: boolean;
  onCancel: () => void;
  onSave: (payload: CalendarPayload) => Promise<void>;
}

type Part = 'months' | 'weekdays' | 'date';

/** The list with one row moved by one place */
function moved<T>(list: readonly T[], index: number, delta: -1 | 1): T[] {
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(index + delta, 0, item);
  return next;
}

export default function CalendarEditor({ initial, labels: t, busy, onCancel, onSave }: CalendarEditorProps) {
  const [part, setPart] = useState<Part>('months');
  // Rows keep their fields when they move
  const [months, setMonths] = useState<(CalendarMonth & { key: number })[]>(() => initial.months.map((month, key) => ({ ...month, key })));
  const [weekdays, setWeekdays] = useState(() => initial.weekdays.map((name, key) => ({ name, key })));
  const [yearLabel, setYearLabel] = useState(initial.yearLabel);
  const [firstWeekday, setFirstWeekday] = useState(initial.firstWeekday);
  // The date stays in its month when that one moves or others come before it
  const [current, setCurrent] = useState(() => ({ year: initial.current.year, day: initial.current.day, monthKey: initial.current.month }));
  const currentMonth = Math.max(0, months.findIndex((month) => month.key === current.monthKey));
  const [error, setError] = useState<string | null>(null);

  const monthName = (index: number) => months[index].name.trim() || formatMessage(t.monthFallback, { number: index + 1 });
  const weekdayName = (index: number) => weekdays[index].name.trim() || formatMessage(t.weekdayFallback, { number: index + 1 });
  const nextKey = (list: readonly { key: number }[]) => Math.max(-1, ...list.map((item) => item.key)) + 1;

  const submit = async () => {
    const draft = {
      v: 1 as const,
      months: months.map(({ name, days, outsideWeek }) => ({ name: name.trim(), days, ...(outsideWeek ? { outsideWeek } : {}) })),
      weekdays: weekdays.map((weekday) => weekday.name.trim()),
      yearLabel: yearLabel.trim(),
      firstWeekday: Math.min(firstWeekday, Math.max(0, weekdays.length - 1)),
      current: { year: current.year, month: 0, day: 1 },
    };
    const unnamed = draft.months.some((month) => !month.name) ? 'months' : draft.weekdays.some((name) => !name) ? 'weekdays' : null;
    if (unnamed) {
      setPart(unnamed);
      return setError(t.namesRequired);
    }
    const date = clampDate(draft, { year: current.year, month: currentMonth, day: current.day });
    const payload = parseCalendar({ ...draft, current: date });
    if (!payload || !isValidDate(payload, date)) return setError(t.invalid);
    setError(null);
    await onSave(payload);
  };

  const row = (key: number, name: string, fields: ReactNode, index: number, count: number, keep: number, move: (delta: -1 | 1) => void, remove: () => void) => (
    <li key={key}>
      {fields}
      <span className="ml-auto flex">
        <Button type="button" size="sm" variant="ghost" icon="arrow-up" disabled={index === 0} onClick={() => move(-1)} aria-label={formatMessage(t.moveUp, { name })} />
        <Button type="button" size="sm" variant="ghost" icon="arrow-down" disabled={index === count - 1} onClick={() => move(1)} aria-label={formatMessage(t.moveDown, { name })} />
        <Button type="button" size="sm" variant="ghost" icon="close" disabled={count <= keep} onClick={remove} aria-label={formatMessage(t.remove, { name })} />
      </span>
    </li>
  );

  return (
    <FormPage title={t.editTitle} about={t.editAbout} cancel={t.cancel} save={t.save} busy={busy} error={error} onCancel={onCancel} onSubmit={() => void submit()}>
      <Tabs
        tabs={[
          { id: 'months', label: t.months },
          { id: 'weekdays', label: t.weekdays },
          { id: 'date', label: t.dateTab },
        ]}
        value={part}
        onChange={setPart}
        label={t.editParts}
        idPrefix="calendar"
      />

      <div {...tabPanelProps('calendar', 'months', part === 'months')} className="space-y-8">
        <div className="space-y-2">
          <ol className="realm-surface realm-list-rule realm-calendar-rows">
            {months.map((month, index) =>
              row(
                month.key,
                monthName(index),
                <>
                  <TextField hideLabel className="realm-calendar-rows__name" label={formatMessage(t.monthName, { number: index + 1 })} value={month.name} onChange={(name) => setMonths((list) => list.map((item) => (item.key === month.key ? { ...item, name } : item)))} maxLength={CALENDAR_LIMITS.name} />
                  <NumberField hideLabel className="w-28 shrink-0" label={formatMessage(t.daysOf, { name: monthName(index) })} unit={t.daysUnit} value={month.days} min={1} max={CALENDAR_LIMITS.daysPerMonth} onChange={(days) => days !== null && setMonths((list) => list.map((item) => (item.key === month.key ? { ...item, days } : item)))} />
                  {weekdays.length > 0 && <Checkbox className="realm-calendar-rows__week" label={t.outsideWeek} checked={month.outsideWeek ?? false} onChange={(on) => setMonths((list) => list.map((item) => (item.key === month.key ? { ...item, outsideWeek: on ? true : undefined } : item)))} />}
                </>,
                index,
                months.length,
                1,
                (delta) => setMonths((list) => moved(list, index, delta)),
                () => {
                  const next = months.filter((item) => item.key !== month.key);
                  setMonths(next);
                  // The month of the date is gone: the one that takes its place
                  if (month.key === current.monthKey) setCurrent((date) => ({ ...date, monthKey: next[Math.min(index, next.length - 1)].key }));
                },
              ),
            )}
          </ol>
          {months.length < CALENDAR_LIMITS.months && (
            <div className="text-center">
              <Button type="button" variant="ghost" icon="plus" onClick={() => setMonths((list) => [...list, { name: '', days: 30, key: nextKey(list) }])}>
                {t.addMonth}
              </Button>
            </div>
          )}
          {weekdays.length > 0 && <p className="text-fg-secondary">{t.outsideWeekHint}</p>}
        </div>
        <section className="space-y-3">
          <h2 className="realm-section-title">{t.yearTitle}</h2>
          <TextField label={t.yearLabel} value={yearLabel} onChange={setYearLabel} maxLength={CALENDAR_LIMITS.yearLabel} hint={t.yearLabelHint} />
          <p className="text-fg-secondary">{t.editIntro}</p>
        </section>
      </div>

      <div {...tabPanelProps('calendar', 'weekdays', part === 'weekdays')} className="space-y-6">
        <div className="space-y-2">
          {weekdays.length > 0 && (
            <ol className="realm-surface realm-list-rule realm-calendar-rows">
              {weekdays.map((weekday, index) =>
                row(
                  weekday.key,
                  weekdayName(index),
                  <TextField hideLabel className="realm-calendar-rows__name" label={formatMessage(t.weekdayName, { number: index + 1 })} value={weekday.name} onChange={(name) => setWeekdays((list) => list.map((item) => (item.key === weekday.key ? { ...item, name } : item)))} maxLength={CALENDAR_LIMITS.name} />,
                  index,
                  weekdays.length,
                  0,
                  (delta) => setWeekdays((list) => moved(list, index, delta)),
                  () => setWeekdays((list) => list.filter((item) => item.key !== weekday.key)),
                ),
              )}
            </ol>
          )}
          {weekdays.length < CALENDAR_LIMITS.weekdays && (
            <div className="text-center">
              <Button type="button" variant="ghost" icon="plus" onClick={() => setWeekdays((list) => [...list, { name: '', key: nextKey(list) }])}>
                {t.addWeekday}
              </Button>
            </div>
          )}
          <p className="text-fg-secondary">{t.weekdaysHint}</p>
        </div>
        {weekdays.length > 0 && (
          <SelectField
            label={t.firstWeekday}
            value={String(Math.min(firstWeekday, weekdays.length - 1))}
            options={weekdays.map((_, index) => ({ value: String(index), label: weekdayName(index) }))}
            onChange={(value) => setFirstWeekday(Number(value))}
            hint={t.firstWeekdayHint}
          />
        )}
      </div>

      <div {...tabPanelProps('calendar', 'date', part === 'date')}>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1.25fr)] gap-3">
          <NumberField label={t.day} value={current.day} min={1} max={CALENDAR_LIMITS.daysPerMonth} onChange={(day) => day !== null && setCurrent((date) => ({ ...date, day }))} />
          <SelectField label={t.month} value={String(currentMonth)} options={months.map((_, index) => ({ value: String(index), label: monthName(index) }))} onChange={(value) => setCurrent((date) => ({ ...date, monthKey: months[Number(value)].key }))} />
          <NumberField label={t.year} value={current.year} min={-CALENDAR_LIMITS.year} max={CALENDAR_LIMITS.year} onChange={(year) => year !== null && setCurrent((date) => ({ ...date, year }))} />
        </div>
      </div>
    </FormPage>
  );
}
