/**
 * Campaign calendar (phase J2; redesign, plan
 * 20261230_plan_redesign_foundation.md): the date in the game and its month
 * for every member. DM roles go on by a day, a week or a month, or choose a
 * day and set the date to it; the calendar itself opens as a page of its own.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Button from '../base/Button';
import Icon, { type IconName } from '../base/Icon';
import { later } from '../base/Later';
import PictureRow from '../base/PictureRow';
import { LoadingNote } from '../base/Placeholder';
import { useBackStep } from '../base/useBackStep';
import { useUnsaved } from '../base/useUnsaved';
import KeyEmpty from '../campaign/workspace/KeyEmpty';
import { useCalendar } from './useCalendar';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { formatMessage } from '../../lib/ui/format';
import { scrollBehavior } from '../../lib/ui/motion';
import { showToast, showUndoToast } from '../../lib/ui/toast';
import { saveCalendar, type OpenCalendar } from '../../lib/calendar/store';
import { addDays, addMonths, addWeek, defaultCalendar, formatGameDate, formatGameDay, isValidDate, monthGrid, shortWeekdays, type CalendarPayload, type GameDate } from '../../lib/calendar';
import FormerNote from '../campaign/former/FormerNote';
import '../../styles/campaign.css';
import '../../styles/world.css';

const CalendarEditor = later(() => import('./CalendarEditor'), { spinner: true });
const GameTime = later(() => import('../rests/GameTime'));

interface CalendarPanelProps {
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  isDm: boolean;
  lang: Locale;
}

type Labels = TranslationDictionary['calendar'];

const sameDate = (a: GameDate, b: GameDate) => a.year === b.year && a.month === b.month && a.day === b.day;

export default function CalendarPanel(props: CalendarPanelProps) {
  const dictionary = getTranslations(props.lang);
  const t = dictionary.calendar;
  const { calendar, clock, setClock } = useCalendar(props.campaignId, props.keys, props.identity);
  const [form, setForm] = useState<{ initial: CalendarPayload; previous: OpenCalendar | null } | null>(null);
  const [picked, setPicked] = useState<GameDate | null>(null);
  const [busy, setBusy] = useState(false);
  /** The newest version, for taking a step back later */
  const newest = useRef(calendar);
  newest.current = calendar;
  const unsaved = useUnsaved(form, () => setForm(null), dictionary.ui.close);
  useBackStep(form !== null, unsaved.leave);

  const store = async (payload: CalendarPayload, previous: OpenCalendar | null) => {
    setBusy(true);
    try {
      setClock(await saveCalendar(props.campaignId, payload, previous, props.keys, props.identity));
      return true;
    } catch (err) {
      console.error('[calendar] Saving the calendar failed:', err);
      showToast(t.saveFailed, 'danger');
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (calendar === undefined) return <LoadingNote>{t.loading}</LoadingNote>;

  if (form)
    return (
      <>
        <div {...unsaved.watch}>
          <CalendarEditor
            initial={form.initial}
            labels={t}
            busy={busy}
            onCancel={unsaved.leave}
            onSave={async (payload) => {
              // The time of day stays, also when the row held nothing else before
              const time = form.previous?.payload.time;
              if (!(await store({ ...payload, ...(time !== undefined ? { time } : {}) }, form.previous))) return;
              setForm(null);
              setPicked(null);
              showToast(t.saved);
            }}
          />
        </div>
        {unsaved.question}
      </>
    );

  // Without a calendar the row holds nothing but the time
  const saveTime = (time: number) => store({ ...(clock?.payload ?? { ...defaultCalendar(props.lang), clockOnly: true as const }), time }, clock ?? null);
  const gameTime = <GameTime lang={props.lang} time={clock?.payload.time} isDm={props.isDm} busy={busy} onTime={saveTime} />;

  if (calendar === null)
    return (
      <div className="space-y-4">
        <KeyEmpty
          needs="campaign"
          rows={['calendar']}
          size="stage"
          title={t.emptyTitle}
          action={
            props.isDm && (
              <Button variant="primary" onClick={() => setForm({ initial: defaultCalendar(props.lang), previous: clock ?? null })}>
                {t.setUp}
              </Button>
            )
          }
        >
          {props.isDm ? t.emptyDm : t.empty}
        </KeyEmpty>
        {gameTime}
      </div>
    );

  const { payload } = calendar;
  const { current } = payload;
  /** `undo`: a leap that no single step takes back */
  const moveTo = async (date: GameDate, undo: boolean) => {
    if (!(await store({ ...payload, current: date }, calendar))) return;
    setPicked(null);
    if (!undo) return;
    showUndoToast(
      formatMessage(t.dateSet, { date: formatGameDate(payload, date, t.formats) }),
      async () => {
        const now = newest.current;
        if (now && isValidDate(now.payload, current)) await store({ ...now.payload, current }, now);
      },
      'success',
      undefined,
      'calendar-date',
    );
  };
  const steps: { icon: IconName; name: string; date: GameDate; undo: boolean }[] = [
    { icon: 'chevron-right', name: t.nextDay, date: addDays(payload, current, 1), undo: false },
    ...(payload.weekdays.length > 0 ? [{ icon: 'chevrons-right' as const, name: t.nextWeek, date: addWeek(payload, current), undo: true }] : []),
    { icon: 'calendar', name: t.nextMonth, date: addMonths(payload, current, 1), undo: true },
    { icon: 'chevron-left', name: t.previousDay, date: addDays(payload, current, -1), undo: false },
  ];
  const edit = (
    <Button variant="ghost" icon="pencil" disabled={busy} onClick={() => setForm({ initial: payload, previous: calendar })}>
      {t.edit}
    </Button>
  );
  const actions = document.getElementById('calendar-actions');
  const set = picked && !sameDate(picked, current) && isValidDate(payload, picked) ? picked : null;
  return (
    <div className="realm-calendar" data-steps={props.isDm || undefined}>
      {props.isDm && actions && createPortal(edit, actions)}
      <p className="realm-calendar__now" aria-live="polite">
        <span className="sr-only">{t.currentLabel}: </span>
        {/* The day stays with its month */}
        {formatGameDate(payload, current, t.formats).replace(/(\d) |(\d\.) /, '$1$2\u00a0')}
      </p>
      <FormerNote rows={[calendar.handle]} isDm={props.isDm} />
      {props.isDm && (
        <ul className="realm-calendar__steps realm-surface realm-list-rule realm-picture-rows" aria-busy={busy}>
          {steps.map((step) => (
            <PictureRow
              key={step.name}
              picture={<Icon name={step.icon} className="shrink-0 text-xl text-fg-secondary" />}
              name={<span className="font-sans text-sm">{step.name}</span>}
              detail={formatGameDay(payload, step.date, t.formats)}
              onOpen={() => !busy && void moveTo(step.date, step.undo)}
              end={<Icon name="chevron-right" className="shrink-0 text-fg-secondary" />}
            />
          ))}
        </ul>
      )}
      <div className="realm-calendar__month space-y-3">
        <MonthView calendar={payload} labels={t} picked={set} onPick={props.isDm ? setPicked : undefined} />
        {props.isDm && <p className="text-fg-secondary">{t.pickHint}</p>}
        {props.isDm && <div className="text-center lg:hidden">{edit}</div>}
        <div className="pt-3">{gameTime}</div>
      </div>
      {set && (
        <div className="realm-calendar__set realm-module-new">
          <Button variant="primary" className="w-full" busy={busy} onClick={() => void moveTo(set, true)}>
            {set.year === current.year && set.month === current.month ? formatMessage(t.setTo, { day: set.day }) : formatMessage(t.setToFar, { date: formatGameDay(payload, set, t.formats) })}
          </Button>
        </div>
      )}
    </div>
  );
}

function MonthView({ calendar, labels: t, picked, onPick }: { calendar: CalendarPayload; labels: Labels; picked: GameDate | null; onPick?: (date: GameDate) => void }) {
  const [shown, setShown] = useState({ year: calendar.current.year, month: calendar.current.month });
  // Follows the date when it moves to another month
  const { year: nowYear, month: nowMonth } = calendar.current;
  useEffect(() => setShown({ year: nowYear, month: nowMonth }), [nowYear, nowMonth]);
  const month = Math.min(shown.month, calendar.months.length - 1);
  const grid = useMemo(() => monthGrid(calendar, shown.year, month), [calendar, shown.year, month]);
  const heads = useMemo(() => shortWeekdays(calendar.weekdays), [calendar.weekdays]);
  const step = (delta: number) => {
    const next = addMonths(calendar, { year: shown.year, month, day: 1 }, delta);
    setShown({ year: next.year, month: next.month });
  };
  // The button that sets the date must not lie over the day just chosen
  const table = useRef<HTMLTableElement>(null);
  useEffect(() => {
    if (picked) table.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() });
  }, [picked]);
  const { name } = calendar.months[month];
  // The year stands only where it is another one than today's
  const title = shown.year === calendar.current.year ? name : [name, shown.year, calendar.yearLabel].filter((part) => part !== '').join(' ');

  return (
    <section className="realm-surface realm-month" aria-label={t.monthLabel}>
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" icon="chevron-left" onClick={() => step(-1)} aria-label={t.previousMonth} />
        <h2 className="min-w-0 font-serif text-xl font-semibold text-heading [overflow-wrap:anywhere]" aria-live="polite">
          {title}
        </h2>
        <Button variant="ghost" icon="chevron-right" onClick={() => step(1)} aria-label={t.nextMonthView} />
      </div>
      <table ref={table}>
        {calendar.weekdays.length > 0 && !calendar.months[month].outsideWeek && (
          <thead>
            <tr>
              {calendar.weekdays.map((weekday, index) => (
                <th key={index} scope="col" abbr={weekday}>
                  <span aria-hidden="true">{heads[index]}</span>
                  <span className="sr-only">{weekday}</span>
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {grid.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((day, index) => {
                if (day === null) return <td key={index} />;
                const date = { year: shown.year, month, day };
                const today = sameDate(calendar.current, date);
                const number = <span className={today ? 'realm-chosen' : undefined}>{day}</span>;
                return (
                  <td key={index}>
                    {onPick ? (
                      <button type="button" aria-current={today ? 'date' : undefined} aria-pressed={picked !== null && sameDate(picked, date)} aria-label={formatMessage(t.pickDay, { date: formatGameDate(calendar, date, t.formats) })} onClick={() => onPick(date)}>
                        {number}
                      </button>
                    ) : (
                      <span className="realm-month__day" aria-current={today ? 'date' : undefined}>
                        {number}
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
