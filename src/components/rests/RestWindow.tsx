/**
 * The window of the group's rest (plan 20261229_plan_shared_rest.md). A DM
 * role sets the time in the game and how long the rest takes, everyone sees
 * the day, what the rest brings to whom and who is ready. Once it starts the
 * time passes before everybody's eyes, then each player recovers on their
 * own and DM roles see whose sheet holds the rest.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import { useCalendar } from '../calendar/useCalendar';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/rests';
import '../../i18n/parts/world';
import { defaultCalendar } from '../../lib/calendar';
import { dayPartOf, type GameMoment } from '../../lib/calendar/time';
import { saveCalendar } from '../../lib/calendar/store';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { resting, type OpenRest } from '../../lib/rests/openRest';
import { sealRestPlan } from '../../lib/rests/seal';
import { RestChanged, sendRestAction } from '../../lib/rests/wire';
import { showToast } from '../../lib/ui/toast';
import RecoveryLink, { type Recovery } from './RecoveryLink';
import RestPreparing from './RestPreparing';
import RestPassing from './RestPassing';
import RestRecovery from './RestRecovery';
import RestRoster from './RestRoster';
import { dateText, restEnd, spanText } from './restTime';
import TimeQuestion from './TimeQuestion';
import { useRestPeople } from './useRestPeople';
import { useStartFocus } from './useStartFocus';
import styles from '../../styles/rest.late.css?url';

export { styles };

export interface OwnCharacter {
  id: string;
  publicId: string;
}

export interface RestWindowProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  isDm: boolean;
  /** The reader's own characters */
  own: readonly OwnCharacter[];
  /** null while a DM role is about to open one */
  rest: OpenRest | null;
  /** The reader saw it start: the time passes. Whoever comes later sees only the result */
  live: boolean;
  fights: boolean;
  onSheet: boolean;
  /** A DM role opened a rest with this id */
  onOpened: (id: string) => void;
  onReload: () => Promise<void>;
  onClose: () => void;
}

/** Someone rests in the evening and at night for long, by day for short */
const firstLength = (time: number) => (time >= 18 * 60 || time < 5 * 60 ? 8 * 60 : 60);

export default function RestWindow(props: RestWindowProps) {
  const { lang, userId, campaignId, keys, identity, isDm, own, rest, live, fights, onSheet, onOpened, onReload, onClose } = props;
  const dictionary = getTranslations(lang);
  const t = dictionary.rests;
  const { calendar, clock, setClock } = useCalendar(campaignId, keys, identity);
  const people = useRestPeople(campaignId, keys);
  /** Closed for the reader; the link of an own sheet stays until its last die is stored */
  const [closed, setClosed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [passed, setPassed] = useState(!live);
  /** The time that passes went by midnight */
  const [turned, setTurned] = useState(false);
  const onNextDay = useCallback(() => setTurned(true), []);
  const [recovered, setRecovered] = useState(0);
  const [recoveries, setRecoveries] = useState<Readonly<Record<string, Recovery>>>({});
  const started = rest?.startedAt != null;
  const begin = useStartFocus<HTMLDivElement>(!rest || started);
  const dates = useMemo(() => ({ calendar: calendar?.payload ?? null, formats: dictionary.calendar.formats }), [calendar, dictionary]);

  const failed = useCallback(
    (err: unknown) => {
      if (!(err instanceof RestChanged)) console.error('[rests] A step of the rest failed:', err);
      showToast(err instanceof RestChanged ? t.changed : t.failed, err instanceof RestChanged ? 'info' : 'danger');
      void onReload();
    },
    [onReload, t],
  );

  /** What the clock in the game shows from now on */
  const saveMoment = async (moment: GameMoment, rested?: { party?: string }) => {
    const base = clock?.payload ?? { ...defaultCalendar(lang), clockOnly: true as const };
    setClock(await saveCalendar(campaignId, { ...base, current: moment.date, time: moment.time, ...(rested && !base.clockOnly ? { longRest: { ...moment, ...(rested.party ? { party: rested.party } : {}) } } : {}) }, clock ?? null, keys, identity));
  };

  const opening = useRef(false);
  const open = async (time: number) => {
    if (opening.current) return;
    opening.current = true;
    const id = crypto.randomUUID();
    const date = (clock?.payload ?? defaultCalendar(lang)).current;
    try {
      await sendRestAction(campaignId, { action: 'open', id, plan: await sealRestPlan(keys, id, { v: 1, minutes: firstLength(time), from: { date, time } }) });
      onOpened(id);
      await onReload();
    } catch (err) {
      // Another DM role was faster: theirs shows
      failed(err);
      if (!(err instanceof RestChanged)) onClose();
    } finally {
      opening.current = false;
    }
  };
  const openLatest = useRef(open);
  openLatest.current = open;
  const known = clock?.payload.time;
  useEffect(() => {
    if (!rest && isDm && clock !== undefined && known !== undefined) void openLatest.current(known);
  }, [rest, isDm, clock, known]);

  /** Said once, the time stays in the calendar, whether the group rests or not */
  const answerFirst = async (time: number) => {
    setBusy(true);
    try {
      await saveMoment({ date: (clock?.payload ?? defaultCalendar(lang)).current, time });
    } catch (err) {
      console.error('[rests] Saving the time in the game failed:', err);
      showToast(t.ask.failed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  // Own characters that rest, each with a link to its sheet from the start on
  const mine = rest && started ? own.filter(({ id }) => resting(rest).some(({ characterId }) => characterId === id)) : [];
  const onRecovery = useCallback((characterId: string, recovery: Recovery) => setRecoveries((now) => ({ ...now, [characterId]: recovery })), []);
  const stored = mine.every(({ id }) => recoveries[id]?.idle ?? true);
  const gone = useRef(onClose);
  gone.current = onClose;
  useEffect(() => {
    if (closed && stored) gone.current();
  }, [closed, stored]);
  const close = () => setClosed(true);

  const current = mine[recovered];
  const day = rest ? dateText(dates, rest.plan.from) : dates.calendar && dateText(dates, { date: dates.calendar.current, time: 0 });
  if (rest && !started) return <RestPreparing key={rest.id} {...props} rest={rest} dates={dates} people={people} open={!closed} onMoment={saveMoment} onFailed={failed} onClose={close} />;

  const links = mine.map(({ id }) => <RecoveryLink key={id} lang={lang} campaignId={campaignId} keys={keys} identity={identity} characterId={id} taken={rest?.characters.find(({ characterId }) => characterId === id)?.taken ?? false} fights={fights} onChange={onRecovery} />);
  const after = rest && started && dates.calendar ? dateText(dates, restEnd(dates.calendar, rest.plan)) : null;
  return (
    <>
      {links}
      <Dialog open={!closed} size="lg" title={(started && (passed || turned) ? after : day) ?? t.title} description={started && rest ? spanText(rest.plan, dates, lang, t) : known === undefined ? t.noTimeYet : t.dayParts[dayPartOf(known)]} onClose={close} closeLabel={t.close}>
        <div ref={begin} tabIndex={-1} className="outline-none">
        {!rest ? (
          clock !== undefined && known === undefined && isDm && <TimeQuestion time={null} busy={busy} onAnswer={(time) => void answerFirst(time)} t={t} />
        ) : !passed ? (
          <RestPassing
            rest={rest}
            people={people}
            dates={dates}
            onNextDay={onNextDay}
            onDone={() => {
              if (mine.length === 0 && !isDm) close();
              else setPassed(true);
            }}
            t={t}
          />
        ) : current ? (
          <RestRecovery
            key={current.id}
            lang={lang}
            userId={userId}
            campaignId={campaignId}
            identity={identity}
            rest={rest}
            character={current}
            person={people?.find(({ id }) => id === current.id)}
            gains={rest.characters.find(({ characterId }) => characterId === current.id)?.gains ?? null}
            recovery={recoveries[current.id]}
            onSheet={onSheet}
            onDone={() => {
              if (recovered + 1 < mine.length || isDm) setRecovered(recovered + 1);
              else close();
            }}
          />
        ) : (
          <>
            <RestRoster rest={rest} people={people} t={t} />
            <p className="mt-5 text-center">
              <Button variant="primary" className="w-full max-w-80" onClick={close}>
                {t.after.done}
              </Button>
            </p>
          </>
        )}
        </div>
      </Dialog>
    </>
  );
}
