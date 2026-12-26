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
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import type { Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import '../../i18n/parts/vocabulary';
import type { TranslationDictionary } from '../../i18n/en';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { fetchCampaignRecords } from '../../lib/characters/client';
import { openGrantedSection } from '../../lib/characters/sharing';
import type { Identity } from '../../lib/crypto/identity';
import { deleteEncounter, encounterErrorText, handOverResult, loadBookings, loadEndedEncounter, readsWhole, type BookingState, type FightBookings, type PastFight } from '../../lib/encounters/client';
import { loadCharacterSheets } from '../../lib/encounters/initiative';
import { FightTooLongError } from '../../lib/encounters/handedPacking';
import { changedFields, fightResult, resultRequest, sameResult, type FightResult, type ResultField, type ResultValues } from '../../lib/encounters/result';
import { stateOf } from '../../lib/encounters/openedFights';
import { EXHAUSTION_MAX, TOGGLE_CONDITIONS } from '../../lib/play/conditions';
import { envelopeFor } from '../../lib/play/requests';
import { PLAY_LIMITS, playLimits } from '../../lib/play/state';
import { useRealtime } from '../../lib/realtime/useRealtime';
import type { ContentSource } from '../../lib/rules/srd521/content';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import CombatantAvatar from './CombatantAvatar';
import type { CharacterPicture } from './useCharacterPortraits';
import '../../styles/play.css';

const BOOKING_TABLES = ['campaign_encounter_bookings'] as const;

/** A character's values, or only its name when they can't be read here */
interface Person {
  name: string;
  values: { key: { key: Uint8Array; keyVersion: number }; result: FightResult } | null;
}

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
  onClose: () => void;
  onDeleted: () => void;
}

/** The values of everyone in the fight, as their own devices would book them */
async function loadPeople({ campaignId, keys, identity, sources, fight }: Pick<DeleteFightDialogProps, 'campaignId' | 'keys' | 'identity' | 'sources' | 'fight'>, characterIds: readonly string[]): Promise<Map<string, Person>> {
  const [ended, all] = await Promise.all([loadEndedEncounter(campaignId, fight.id, identity), fetchCampaignRecords(campaignId)]);
  const records = all.filter((record) => characterIds.includes(record.id));
  const fighters = stateOf(ended).combatants;
  const sheets = await loadCharacterSheets({ campaignId, keys, identity, sources, own: [], shared: records });
  const people = new Map<string, Person>();
  for (const record of records) {
    const fighter = fighters.find((item) => item.characterId === record.id);
    const [card, play] = await Promise.all([
      openGrantedSection(record.id, 'card', record.sections.card, record.owner.signingKeys, keys).catch(() => null),
      openGrantedSection(record.id, 'state', record.sections.state, record.owner.signingKeys, keys).catch(() => null),
    ]);
    const name = card?.ok ? card.value.name : (fighter?.name ?? '');
    const derived = sheets.get(record.id);
    // Values from a part of the fight would be wrong ones
    if (!fighter || !derived || !play?.ok || !readsWhole(ended)) {
      people.set(record.id, { name, values: null });
      continue;
    }
    const limits = playLimits(derived.sheet, derived.content);
    people.set(record.id, { name, values: { key: play.handle, result: fightResult(play.value, limits, fight.id, ended.events, ended.authority, record.id) } });
  }
  return people;
}

export default function DeleteFightDialog(props: DeleteFightDialogProps) {
  const { dictionary, lang, campaignId, portraits, fight, title, handover, onClose, onDeleted } = props;
  const t = dictionary.encounters.manage;
  const [bookings, setBookings] = useState<FightBookings | null>(null);
  const [people, setPeople] = useState<ReadonlyMap<string, Person> | null>(null);
  const [failed, setFailed] = useState(false);
  const [changed, setChanged] = useState<ReadonlyMap<string, ResultValues>>(new Map());
  /** Sheets that changed between reading and handing over: shown anew and asked again */
  const [renewed, setRenewed] = useState<ReadonlySet<string>>(new Set());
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
    loadPeople(props, wanted.split(' '))
      .then((result) => active && setPeople(result))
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
    const fresh = await loadPeople(props, listed).catch((err: unknown) => {
      console.error('[encounters] Reading the values again failed:', err);
      return null;
    });
    if (!fresh) {
      showToast(t.readFailed, 'danger');
      setBusy(false);
      return;
    }
    const other = ids.filter((id) => {
      const [before, now] = [people?.get(id)?.values, fresh.get(id)?.values];
      return !before || !now || !sameResult(before.result, now.result);
    });
    setPeople(fresh);
    setRenewed(new Set(other));
    if (other.length > 0) setChanged((before) => new Map([...before].filter(([id]) => !other.includes(id))));
    for (const id of ids) {
      const values = fresh.get(id)?.values;
      if (!values || other.includes(id)) continue;
      try {
        const body = resultRequest(values.result, fight.id, bookings.lastSeq, changed.get(id) ?? values.result.after, Date.now());
        await handOverResult(campaignId, fight.id, id, await envelopeFor(values.key.key, id, values.key.keyVersion, body));
      } catch (err) {
        if (err instanceof FightTooLongError) {
          setTooLong((before) => new Set(before).add(id));
          continue;
        }
        console.error('[encounters] Handing over the values failed:', err);
        showToast(encounterErrorText(err, formatMessage(t.takeFailed, { name: nameOf(id) })), 'danger');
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
      showToast(encounterErrorText(err, t.deleteFailed), 'danger');
    } finally {
      setBusy(false);
    }
  };

  if (asking) {
    const untracked = !bookings?.tracked;
    return (
      <Dialog
        open
        key="second"
        icon="warning"
        title={untracked ? t.forceUntrackedTitle : formatMessage(t.forceTitle, { names: names(missing) })}
        onClose={() => setAsking(false)}
        closeLabel={dictionary.ui.close}
        footer={
          <>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setAsking(false)}>
              {t.back}
            </Button>
            <Button variant="danger" size="sm" icon="trash" busy={busy} onClick={() => void remove(true)}>
              {t.forceConfirm}
            </Button>
          </>
        }
      >
        <p className="text-sm text-fg-secondary">{untracked ? t.forceUntrackedText : missing.length === 1 ? t.forceText.one : t.forceText.many}</p>
      </Dialog>
    );
  }

  const readable = missing.filter((id) => people?.get(id)?.values);
  return (
    <Dialog
      open
      key="first"
      icon={handover ? 'heart' : 'trash'}
      title={handover ? formatMessage(t.handover.title, { title }) : formatMessage(t.deleteTitle, { title })}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          {!handover && ready && (missing.length > 0 || !bookings.tracked) && (
            <Button variant="ghost" size="sm" className="mr-auto" disabled={busy} onClick={() => setAsking(true)}>
              {t.force}
            </Button>
          )}
          <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>
            {handover ? dictionary.ui.close : dictionary.ui.cancel}
          </Button>
          {readable.length > 1 && (
            <Button variant="secondary" size="sm" icon="check" busy={busy} onClick={() => void take(readable)}>
              {t.takeAll}
            </Button>
          )}
          {!handover && bookings?.tracked !== false && (
            <Button variant="danger" size="sm" icon="trash" busy={busy && missing.length === 0} disabled={!ready || missing.length > 0} onClick={() => void remove(false)}>
              {t.delete}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {failed ? (
          <Alert tone="danger">{t.checkFailed}</Alert>
        ) : !ready ? (
          <p className="flex items-center gap-2 text-sm text-fg-secondary" role="status">
            <Icon name="loader" className="animate-spin text-accent" />
            {t.checking}
          </p>
        ) : !bookings.tracked ? (
          <p className="text-sm text-fg">
            <strong>{t.untracked}</strong> {t.untrackedHint}
          </p>
        ) : (
          listed.length > 0 && (
            <>
              <p className="text-sm text-fg" aria-live="polite">
                <strong>{missing.length === 0 ? t.allDone : formatMessage(missing.length === 1 ? t.missing.one : t.missing.many, { names: names(missing) })}</strong> {missing.length === 0 ? (handover ? '' : t.allDoneHint) : handover ? t.handover.hint : t.missingHint}
              </p>
              <ul className="space-y-3">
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
                    onChange={(values) => setChanged((before) => new Map(before).set(id, values))}
                    onTake={() => void take([id])}
                  />
                ))}
              </ul>
            </>
          )
        )}
        {!handover && <p className="text-sm text-fg-secondary">{t.keeps}</p>}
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
  onTake: () => void;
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
  return (
    <li className={`space-y-3 rounded-lg border bg-surface-sunken p-3 ${open ? 'border-warning-line' : 'border-success-line'}`}>
      <div className="flex items-center gap-3">
        <CombatantAvatar combatant={{ kind: 'pc', side: 'players', image: null, characterId: id, health: 'unhurt' }} portraits={portraits} size="md" />
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-semibold text-fg">{name}</p>
          <p className={`text-xs ${open ? 'text-warning' : 'text-success'}`}>
            {open ? t.missingRow : status === 'waiting' ? formatMessage(t.waiting, { name }) : t.applied}
          </p>
        </div>
      </div>
      {open &&
        (!result || !after ? (
          <p className="text-xs text-fg-secondary">{formatMessage(t.unreadable, { name })}</p>
        ) : (
          <>
            {renewed && <Alert tone="warning">{formatMessage(t.renewed, { name })}</Alert>}
            {fields.length === 0 ? (
              <p className="text-xs text-fg-secondary">{formatMessage(t.sameValues, { name })}</p>
            ) : (
              <dl className="space-y-1 text-xs">
                {fields.map((field) => (
                  <div key={field} className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <dt className="text-fg-secondary">{labels[field]}</dt>
                    <dd className="flex items-center gap-2 text-fg-secondary">
                      <span className="sr-only">{t.now}</span>
                      {show(field, result.now)}
                      <Icon name="arrow-right" className="text-fg-faint" />
                      <span className="sr-only">{t.after}</span>
                      <strong className="text-fg">{show(field, after)}</strong>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {tooLong && <Alert tone="warning">{formatMessage(t.tooLong, { name })}</Alert>}
            {editing && !tooLong && <ValuesForm dictionary={dictionary} values={after} hpMax={result.hpMax} onChange={onChange} />}
            {!tooLong && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" icon="check" busy={busy} onClick={onTake}>
                  {t.take}
                </Button>
                <Button size="sm" variant="ghost" icon="pencil" aria-expanded={editing} disabled={busy} onClick={onEdit}>
                  {t.change}
                </Button>
              </div>
            )}
          </>
        ))}
    </li>
  );
}

function ValuesForm({ dictionary, values, hpMax, onChange }: { dictionary: TranslationDictionary; values: ResultValues; hpMax: number; onChange: (values: ResultValues) => void }) {
  const t = dictionary.encounters.manage;
  const conditionNames = dictionary.vocabulary.conditions;
  const number = (field: 'hp' | 'temp' | 'successes' | 'failures' | 'exhaustion', label: string, max: number) => (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-xs font-semibold text-fg">{label}</span>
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
    <div className="space-y-3 border-t border-line-subtle pt-3">
      {number('hp', t.hp, hpMax)}
      {number('temp', t.temp, PLAY_LIMITS.hitPoints)}
      {values.hp === 0 && number('successes', t.successes, 3)}
      {values.hp === 0 && number('failures', t.failures, 3)}
      {number('exhaustion', t.exhaustion, EXHAUSTION_MAX)}
      <div role="group" aria-label={t.conditions} className="space-y-2">
        <span className="block text-xs font-semibold text-fg">{t.conditions}</span>
        <div className="flex flex-wrap gap-1.5">
          {TOGGLE_CONDITIONS.map((condition) => {
            const on = values.conditions.includes(condition);
            return (
              <button
                key={condition}
                type="button"
                className="realm-filter-chip"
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
