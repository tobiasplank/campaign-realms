/** A means of travel a DM role makes up or changes (plan 10, step 1b). Players learn of it only once they may choose it. */
import { useState } from 'react';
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
import { lengthFrom, typedLength } from '../../../lib/maps/measure';
import { isMeansHours, isMeansSpeed, MEANS_LIMITS, MEANS_WAYS, type MeansWay } from '../../../lib/maps/travel/means';
import type { StoredMeans } from '../../../lib/maps/travel/meansStore';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { unitSystemFor } from '../../../lib/ui/units';
import { MapPanel } from '../MapPage';
import { milesText } from './roadTexts';
import type { MeansOfCampaign } from './useMeans';

interface MeansFormProps {
  lang: Locale;
  own: MeansOfCampaign;
  /** Null for new ones */
  stored: StoredMeans | null;
  /** `id` of what was stored; null when nothing is left or nothing changed */
  onDone: (id: string | null) => void;
  onClose: () => void;
}

export default function MeansForm({ lang, own, stored, onDone, onClose }: MeansFormProps) {
  const all = getTranslations(lang).mapRoads;
  const { meansForm: t } = all.route;
  const before = stored?.means;
  const [name, setName] = useState(before?.name ?? '');
  const [way, setWay] = useState<MeansWay>(before?.way ?? 'land');
  const [slowed, setSlowed] = useState(before ? before.slowed === true : true);
  const [typed, setTyped] = useState<number | null>(before ? typedLength({ value: before.speed, unit: 'mi' }, lang).typed : null);
  const [hours, setHours] = useState<number | null>(before?.hours ?? 8);
  const [shared, setShared] = useState(stored?.shared ?? false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const speed = typed === null ? null : before && typedLength({ value: before.speed, unit: 'mi' }, lang).typed === typed ? before.speed : (lengthFrom(typed, true, lang)?.value ?? null);
  const fits = isMeansSpeed(speed) && isMeansHours(hours);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (err) {
      console.error('[maps] Storing a means of travel failed:', err instanceof ContentRequestError ? err.status : err instanceof Error ? err.name : 'unknown');
      const conflict = err instanceof ContentRequestError && err.status === 409;
      if (conflict) await own.reload();
      setProblem(conflict ? t.conflict : t.failed);
      setBusy(false);
    }
  };
  const save = () => {
    const wanted = name.trim();
    if (!wanted) return setProblem(t.nameMissing);
    if (!fits) return setProblem(t.numbersWrong);
    void run(async () => {
      const id = await own.save({ v: 1, name: wanted, way, speed, hours, ...(way === 'land' && slowed ? { slowed: true as const } : {}) }, shared, stored);
      showToast(formatMessage(stored ? t.stored : t.added, { name: wanted }));
      onDone(id);
    });
  };
  return (
    <MapPanel title={stored ? stored.means.name : t.title} closeLabel={all.close} onClose={onClose} id="means-form">
      <form
        className="space-y-5"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) save();
        }}
      >
        <TextField label={t.name} value={name} maxLength={MEANS_LIMITS.name} onChange={setName} />
        <div className="space-y-1.5">
          <SegmentedControl label={t.way} value={way} onChange={setWay} options={MEANS_WAYS.map((one) => ({ value: one, label: t.ways[one] }))} />
          <p className="text-2xs text-fg-muted">{t.wayHint[way]}</p>
        </div>
        <div className="grid grid-cols-2 items-end gap-4">
          <NumberField label={unitSystemFor(lang) === 'metric' ? t.speedMetric : t.speedImperial} value={typed} step={0.1} optional onChange={setTyped} />
          <NumberField label={t.hours} value={hours} step={0.5} optional onChange={setHours} />
        </div>
        {fits && (
          <p className="text-fg-secondary" role="status">
            {formatMessage(t.perDay, { length: milesText(speed * hours, lang) })}
          </p>
        )}
        <div className="realm-surface realm-list-rule px-4">
          {way === 'land' && (
            <div className="py-3">
              <Toggle label={t.slowed} description={t.slowedHint} checked={slowed} onChange={setSlowed} />
            </div>
          )}
          <div className="py-3">
            <Toggle label={t.shared} description={shared ? t.sharedOn : t.sharedOff} checked={shared} onChange={setShared} />
          </div>
        </div>
        <p className="text-2xs text-fg-muted">{t.note}</p>
        {problem && <Alert tone="danger">{problem}</Alert>}
        <div className="flex flex-wrap items-center justify-end gap-3">
          {stored && (
            <ConfirmButton
              variant="danger"
              size="md"
              icon="trash"
              confirmLabel={t.removeSure}
              disabled={busy}
              className="mr-auto"
              onConfirm={() =>
                run(async () => {
                  await own.remove(stored);
                  showToast(formatMessage(t.removed, { name: stored.means.name }));
                  onDone(null);
                })
              }
            >
              {t.remove}
            </ConfirmButton>
          )}
          <Button variant="ghost" disabled={busy} onClick={() => onDone(stored?.means.id ?? null)}>
            {t.cancel}
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {stored ? t.save : t.create}
          </Button>
        </div>
      </form>
    </MapPanel>
  );
}
