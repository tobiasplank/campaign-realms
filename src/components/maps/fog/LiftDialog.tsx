/** Lifting the fog of a map: who sees the whole of it then (plan 20261225_plan_map_fog.md, section 9). */
import { useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import AudiencePicker, { type AudienceOptions } from '../../codex/AudiencePicker';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/codex';
import '../../../i18n/parts/mapFog';
import type { MapAudience } from '../../../lib/maps/audience';
import { isFogConflict, liftFog, type FoggedMap } from '../../../lib/maps/fog/store';
import { showToast } from '../../../lib/ui/toast';
import { DM_ONLY } from '../../../lib/wiki/audience';
import type { MapAccess } from '../OpenMapPage';
import WhoSees from '../WhoSees';

interface LiftDialogProps {
  lang: Locale;
  access: MapAccess;
  open: FoggedMap;
  options: AudienceOptions;
  onClose: () => void;
  onLifted: () => Promise<void>;
}

export default function LiftDialog({ lang, access, open, options, onClose, onLifted }: LiftDialogProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.mapFog.form;
  const [shownTo, setShownTo] = useState<MapAudience['shownTo']>('gm');
  const [audience, setAudience] = useState(DM_ONLY);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const lift = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await liftFog(access, open, shownTo === 'selected' ? { shownTo, audience } : { shownTo });
      await onLifted();
      showToast(t.liftDone, 'success');
    } catch (err) {
      console.error('[maps] Lifting the fog failed:', err instanceof Error ? err.name : 'unknown');
      setProblem(isFogConflict(err) ? t.conflict : t.failed);
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      size="lg"
      title={t.liftTitle}
      description={open.map.payload.title}
      closeLabel={t.cancel}
      onClose={onClose}
      footer={
        <>
          <Button variant="danger" busy={busy} disabled={shownTo === 'selected' && audience === DM_ONLY} onClick={() => void lift()}>
            {t.liftTitle}
          </Button>
          <Button variant="primary" onClick={onClose}>
            {t.keep}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Alert tone="warning">{t.liftText}</Alert>
        <div className="space-y-1.5">
          <p className="text-sm font-semibold text-fg">{t.liftFor}</p>
          <WhoSees lang={lang} label={t.liftFor} value={shownTo} onChange={setShownTo} />
        </div>
        {shownTo === 'selected' && <AudiencePicker value={audience} onChange={setAudience} options={options} t={dictionary.codex.audience} />}
        {problem && <Alert tone="danger">{problem}</Alert>}
      </div>
    </Dialog>
  );
}
