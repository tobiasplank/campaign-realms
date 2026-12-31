/**
 * Deleting a past fight (plan 20261221_plan_next_stage/02_interface_polish.md,
 * phase 3). Hit points are booked by the player's device, so the dialog first
 * asks the server who has taken over the result. For everyone missing it
 * shows the values now and after the fight, which a DM role hands over with
 * one click or changes first; the fight goes once nobody is missing, or
 * after a second question without them.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ConfirmDialog from '../base/ConfirmDialog';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import type { Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import '../../i18n/parts/vocabulary';
import type { TranslationDictionary } from '../../i18n/en';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { encounterErrorText, encounterErrorTone } from '../../lib/encounters/client';
import { deleteEncounter, handOverResult, loadBookings, type BookingState, type FightBookings, type PastFight } from '../../lib/encounters/pastFights';
import { loadPeople, type Person } from '../../lib/encounters/openValues';
import { EMPTY_FORM, handedOver, readAgain, stillSeen, type HandOverForm } from '../../lib/encounters/handOverForm';
import { FightTooLongError } from '../../lib/encounters/handedPacking';
import { changedFields, resultRequest, type ResultField, type ResultValues } from '../../lib/encounters/result';
import { EXHAUSTION_MAX, TOGGLE_CONDITIONS } from '../../lib/play/conditions';
import { envelopeFor } from '../../lib/play/requests';
import { PLAY_LIMITS } from '../../lib/play/state';
import { useRealtime } from '../../lib/realtime/useRealtime';
import type { ContentSource } from '../../lib/rules/srd521/content';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import CombatantAvatar from './CombatantAvatar';
import type { CharacterPicture } from './useCharacterPortraits';
import '../../styles/play.css';
import '../../styles/fight.css';

const BOOKING_TABLES = ['campaign_encounter_bookings'] as const;

interface DeleteFightDialogProps {
  dictionary: TranslationDictionary;
  lang: Locale;
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  sources: readonly ContentSource[];
  portraits: ReadonlyMap<string, CharacterPicture>;
  fight: PastFight;
  title: string;
  /** Only hands the values over; the fight stays */
  handover?: true;
  /** The next fight waits for these values: starts it, handed over or not; closing doesn't */
  onStart?: () => void;
  onClose: () => void;
  onDeleted: () => void;
}

export default function DeleteFightDialog(props: DeleteFightDialogProps) {
  const { dictionary, lang, campaignId, portraits, fight, title, handover, onStart, onClose, onDeleted } = props;
  const t = dictionary.encounters.manage;
  const [bookings, setBookings] = useState<FightBookings | null>(null);
  const [form, setForm] = useState<HandOverForm<Person>>(EMPTY_FORM);
  const { people, changed, renewed } = form;
  const [failed, setFailed] = useState(false);
  /** Changed too often in this fight for one request; their own device still takes it over */
  const [tooLong, setTooLong] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  // Characters this dialog shows: everyone who was missing when it opened stays listed
  const [listed, setListed] = useState<readonly string[]>([]);

  const load = useCallback(() => {
    loadBookings(campaignId, fight.id)
      .then((result) => {
        setBookings(result);
        const missing = result.bookings.filter((item) => item.state === 'missing').map((item) => item.characterId);
        setListed((before) => [...before, ...missing.filter((id) => !before.includes(id))]);
      })
      .catch((err: unknown) => {
        console.error('[encounters] Checking the confirmations failed:', err);
        setFailed(true);
      });
  }, [campaignId, fight.id]);
  useEffect(load, [load]);
  useRealtime(campaignId, BOOKING_TABLES, load, { throttleMs: 500 });

  const wanted = listed.join(' ');
  useEffect(() => {
    if (!wanted) return;
    let active = true;
    loadPeople(props, fight, wanted.split(' '))
      .then((result) => active && setForm((before) => readAgain(before, result)))
      .catch((err: unknown) => {
        console.error('[encounters] Reading the values after the fight failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once for the characters that are missing; a DM role decides on what it saw
  }, [campaignId, fight.id, wanted]);

  const stateOf = (id: string): BookingState => bookings?.bookings.find((item) => item.characterId === id)?.state ?? 'booked';
  const missing = listed.filter((id) => stateOf(id) === 'missing');
  const nameOf = (id: string) => people?.get(id)?.name || dictionary.encounters.unknownParticipant;
  const list = useMemo(() => new Intl.ListFormat(lang, { type: 'conjunction' }), [lang]);
  const names = (ids: readonly string[]) => list.format(ids.map(nameOf));
  const ready = bookings !== null && (listed.length === 0 || people !== null);

  const take = async (ids: readonly string[]) => {
    if (!bookings) return;
    setBusy(true);
    // The sheet goes on while the dialog is open (a trap, a rest, the next fight): what the DM role saw has to be what is there
    const fresh = await loadPeople(props, fight, listed).catch((err: unknown) => {
      console.error('[encounters] Reading the values again failed:', err);
      return null;
    });
    if (!fresh) {
      showToast(t.readFailed, 'danger');
      setBusy(false);
      return;
    }
    setForm((before) => readAgain(before, fresh));
    for (const id of ids) {
      const values = fresh.get(id)?.values;
      if (!values || !stillSeen(form, fresh, id)) continue;
      try {
        const body = resultRequest(values.result, fight.id, bookings.lastSeq, changed.get(id) ?? values.result.after, Date.now());
        await handOverResult(campaignId, fight.id, id, await envelopeFor(values.key.key, id, values.key.keyVersion, body));
        setForm((before) => handedOver(before, id));
      } catch (err) {
        if (err instanceof FightTooLongError) {
          setTooLong((before) => new Set(before).add(id));
          continue;
        }
        console.error('[encounters] Handing over the values failed:', err);
        showToast(encounterErrorText(err, formatMessage(t.takeFailed, { name: nameOf(id) })), encounterErrorTone(err));
      }
    }
    setEditing(null);
    setBusy(false);
    load();
  };

  const remove = async (force: boolean) => {
    setBusy(true);
    try {
      if (await deleteEncounter(campaignId, fight.id, force)) {
        showToast(t.deleted);
        onDeleted();
        onClose();
        return;
      }
      // Somebody turned up missing since the check
      setAsking(false);
      load();
    } catch (err) {
      console.error('[encounters] Deleting the fight failed:', err);
      showToast(encounterErrorText(err, t.deleteFailed), encounterErrorTone(err));
    } finally {
      setBusy(false);
    }
  };

  if (asking) {
    const untracked = !bookings?.tracked;
    return (
      <ConfirmDialog
        open
        key="second"
        title={untracked ? t.forceUntrackedTitle : formatMessage(t.forceTitle, { names: names(missing) })}
        keepLabel={t.back}
        label={t.forceConfirm}
        closeLabel={dictionary.ui.close}
        busy={busy}
        onConfirm={() => void remove(true)}
        onClose={() => setAsking(false)}
      >
        {untracked ? t.forceUntrackedText : missing.length === 1 ? t.forceText.one : t.forceText.many}
      </ConfirmDialog>
    );
  }

  const readable = missing.filter((id) => people?.get(id)?.values && !tooLong.has(id));
  const open = ready && (missing.length > 0 || !bookings.tracked);
  return (
    <Dialog
      open
      key="first"
      unsaved={missing.some((id) => changed.has(id))}
      title={formatMessage(handover ? t.handover.title : t.deleteTitle, { title })}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          {!handover &&
            (open ? (
              <Button variant="danger" className="mr-auto" disabled={busy} onClick={() => setAsking(true)}>
                {t.force}
              </Button>
            ) : (
              <Button variant="danger" className="mr-auto" busy={busy} disabled={!ready} onClick={() => void remove(false)}>
                {t.delete}
              </Button>
            ))}
          <Button variant={open || handover ? 'secondary' : 'primary'} disabled={busy} onClick={onClose}>
            {handover && !onStart ? dictionary.ui.close : dictionary.ui.cancel}
          </Button>
          {readable.length > 0 && (
            <Button variant={onStart ? 'secondary' : 'primary'} busy={busy} onClick={() => void take(readable)}>
              {readable.length > 1 ? t.takeAll : t.take}
            </Button>
          )}
          {onStart && (
            <Button variant="primary" disabled={busy} onClick={onStart}>
              {t.handover.start}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {!handover && <p className="text-sm">{t.keeps}</p>}
        {failed ? (
          <Alert tone="danger">{t.checkFailed}</Alert>
        ) : !ready ? (
          <p className="flex items-center gap-2 text-sm text-fg-secondary" role="status">
            <Icon name="loader" className="animate-spin text-accent" />
            {t.checking}
          </p>
        ) : !bookings.tracked ? (
          <Alert tone="warning" title={t.untracked}>
            {t.untrackedHint}
          </Alert>
        ) : (
          listed.length > 0 && (
            <>
              {missing.length === 0 ? (
                <Alert tone="success">
                  {t.allDone} {!handover && t.allDoneHint}
                </Alert>
              ) : (
                <Alert tone="warning" title={formatMessage(missing.length === 1 ? t.missing.one : t.missing.many, { names: names(missing) })}>
                  {onStart ? (readable.length > 0 ? t.handover.startHint : '') : handover ? t.handover.hint : t.missingHint}
                </Alert>
              )}
              <ul className="realm-surface realm-list-rule realm-picture-rows realm-count-rows">
                {listed.map((id) => (
                  <PersonRow
                    key={id}
                    dictionary={dictionary}
                    id={id}
                    name={nameOf(id)}
                    person={people?.get(id)}
                    status={stateOf(id)}
                    portraits={portraits}
                    values={changed.get(id)}
                    renewed={renewed.has(id)}
                    tooLong={tooLong.has(id)}
                    editing={editing === id}
                    busy={busy}
                    onEdit={() => setEditing(editing === id ? null : id)}
                    onChange={(values) => setForm((before) => ({ ...before, changed: new Map(before.changed).set(id, values) }))}
                    onTake={readable.length > 1 ? () => void take([id]) : undefined}
                  />
                ))}
              </ul>
            </>
          )
        )}
      </div>
    </Dialog>
  );
}

interface PersonRowProps {
  dictionary: TranslationDictionary;
  id: string;
  name: string;
  person: Person | undefined;
  status: BookingState;
  portraits: ReadonlyMap<string, CharacterPicture>;
  /** Values the DM role changed before handing them over */
  values: ResultValues | undefined;
  /** The sheet changed since the DM role read it */
  renewed: boolean;
  tooLong: boolean;
  editing: boolean;
  busy: boolean;
  onEdit: () => void;
  onChange: (values: ResultValues) => void;
  /** Hands over this one alone; with only one left the window's button does */
  onTake: (() => void) | undefined;
}

function PersonRow({ dictionary, id, name, person, status, portraits, values, renewed, tooLong, editing, busy, onEdit, onChange, onTake }: PersonRowProps) {
  const t = dictionary.encounters.manage;
  const conditionNames = dictionary.vocabulary.conditions;
  const result = person?.values?.result;
  const after = values ?? result?.after;
  const labels: Record<ResultField, string> = { hp: t.hp, temp: t.temp, conditions: t.conditions, deathSaves: t.deathSaves, exhaustion: t.exhaustion };
  const show = (field: ResultField, from: ResultValues): string => {
    if (field === 'conditions') return from.conditions.map((item) => conditionNames[item]).join(', ') || t.noConditions;
    if (field === 'deathSaves') return formatMessage(t.deathSaveValues, { successes: from.successes, failures: from.failures });
    return String(from[field]);
  };
  const fields = result && after ? changedFields({ now: result.now, after }) : [];
  const open = status === 'missing';
  const lines = !open
    ? [status === 'waiting' ? formatMessage(t.waiting, { name }) : t.applied]
    : !result || !after
      ? [formatMessage(t.unreadable, { name })]
      : fields.length === 0
        ? [formatMessage(t.sameValues, { name })]
        : fields.map((field) => formatMessage(t.fieldChange, { field: labels[field], now: show(field, result.now), after: show(field, after) }));
  const change = formatMessage(t.changeNamed, { name });
  return (
    <li>
      <span className="realm-picture-rows__link">
        <CombatantAvatar combatant={{ kind: 'pc', side: 'players', image: null, characterId: id, health: 'unhurt' }} portraits={portraits} size="sm" plain className="realm-fight-portrait" />
        <span className="min-w-0 flex-1">
          <span className="realm-picture-rows__name">{name}</span>
          {lines.map((line) => (
            <span key={line} className={`realm-picture-rows__detail ${open ? '' : 'text-success'}`}>
              {line}
            </span>
          ))}
        </span>
      </span>
      {open && result && after && !tooLong && (
        <span className="ms-auto flex items-center gap-1">
          <Button className="realm-btn--icon" icon="pencil" aria-expanded={editing} aria-label={change} title={change} disabled={busy} onClick={onEdit} />
          {onTake && (
            <Button size="sm" disabled={busy} onClick={onTake}>
              {t.takeOne}
            </Button>
          )}
        </span>
      )}
      {open && result && after && (renewed || tooLong || editing) && (
        <div className="basis-full space-y-3 pb-2">
          {renewed && <Alert tone="warning">{formatMessage(t.renewed, { name })}</Alert>}
          {tooLong ? <Alert tone="warning">{formatMessage(t.tooLong, { name })}</Alert> : editing && <ValuesForm dictionary={dictionary} values={after} hpMax={result.hpMax} onChange={onChange} />}
        </div>
      )}
    </li>
  );
}

function ValuesForm({ dictionary, values, hpMax, onChange }: { dictionary: TranslationDictionary; values: ResultValues; hpMax: number; onChange: (values: ResultValues) => void }) {
  const t = dictionary.encounters.manage;
  const conditionNames = dictionary.vocabulary.conditions;
  const number = (field: 'hp' | 'temp' | 'successes' | 'failures' | 'exhaustion', label: string, max: number) => (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="realm-field-label">{label}</span>
      <NumberStepper
        value={values[field]}
        min={0}
        max={max}
        onChange={(value) => onChange({ ...values, [field]: value })}
        label={label}
        decreaseLabel={formatMessage(t.less, { name: label })}
        increaseLabel={formatMessage(t.more, { name: label })}
        typeable={field === 'hp' || field === 'temp'}
      />
    </div>
  );
  return (
    <div className="space-y-2">
      {number('hp', t.hp, hpMax)}
      {number('temp', t.temp, PLAY_LIMITS.hitPoints)}
      {values.hp === 0 && number('successes', t.successes, 3)}
      {values.hp === 0 && number('failures', t.failures, 3)}
      {number('exhaustion', t.exhaustion, EXHAUSTION_MAX)}
      <div role="group" aria-label={t.conditions} className="space-y-2">
        <span className="block realm-field-label">{t.conditions}</span>
        <div className="-mx-2 flex flex-wrap gap-x-1">
          {TOGGLE_CONDITIONS.map((condition) => {
            const on = values.conditions.includes(condition);
            return (
              <button
                key={condition}
                type="button"
                className="realm-chip"
                aria-pressed={on}
                onClick={() => onChange({ ...values, conditions: on ? values.conditions.filter((item) => item !== condition) : [...values.conditions, condition] })}
              >
                {conditionNames[condition]}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
