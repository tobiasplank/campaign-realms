/**
 * SessionStartDialog: DM roles choose how a play session ends before it
 * starts (phase S). Opened by the "Start session" button of SessionControl
 * through the window event "open-session-start".
 *
 * - Until a time: optional date and a clock dial (hour, then minute).
 * - Timer: two large fields for hours and minutes (02 | 30 for 2.5 h).
 * - Open end: no planned end; it can still be set while the session runs.
 *
 * Paused fights can go on with the session (plan
 * 20261221_plan_next_stage/02_interface_polish.md, 4.4), once the vault is
 * unlocked in this tab (their titles are encrypted).
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import Artwork from '../../base/Artwork';
import Icon from '../../base/Icon';
import Checkbox from '../../base/Checkbox';
import SegmentedControl from '../../base/SegmentedControl';
import SelectField from '../../base/SelectField';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/encounters';
import { endFromClock, endFromTimer } from '../../../lib/campaign/sessionTimer';
import { formatMessage } from '../../../lib/ui/format';
import { postSessionAction } from '../../../lib/campaign/sessionsClient';
import { shownMessage } from '../../../lib/ui/serverMessage';
import { loadIdentityState } from '../../../lib/crypto/identity';
import { encounterErrorText, encounterErrorTone, loadRunningEncounter } from '../../../lib/encounters/client';
import { resumeEncounter } from '../../../lib/encounters/sending';
import { loadEncounterTitles } from '../../../lib/encounters/titles';
import { queueToast } from '../../../lib/ui/toast';
import { OPEN_SESSION_START_EVENT } from '../../../lib/ui/campaignEvents';
import '../../../styles/campaign.css';

type Mode = 'clock' | 'timer' | 'open';
type DialPart = 'hour' | 'minute';

interface Props {
  campaignId: string;
  lang: Locale;
  userId?: string;
  /** The fight page; missing while the encounters module is off */
  fightHref?: string;
}

/** A paused fight the session can go on with */
interface Resumable {
  id: string;
  title: string;
}

const pad = (value: number) => String(value).padStart(2, '0');
/** Default timer length and default distance of the clock time from now */
const DEFAULT_HOURS = 3;
const ROUND_MINUTES = 15;

/** Position on the dial for a step out of `steps`, 0 at the top, clockwise; radius in percent of the dial */
function dialPosition(step: number, steps: number, radius: number) {
  const angle = (step / steps) * 2 * Math.PI;
  return { left: `${50 + radius * Math.sin(angle)}%`, top: `${50 - radius * Math.cos(angle)}%` };
}

/** Outer ring 1 to 12 (12 at the top), inner ring 13 to 23 and 00 at the top */
const hourRadius = (hour: number) => (hour >= 1 && hour <= 12 ? 40 : 26);
const OUTER = 40;
const INNER = 26;
const MINUTE_RADIUS = 40;

interface ClockDialProps {
  part: DialPart;
  hour: number;
  minute: number;
  label: string;
  onChange: (value: number) => void;
  /** The pointer was released after choosing an hour */
  onHourDone: () => void;
}

function ClockDial({ part, hour, minute, label, onChange, onHourDone }: ClockDialProps) {
  const dial = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const valueAt = (event: ReactPointerEvent<HTMLDivElement>): number | null => {
    const box = dial.current?.getBoundingClientRect();
    if (!box) return null;
    const x = event.clientX - box.left - box.width / 2;
    const y = event.clientY - box.top - box.height / 2;
    // Angle from the top, clockwise, 0 to 1
    const turn = ((Math.atan2(x, -y) / (2 * Math.PI)) + 1) % 1;
    if (part === 'minute') return Math.round(turn * 60) % 60;
    const distance = (Math.hypot(x, y) / (box.width / 2)) * 50;
    const step = Math.round(turn * 12) % 12;
    const inner = distance < (OUTER + INNER) / 2;
    if (inner) return step === 0 ? 0 : step + 12;
    return step === 0 ? 12 : step;
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragging.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    const value = valueAt(event);
    if (value !== null) onChange(value);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    const value = valueAt(event);
    if (value !== null) onChange(value);
  };
  const onPointerUp = () => {
    if (!dragging.current) return;
    dragging.current = false;
    if (part === 'hour') onHourDone();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const steps = part === 'hour' ? 24 : 60;
    const current = part === 'hour' ? hour : minute;
    const delta = event.key === 'ArrowUp' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowDown' || event.key === 'ArrowLeft' ? -1 : 0;
    if (delta !== 0) {
      event.preventDefault();
      onChange((current + delta + steps) % steps);
    } else if (event.key === 'Enter' && part === 'hour') {
      event.preventDefault();
      onHourDone();
    }
  };

  const value = part === 'hour' ? hour : minute;
  const handTurn = part === 'hour' ? (hour % 12) / 12 : minute / 60;
  const handLength = part === 'hour' ? hourRadius(hour) : MINUTE_RADIUS;
  const tip = part === 'hour' ? dialPosition(hour % 12, 12, hourRadius(hour)) : dialPosition(minute, 60, MINUTE_RADIUS);

  return (
    <div
      ref={dial}
      className="realm-clock"
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={part === 'hour' ? 23 : 59}
      aria-valuenow={value}
      aria-valuetext={pad(value)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
    >
      <span className="realm-clock__hand" style={{ height: `${handLength}%`, transform: `rotate(${handTurn}turn)` }} aria-hidden="true" />
      <span className="realm-clock__center" aria-hidden="true" />
      <span className="realm-clock__tip" style={tip} aria-hidden="true" />
      {part === 'hour'
        ? Array.from({ length: 24 }, (_, h) => (
            <span
              key={h}
              className={h >= 1 && h <= 12 ? 'realm-clock__mark' : 'realm-clock__mark realm-clock__mark--inner'}
              data-active={h === hour ? 'true' : undefined}
              style={dialPosition(h % 12, 12, hourRadius(h))}
              aria-hidden="true"
            >
              {h === 0 ? '00' : h}
            </span>
          ))
        : Array.from({ length: 12 }, (_, i) => (
            <span key={i} className="realm-clock__mark" data-active={i * 5 === minute ? 'true' : undefined} style={dialPosition(i * 5, 60, MINUTE_RADIUS)} aria-hidden="true">
              {pad(i * 5)}
            </span>
          ))}
    </div>
  );
}

/** Two digits, clamped to 0..max; empty while typing */
const parseDigits = (raw: string, max: number): number | null => {
  const digits = raw.replace(/\D/g, '').slice(0, 2);
  if (digits === '') return null;
  return Math.min(Number(digits), max);
};

export default function SessionStartDialog({ campaignId, lang, userId, fightHref }: Props) {
  const dictionary = getTranslations(lang);
  const t = dictionary.campaignSessions;
  const untitled = dictionary.encounters.run.untitled;
  const dateId = useId();

  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('clock');
  const [hours, setHours] = useState<number | null>(DEFAULT_HOURS);
  const [minutes, setMinutes] = useState<number | null>(0);
  const [date, setDate] = useState('');
  const [clockHour, setClockHour] = useState(0);
  const [clockMinute, setClockMinute] = useState(0);
  const [part, setPart] = useState<DialPart>('hour');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [paused, setPaused] = useState<Resumable[]>([]);
  /** The fight to resume; empty for none */
  const [resume, setResume] = useState('');

  useEffect(() => {
    const show = () => {
      // The clock starts at the default length from now, rounded up to a quarter hour
      const start = new Date(Date.now() + DEFAULT_HOURS * 3600000);
      const rounded = Math.ceil((start.getHours() * 60 + start.getMinutes()) / ROUND_MINUTES) * ROUND_MINUTES;
      setClockHour(Math.floor(rounded / 60) % 24);
      setClockMinute(rounded % 60);
      setPart('hour');
      setError(null);
      setNow(Date.now());
      setOpen(true);
    };
    window.addEventListener(OPEN_SESSION_START_EVENT, show);
    return () => window.removeEventListener(OPEN_SESSION_START_EVENT, show);
  }, []);

  useEffect(() => {
    if (!open) return;
    // The "ends at" line follows the clock while the dialog is open
    const tick = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(tick);
  }, [open]);

  useEffect(() => {
    if (!open || !userId || !fightHref) return;
    let active = true;
    void (async () => {
      const vault = await loadIdentityState(userId);
      if (vault.state !== 'unlocked') return;
      const running = await loadRunningEncounter(campaignId, vault.identity);
      // Another fight already runs: none can be resumed
      const titles = running.encounter || running.paused.length === 0 ? null : await loadEncounterTitles(campaignId, vault.identity);
      if (!active) return;
      setPaused(titles ? running.paused.map((item) => ({ id: item.id, title: titles.get(item.id) || untitled })) : []);
      setResume('');
    })().catch((err) => console.error('[sessions] Loading paused fights failed:', err));
    return () => {
      active = false;
    };
  }, [open, userId, fightHref, campaignId, untitled]);

  const plannedEnd: Date | null | undefined =
    mode === 'open' ? undefined : mode === 'timer' ? endFromTimer(hours ?? 0, minutes ?? 0, now) : endFromClock(date, clockHour, clockMinute, now);
  const endText = plannedEnd
    ? new Intl.DateTimeFormat(lang, plannedEnd.toDateString() === new Date(now).toDateString() ? { timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' }).format(plannedEnd)
    : '';

  const start = async () => {
    if (plannedEnd === null) {
      setError(mode === 'timer' ? t.invalidTimer : t.invalidPlannedEnd);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await postSessionAction(campaignId, { action: 'start', plannedEndAt: plannedEnd?.toISOString() });
      if (resume && fightHref) {
        const resumed = await resumeEncounter(campaignId, resume).then(
          () => true,
          (err: unknown) => {
            // The session runs: the reloaded page says why the fight doesn't
            console.error('[sessions] Resuming the fight failed:', err);
            queueToast(encounterErrorText(err, t.resumeFailed), encounterErrorTone(err));
            return false;
          },
        );
        if (resumed) {
          window.location.assign(fightHref);
          return;
        }
      }
      window.location.reload();
      return;
    } catch (err) {
      console.error('[sessions] Starting the session failed:', err);
      setError(shownMessage(err, t.networkError));
    }
    setBusy(false);
  };

  const close = () => {
    if (!busy) setOpen(false);
  };

  return (
    <Dialog
      open={open}
      frame
      icon="clock"
      title={t.startTitle}
      description={t.startIntro}
      onClose={close}
      closeLabel={t.close}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={close} disabled={busy}>
            {t.cancel}
          </Button>
          <Button variant="primary" size="sm" icon="check" busy={busy} onClick={() => void start()}>
            {t.confirm}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Artwork id="event-session" sizes="32rem" className="realm-event-art max-w-xs" brush />
        <SegmentedControl<Mode>
          className="w-full [&>*]:flex-1"
          options={[
            { value: 'clock', label: t.modeClock },
            { value: 'timer', label: t.modeTimer },
            { value: 'open', label: t.modeOpen },
          ]}
          value={mode}
          onChange={(value) => {
            setMode(value);
            setError(null);
          }}
        />

        {mode === 'timer' && (
          <div className="flex items-start justify-center gap-3">
            <label className="flex flex-col items-center gap-1.5">
              <input
                className="realm-input realm-time-digits font-serif"
                inputMode="numeric"
                autoComplete="off"
                maxLength={2}
                value={hours === null ? '' : pad(hours)}
                onChange={(event) => setHours(parseDigits(event.target.value, 24))}
                onFocus={(event) => event.target.select()}
                aria-label={t.hoursLabel}
              />
              <span className="text-2xs text-fg-muted">{t.hoursLabel}</span>
            </label>
            <span className="realm-time-divider" aria-hidden="true" />
            <label className="flex flex-col items-center gap-1.5">
              <input
                className="realm-input realm-time-digits font-serif"
                inputMode="numeric"
                autoComplete="off"
                maxLength={2}
                value={minutes === null ? '' : pad(minutes)}
                onChange={(event) => setMinutes(parseDigits(event.target.value, 59))}
                onFocus={(event) => event.target.select()}
                aria-label={t.minutesLabel}
              />
              <span className="text-2xs text-fg-muted">{t.minutesLabel}</span>
            </label>
          </div>
        )}

        {mode === 'clock' && (
          <div className="space-y-4">
            <div className="flex items-center justify-center gap-1" role="group" aria-label={t.clockLabel}>
              <button type="button" className="realm-time-part font-serif" aria-pressed={part === 'hour'} aria-label={t.hour} onClick={() => setPart('hour')}>
                {pad(clockHour)}
              </button>
              <span className="font-serif text-4xl text-fg-muted" aria-hidden="true">
                :
              </span>
              <button type="button" className="realm-time-part font-serif" aria-pressed={part === 'minute'} aria-label={t.minute} onClick={() => setPart('minute')}>
                {pad(clockMinute)}
              </button>
            </div>
            <p className="text-center text-2xs text-fg-muted">{part === 'hour' ? t.clockHours : t.clockMinutes}</p>
            <ClockDial
              part={part}
              hour={clockHour}
              minute={clockMinute}
              label={part === 'hour' ? t.clockHours : t.clockMinutes}
              onChange={(value) => (part === 'hour' ? setClockHour(value) : setClockMinute(value))}
              onHourDone={() => setPart('minute')}
            />
            <div className="space-y-1">
              <label htmlFor={dateId} className="text-xs font-semibold text-fg-secondary">
                {t.dateLabel}
              </label>
              <div className="flex items-center gap-2">
                <input id={dateId} type="date" className="realm-input" value={date} onChange={(event) => setDate(event.target.value)} />
                {date && (
                  <button type="button" className="realm-drawer__close" onClick={() => setDate('')} aria-label={t.cancel}>
                    <Icon name="close" />
                  </button>
                )}
              </div>
              <p className="text-2xs text-fg-muted">{t.dateHint}</p>
            </div>
          </div>
        )}

        {mode === 'open' && <p className="text-sm text-fg-secondary">{t.openHint}</p>}

        {plannedEnd && (
          <p className="flex items-center justify-center gap-1.5 text-sm text-fg-secondary">
            <Icon name="flag" className="text-gold" />
            {formatMessage(t.endsAt, { time: endText })}
          </p>
        )}

        {paused.length === 1 && (
          <Checkbox checked={resume === paused[0].id} onChange={(on) => setResume(on ? paused[0].id : '')} label={formatMessage(t.resumeFight, { title: paused[0].title })} description={t.resumeFightHint} />
        )}
        {paused.length > 1 && (
          <SelectField<string>
            label={t.resumeChoice}
            value={resume}
            options={[{ value: '', label: t.resumeNone }, ...paused.map((item) => ({ value: item.id, label: item.title }))]}
            onChange={setResume}
            hint={t.resumeFightHint}
          />
        )}

        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Dialog>
  );
}
