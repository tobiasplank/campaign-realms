/**
 * SessionStartDialog: DM roles choose how a play session ends before it
 * starts (phase S), and change it while it runs ("Change play time", also to
 * an earlier end). Opened through window events (campaignEvents.ts).
 *
 * - Until a time: optional date and a clock dial (hour, then minute).
 * - For a while: two large fields for hours and minutes (02 | 30 for 2.5 h).
 * - Open end: no planned end; it can still be set while the session runs.
 *
 * Paused fights can go on with the session (plan
 * 20261221_plan_next_stage/02_interface_polish.md, 4.4), once the vault is
 * unlocked in this tab (their titles are encrypted).
 */
import { useEffect, useId, useRef, useState } from 'react';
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
import { endFromClock, endFromTimer, remainingParts, suggestedClock, validPlannedEnd, type RunningSession } from '../../../lib/campaign/sessionTimer';
import { formatMessage } from '../../../lib/ui/format';
import { postSessionAction } from '../../../lib/campaign/sessionsClient';
import { shownMessage } from '../../../lib/ui/serverMessage';
import { loadIdentityState } from '../../../lib/crypto/identity';
import { encounterErrorText, encounterErrorTone, loadRunningEncounter } from '../../../lib/encounters/client';
import { resumeEncounter } from '../../../lib/encounters/sending';
import { loadEncounterTitles } from '../../../lib/encounters/titles';
import { queueToast } from '../../../lib/ui/toast';
import { OPEN_SESSION_PLAN_EVENT, OPEN_SESSION_START_EVENT, SESSION_CHANGED_EVENT } from '../../../lib/ui/campaignEvents';
import { ClockField, DigitField, type DialPart } from './TimeFields';

type Mode = 'clock' | 'timer' | 'open';

interface Props {
  campaignId: string;
  lang: Locale;
  userId?: string;
  /** The fight page; missing while the encounters module is off */
  fightHref?: string;
  /** The running session: the dialog changes its planned end instead of starting one */
  running?: RunningSession;
  /** The planned end of the running session is stored */
  onChanged?: () => Promise<void>;
}

/** A paused fight the session can go on with */
interface Resumable {
  id: string;
  title: string;
}

/** Default timer length and default distance of the clock time from now */
const DEFAULT_HOURS = 3;
/** Minutes from now a running session is offered when it has no end ahead */
const MORE_MINUTES = 30;

export default function SessionStartDialog({ campaignId, lang, userId, fightHref, running, onChanged }: Props) {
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

  const current = useRef(running);
  useEffect(() => {
    current.current = running;
  });
  const event = running ? OPEN_SESSION_PLAN_EVENT : OPEN_SESSION_START_EVENT;

  useEffect(() => {
    const show = () => {
      const time = Date.now();
      const session = current.current;
      // Starts at the default length from now, or with the end the running session has
      const clock = suggestedClock(session?.plannedEndAt ?? null, time, session ? MORE_MINUTES : DEFAULT_HOURS * 60);
      setClockHour(clock.hour);
      setClockMinute(clock.minute);
      if (session) {
        const left = remainingParts(session.plannedEndAt ? Math.max(Date.parse(session.plannedEndAt) - time, 0) : 0);
        setMode('clock');
        setHours(left.totalMinutes > 0 ? left.hours : 0);
        setMinutes(left.totalMinutes > 0 ? left.minutes : MORE_MINUTES);
      }
      setPart('hour');
      setError(null);
      setNow(time);
      setOpen(true);
    };
    window.addEventListener(event, show);
    return () => window.removeEventListener(event, show);
  }, [event]);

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
    mode === 'open' ? undefined : mode === 'timer' ? endFromTimer(hours ?? 0, minutes ?? 0, now) : endFromClock(date, clockHour, clockMinute, now, running?.plannedEndAt);
  const endText = plannedEnd
    ? new Intl.DateTimeFormat(lang, plannedEnd.toDateString() === new Date(now).toDateString() ? { timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' }).format(plannedEnd)
    : '';

  const shortTime = (iso: string) => new Intl.DateTimeFormat(lang, { timeStyle: 'short' }).format(new Date(iso));
  const planText = running && (running.plannedEndAt ? formatMessage(t.changeIntro, { start: shortTime(running.startedAt), end: shortTime(running.plannedEndAt) }) : formatMessage(t.changeIntroOpen, { start: shortTime(running.startedAt) }));

  const save = async () => {
    if (plannedEnd === null) {
      setError(mode === 'timer' ? t.invalidTimer : t.invalidPlannedEnd);
      return;
    }
    if (running && plannedEnd && !validPlannedEnd(plannedEnd.toISOString(), Date.parse(running.startedAt), Date.now())) {
      setError(t.invalidPlannedEnd);
      return;
    }
    setBusy(true);
    setError(null);
    if (running) {
      try {
        await postSessionAction(campaignId, { action: 'plan', plannedEndAt: plannedEnd?.toISOString() ?? null });
        setOpen(false);
        window.dispatchEvent(new Event(SESSION_CHANGED_EVENT));
        await onChanged?.();
      } catch (err) {
        console.error('[sessions] Changing the planned end failed:', err);
        setError(shownMessage(err, t.networkError));
      }
      setBusy(false);
      return;
    }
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
      icon="clock"
      title={running ? t.changePlan : t.startTitle}
      description={running ? planText : t.startIntro}
      onClose={close}
      closeLabel={t.close}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={close} disabled={busy}>
            {t.cancel}
          </Button>
          <Button variant="primary" size="sm" icon="check" busy={busy} onClick={() => void save()}>
            {running ? t.savePlan : t.confirm}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {!running && <Artwork id="event-session" sizes="32rem" className="realm-event-art max-w-xs" brush />}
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
            <DigitField label={t.hoursLabel} value={hours} max={24} onChange={setHours} />
            <DigitField label={t.minutesLabel} value={minutes} max={59} onChange={setMinutes} />
          </div>
        )}

        {mode === 'clock' && (
          <div className="space-y-4">
            <ClockField
              hour={clockHour}
              minute={clockMinute}
              part={part}
              onPart={setPart}
              onChange={(hour, minute) => {
                setClockHour(hour);
                setClockMinute(minute);
              }}
              labels={t}
            />
            {/* A running session ends within a day of its start, so the time says it all */}
            {!running && <div className="space-y-1">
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
            </div>}
          </div>
        )}

        {mode === 'open' && <p className="text-sm text-fg-secondary">{t.openHint}</p>}
        {mode === 'timer' && running && <p className="text-center text-2xs text-fg-muted">{t.fromNow}</p>}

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
