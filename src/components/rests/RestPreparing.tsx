/**
 * The window before the rest starts (RestWindow.tsx): DM roles set the time
 * in the game, the length and who comes along; players see it change and say
 * that they are ready.
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import SelectField from '../base/SelectField';
import { usePartyData } from '../campaign/workspace/usePartyData';
import { getTranslations } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/rests';
import { DAY_MINUTES } from '../../lib/calendar';
import { REST_MINUTES, addMinutes, dayPartOf, restOfLength, tooSoonAfter, type GameMoment } from '../../lib/calendar/time';
import { useRunningFight } from '../../lib/encounters/useRunningFight';
import { resting, type OpenRest } from '../../lib/rests/openRest';
import { loadRestNpcs, restNpcs, travelsAlong, type RestNpc } from '../../lib/rests/npcs';
import { placeByDm, placeOwn } from '../../lib/rests/publish';
import { RestChanged, fetchRests, sendRestAction } from '../../lib/rests/wire';
import { lengthText } from '../../lib/rests/texts';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import DayBar, { useShownDay } from './DayBar';
import RestList from './RestList';
import RestSetting from './RestSetting';
import { crossesMidnight, dateText, spanText, type RestDates } from './restTime';
import type { RestWindowProps } from './RestWindow';
import TimeQuestion from './TimeQuestion';
import { useRestLead } from './useRestLead';
import { useStartFocus } from './useStartFocus';
import type { RestPerson } from './useRestPeople';

interface RestPreparingProps extends Pick<RestWindowProps, 'lang' | 'campaignId' | 'keys' | 'identity' | 'isDm' | 'own' | 'fights' | 'onReload'> {
  rest: OpenRest;
  dates: RestDates;
  people: readonly RestPerson[] | null;
  open: boolean;
  /** `rested`: a Long Rest of this group, or of everyone, ends at that moment */
  onMoment: (moment: GameMoment, rested?: { party?: string }) => Promise<void>;
  onFailed: (err: unknown) => void;
  onClose: () => void;
}

export default function RestPreparing({ lang, campaignId, keys, identity, isDm, own, fights, onReload, rest, dates, people, open, onMoment, onFailed, onClose }: RestPreparingProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.rests;
  const lead = useRestLead({ campaignId, keys, rest, onFailed: (changed) => onFailed(changed ? new RestChanged() : new Error('revise')), onSilence: () => showToast(t.startSilent, 'warning') });
  const { plan } = lead;
  const fighting = useRunningFight(isDm && fights ? campaignId : null, identity).loaded?.encounter != null;
  const begin = useStartFocus<HTMLDivElement>();
  const [asking, setAsking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const parties = usePartyData(campaignId, identity, lang);
  const [next, setNext] = useShownDay(crossesMidnight(plan));
  const kind = restOfLength(plan.minutes);
  const characters = useMemo(() => resting(rest), [rest]);
  const ready = characters.filter(({ place }) => place !== 'waiting').length;
  const mine = characters.filter(({ characterId }) => own.some(({ id }) => id === characterId));
  const allReady = mine.length > 0 && mine.every(({ place }) => place === 'ready');
  const reader = { campaignId, keys, identity };
  /** DM roles only: players never learn that an NPC is with them */
  const [npcs, setNpcs] = useState<readonly RestNpc[]>([]);
  const [staying, setStaying] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!isDm) return;
    let active = true;
    loadRestNpcs(campaignId, keys, identity)
      .then((loaded) => active && setNpcs(loaded))
      .catch((err: unknown) => console.error('[rests] Loading the NPCs failed:', err));
    return () => {
      active = false;
    };
  }, [isDm, campaignId, keys, identity]);
  const companions = useMemo(() => {
    const along = travelsAlong(parties.parties, parties.memberships, plan.party, new Set(characters.map(({ characterId }) => characterId)));
    return npcs.filter(({ id }) => along.has(id));
  }, [npcs, parties.parties, parties.memberships, plan.party, characters]);
  const along = companions.filter(({ id }) => !staying.has(id));
  const namesOf = (list: readonly RestNpc[]) => new Intl.ListFormat(lang, { type: 'conjunction' }).format(list.map(({ name }) => name ?? t.unnamed));
  const restCompanions = async () => {
    if (along.length === 0) return;
    const { last } = await fetchRests(campaignId);
    const at = last?.id === rest.id && last.startedAt ? Date.parse(last.startedAt) : null;
    if (at === null) throw new Error('the rest did not begin');
    const { failed, unconfirmed } = await restNpcs(campaignId, along.map(({ id }) => id), { id: rest.id, at, minutes: plan.minutes }, keys, identity);
    // Stays until it is closed: it says what to do
    if (unconfirmed.length > 0) {
      const left = along.filter(({ id }) => unconfirmed.includes(id));
      const { namedWithDoubts } = await import('../campaign/former/npcDoubts');
      const doubted = await namedWithDoubts(campaignId, left.map(({ id, name }) => ({ id, name: name ?? t.unnamed })), keys, identity, dictionary, lang);
      showToast(doubted ? formatMessage(t.npcs.doubted, { names: doubted }) : formatMessage(t.npcs.unconfirmed, { names: namesOf(left) }), 'warning', 0);
    }
    if (failed.length > 0) throw new Error(`${failed.length} not stored`);
  };

  const step = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
      await onReload();
    } catch (err) {
      onFailed(err);
    } finally {
      setBusy(false);
    }
  };
  const start = async () => {
    setBusy(true);
    try {
      await lead.start();
    } catch {
      // useRestLead said so
      setBusy(false);
      return;
    }
    // The rest counts from here on; the clock follows it
    const end = dates.calendar ? addMinutes(dates.calendar, plan.from, plan.minutes) : { date: plan.from.date, time: (plan.from.time + plan.minutes) % DAY_MINUTES };
    await Promise.all([
      onMoment(end, kind === 'long' ? { party: plan.party } : undefined).catch((err: unknown) => {
        console.error('[rests] Moving the time in the game on failed:', err);
        showToast(t.clockFailed, 'danger');
      }),
      restCompanions().catch((err: unknown) => {
        console.error('[rests] The NPCs could not rest:', err);
        showToast(t.npcs.failed, 'danger');
      }),
      onReload(),
    ]);
  };
  const answer = async (time: number) => {
    setBusy(true);
    try {
      const from = { date: plan.from.date, time };
      await onMoment(from);
      lead.change({ ...plan, from });
      setAsking(false);
    } catch (err) {
      console.error('[rests] Saving the time in the game failed:', err);
      showToast(t.ask.failed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const shownFrom = next && dates.calendar ? addMinutes(dates.calendar, plan.from, DAY_MINUTES) : plan.from;
  const title = dateText(dates, shownFrom) ?? (next ? t.nextDay : t.title);
  const span = kind ? spanText(plan, dates, lang, t) : plan.minutes > REST_MINUTES.max ? t.tooLong : t.tooShort;
  const since = kind === 'long' && dates.calendar ? tooSoonAfter(dates.calendar, plan.from, plan.party) : null;
  const partyOf = (characterId: string) => parties.memberships.some((membership) => membership.partyId === plan.party && membership.characterId === characterId && membership.status === 'active');
  const all = people?.filter(({ id }) => !plan.party || partyOf(id)) ?? [];
  const groups = parties.parties.filter((party) => party.cast === 'pc' && parties.memberships.some((membership) => membership.partyId === party.id && membership.status === 'active'));

  return (
    <Dialog keepsInput open={open} size="lg" title={title} description={next ? t.intoNextDay : t.dayParts[dayPartOf(plan.from.time)]} onClose={onClose} closeLabel={t.close}>
      <div ref={begin} tabIndex={-1} className="space-y-5 outline-none">
        <DayBar now={plan.from.time} minutes={asking || !kind ? 0 : plan.minutes} next={next} onDay={setNext} onChangeNow={isDm && !asking ? () => setAsking(true) : undefined} rest={kind ? `${t.kinds[kind]}: ${span}` : span} t={t} />
        {asking ? (
          <TimeQuestion time={plan.from.time} busy={busy} onAnswer={(time) => void answer(time)} onBack={() => setAsking(false)} t={t} />
        ) : (
          <div className={isDm ? 'grid gap-6 sm:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]' : 'mx-auto max-w-xl space-y-5'}>
            <div className="space-y-4">
              {isDm && <RestSetting from={plan.from.time} minutes={plan.minutes} onChange={(minutes) => lead.change({ ...plan, minutes })} t={t.setting} />}
              <div className="realm-surface px-4 py-3 text-center" aria-live="polite">
                <p className="font-serif text-2xl font-semibold text-heading">
                  {kind && <Icon name={kind === 'long' ? 'moon-star' : 'hourglass'} className="mr-2 inline-block align-[-0.15em] text-gold" />}
                  {t.kinds[kind ?? 'none']}
                </p>
                <p className="text-balance text-sm text-fg">{span}</p>
              </div>
              {isDm && kind === 'short' && plan.minutes > REST_MINUTES.min && <p className="text-2xs text-fg-muted">{t.houseRule}</p>}
              {isDm && since !== null && <p className="text-xs text-fg">{since < 1 ? t.tooSoonNow : formatMessage(t.tooSoon, { length: lengthText(since, lang) })}</p>}
            </div>
            <div className="min-w-0 space-y-3">
              <h3 className="font-serif text-2xl font-medium text-heading">{t.brings}</h3>
              <RestList characters={characters} people={people} minutes={plan.minutes} lang={lang} dictionary={dictionary} />
              {isDm ? (
                <>
                  {along.length > 0 && <p className="text-sm text-fg-secondary">{formatMessage(t.npcs.along, { names: namesOf(along) })}</p>}
                  {adding && (
                    <div className="realm-surface space-y-3 px-4 py-3">
                      {groups.length > 1 && (
                        <SelectField
                          label={t.setting.party}
                          value={plan.party ?? ''}
                          options={[{ value: '', label: t.setting.everyone }, ...groups.map((party) => ({ value: party.id, label: parties.nameOf(party.name) }))]}
                          onChange={(party) => {
                            const { party: _before, ...rest } = plan;
                            lead.change({ ...rest, ...(party ? { party } : {}) });
                          }}
                        />
                      )}
                      <div className="grid gap-x-5 gap-y-2 sm:grid-cols-2">
                        {all.map(({ id, card, record }) => (
                          <Checkbox key={id} label={card?.name ?? t.unnamed} checked={characters.some(({ characterId }) => characterId === id)} onChange={(along) => void step(() => placeByDm(reader, rest, record, along))} />
                        ))}
                        {companions.map(({ id, name }) => (
                          <Checkbox
                            key={id}
                            label={formatMessage(t.npcs.one, { name: name ?? t.unnamed })}
                            checked={!staying.has(id)}
                            onChange={(rests) => setStaying((now) => new Set(rests ? [...now].filter((other) => other !== id) : [...now, id]))}
                          />
                        ))}
                      </div>
                      <p className="text-2xs text-fg-muted">{t.addHint}</p>
                    </div>
                  )}
                  <Button variant="ghost" icon={adding ? 'check' : 'user-plus'} aria-expanded={adding} onClick={() => setAdding(!adding)}>
                    {adding ? t.addDone : t.add}
                  </Button>
                  {fighting && (
                    <Alert tone="warning" title={t.fight.title}>
                      {t.fight.text}
                    </Alert>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-3 max-sm:flex-col-reverse">
                    <Button
                      variant="danger"
                      disabled={busy}
                      onClick={() =>
                        void step(async () => {
                          await sendRestAction(campaignId, { action: 'cancel', id: rest.id });
                          onClose();
                        })
                      }
                    >
                      {t.cancel}
                    </Button>
                    <Button variant="primary" className="max-sm:w-full" busy={busy} disabled={!kind || characters.length === 0} onClick={() => void start()}>
                      {characters.length === 0 ? t.startNobody : formatMessage(t.start, { ready, count: characters.length })}
                    </Button>
                  </div>
                </>
              ) : (
                mine.length > 0 && (
                  <div className="flex flex-col items-center gap-1 text-center">
                    {!allReady && (
                      <Button variant="primary" className="w-full max-w-80" busy={busy} onClick={() => void step(async () => void (await Promise.all(mine.map(({ characterId }) => placeOwn(reader, rest, characterId, 'ready')))))}>
                        {t.ready}
                      </Button>
                    )}
                    <p className="text-sm text-fg-secondary">
                      {allReady && `${t.isReady} `}
                      {t.leads}
                    </p>
                    {allReady && (
                      <Button variant="ghost" size="sm" busy={busy} onClick={() => void step(async () => void (await Promise.all(mine.map(({ characterId }) => placeOwn(reader, rest, characterId, 'waiting')))))}>
                        {t.notReady}
                      </Button>
                    )}
                  </div>
                )
              )}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
