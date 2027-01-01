/** A means of travel a DM role makes up or changes (plan 10, step 1b). Players learn of it only once they may choose it. */
import { useEffect, useRef, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import ConfirmButton from '../../base/ConfirmButton';
import NumberField from '../../base/NumberField';
import SegmentedControl from '../../base/SegmentedControl';
import TextField from '../../base/TextField';
import Toggle from '../../base/Toggle';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapRoads';
import { ContentRequestError } from '../../../lib/campaignContent/client';
import { uuidV7 } from '../../../lib/crypto/campaignContent';
import { isMeansHours, isMeansSpeed, MEANS_LIMITS, MEANS_WAYS, type TravelMeans } from '../../../lib/maps/travel/means';
import { draftOf, isSame, knownBefore, milesOf, NEW_MEANS, takenIn, type MeansDraft, type SharedMeans } from '../../../lib/maps/travel/meansDraft';
import type { StoredMeans } from '../../../lib/maps/travel/meansStore';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { unitSystemFor } from '../../../lib/ui/units';
import { MapPanel } from '../MapPage';
import { dayText } from './roadTexts';
import type { MeansOfCampaign } from './useMeans';

interface MeansFormProps {
  lang: Locale;
  own: MeansOfCampaign;
  /** What it opens with; null for new ones. Later changes of it come from `own`. */
  opened: StoredMeans | null;
  /** `id` of what was stored; null when nothing is left or nothing changed */
  onDone: (id: string | null) => void;
  onClose: () => void;
}

export default function MeansForm({ lang, own, opened, onDone, onClose }: MeansFormProps) {
  const all = getTranslations(lang).mapRoads;
  const { meansForm: t } = all.route;
  /** The version the form is about: only what another DM stored after it makes a conflict */
  const [before, setBefore] = useState(opened);
  const [newId] = useState(() => opened?.means.id ?? uuidV7());
  const [draft, setDraft] = useState<MeansDraft>(() => (opened ? draftOf(opened, lang) : NEW_MEANS));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  /** What was sent last: found again as stored, its answer only got lost */
  const sent = useRef<SharedMeans | null>(null);
  /** Deleted from here, even when the answer got lost */
  const removing = useRef(false);
  const set = (part: Partial<MeansDraft>) => setDraft((old) => ({ ...old, ...part }));
  const { name, way, slowed, hours, shared } = draft;

  const newest = own.all.find(({ means }) => means.id === newId);
  const now = useRef({ draft, before, lang, t, onDone });
  now.current = { draft, before, lang, t, onDone };
  useEffect(() => {
    const { before: old, ...form } = now.current;
    if (busy) return;
    if (!newest) {
      if (!old) return;
      showToast(formatMessage(removing.current ? form.t.removed : form.t.gone, { name: old.means.name }));
      return form.onDone(null);
    }
    if (old && newest.handle.revision <= old.handle.revision) return;
    const known = old && knownBefore(old, newest, sent.current);
    sent.current = null;
    setBefore(newest);
    if (!known || isSame(newest, known)) return;
    setDraft(takenIn(form.draft, known, newest, form.lang));
    setChanged(true);
  }, [newest, busy]);

  const speed = milesOf(draft, before, lang);
  const fits = isMeansSpeed(speed) && isMeansHours(hours);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    setChanged(false);
    try {
      await work();
    } catch (err) {
      console.error('[maps] Storing a means of travel failed:', err instanceof ContentRequestError ? err.status : err instanceof Error ? err.name : 'unknown');
      // What another DM stored is taken in as soon as this is no longer busy
      const found = err instanceof ContentRequestError && (err.status === 409 || err.status === 404) ? await own.reload() : null;
      const other = found?.find(({ means }) => means.id === newId);
      if (!found || other?.handle.revision === before?.handle.revision) setProblem(t.failed);
      setBusy(false);
    }
  };
  const store = async (payload: TravelMeans): Promise<string> => {
    const [wanted, earlier] = [{ means: payload, shared }, sent.current];
    sent.current = wanted;
    try {
      return await own.save(payload, shared, before, newId);
    } catch (err) {
      if (!(err instanceof ContentRequestError) || err.status !== 409) throw err;
      const found = (await own.reload())?.find(({ means }) => means.id === newId);
      if (found && isSame(found, wanted)) return newId;
      if (!found || !earlier || !isSame(found, earlier)) throw err;
      return own.save(payload, shared, found, newId);
    }
  };
  const save = () => {
    const wanted = name.trim();
    if (!wanted) return setProblem(t.nameMissing);
    if (!fits) return setProblem(t.numbersWrong);
    void run(async () => {
      const id = await store({ v: 1, name: wanted, way, speed, hours, ...(way === 'land' && slowed ? { slowed: true as const } : {}) });
      showToast(formatMessage(opened ? t.stored : t.added, { name: wanted }));
      onDone(id);
    });
  };
  return (
    <MapPanel title={opened ? (before ?? opened).means.name : t.title} closeLabel={all.close} onClose={onClose} id="means-form">
      <form
        className="space-y-5"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) save();
        }}
      >
        <TextField label={t.name} value={name} maxLength={MEANS_LIMITS.name} onChange={(value) => set({ name: value })} />
        <div className="space-y-1.5">
          <SegmentedControl label={t.way} value={way} onChange={(value) => set({ way: value })} options={MEANS_WAYS.map((one) => ({ value: one, label: t.ways[one] }))} />
          <p className="text-2xs text-fg-muted">{t.wayHint[way]}</p>
        </div>
        <div className="grid grid-cols-2 items-end gap-4">
          <NumberField label={unitSystemFor(lang) === 'metric' ? t.speedMetric : t.speedImperial} value={draft.speed} step={0.1} optional onChange={(value) => set({ speed: value })} />
          <NumberField label={t.hours} value={hours} step={0.5} optional onChange={(value) => set({ hours: value })} />
        </div>
        {fits && (
          <p className="text-fg-secondary" role="status">
            {formatMessage(t.perDay, { length: dayText(speed * hours, lang) })}
          </p>
        )}
        <div className="realm-surface realm-list-rule px-4">
          {way === 'land' && (
            <div className="py-3">
              <Toggle label={t.slowed} description={t.slowedHint} checked={slowed} onChange={(value) => set({ slowed: value })} />
            </div>
          )}
          <div className="py-3">
            <Toggle label={t.shared} description={shared ? t.sharedOn : t.sharedOff} checked={shared} onChange={(value) => set({ shared: value })} />
          </div>
        </div>
        <p className="text-2xs text-fg-muted">{t.note}</p>
        {changed && <Alert tone="warning">{t.conflict}</Alert>}
        {problem && <Alert tone="danger">{problem}</Alert>}
        <div className="flex flex-wrap items-center justify-end gap-3">
          {opened && before && (
            <ConfirmButton
              variant="danger"
              size="md"
              icon="trash"
              confirmLabel={t.removeSure}
              disabled={busy}
              className="mr-auto"
              onConfirm={() =>
                run(async () => {
                  removing.current = true;
                  await own.remove(before);
                  showToast(formatMessage(t.removed, { name: before.means.name }));
                  onDone(null);
                })
              }
            >
              {t.remove}
            </ConfirmButton>
          )}
          <Button variant="ghost" disabled={busy} onClick={() => onDone(opened?.means.id ?? null)}>
            {t.cancel}
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {opened ? t.save : t.create}
          </Button>
        </div>
      </form>
    </MapPanel>
  );
}
