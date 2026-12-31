/** Putting fog on a map, and its title for players and look later (plan 20261225_plan_map_fog.md, sections 9 and 12). */
import { useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import OptionCard from '../../base/OptionCard';
import TextField from '../../base/TextField';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapFog';
import { changeFog, isFogConflict, isFogged, switchFogOn } from '../../../lib/maps/fog/store';
import { FOG_LOOKS, MAP_LIMITS } from '../../../lib/maps/map';
import type { OpenMap } from '../../../lib/maps/marksStore';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import type { MapAccess } from '../OpenMapPage';

interface FogDialogProps {
  lang: Locale;
  access: MapAccess;
  open: OpenMap;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export default function FogDialog({ lang, access, open, onClose, onSaved }: FogDialogProps) {
  const t = getTranslations(lang).mapFog.form;
  const { payload, handle } = open.map;
  const [title, setTitle] = useState(payload.fog?.title ?? '');
  const [look, setLook] = useState(payload.fog?.look ?? 'clouds');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const isOn = isFogged(open);

  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const next = { title: title.trim(), look };
      await (isOn ? changeFog(access, open, next) : switchFogOn(access, open, next));
      if (isOn) showToast(t.saved, 'success');
      await onSaved();
    } catch (err) {
      console.error('[maps] Saving the fog failed:', err instanceof Error ? err.name : 'unknown');
      setProblem(isFogConflict(err) ? t.conflict : t.failed);
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title={isOn ? t.changeTitle : t.onTitle}
      description={payload.title}
      closeLabel={t.cancel}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button variant="primary" busy={busy} onClick={() => void save()}>
            {isOn ? t.save : t.on}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {!isOn && <p className="text-sm text-fg">{t.onText}</p>}
        <TextField label={t.title} value={title} onChange={setTitle} maxLength={MAP_LIMITS.title} hint={formatMessage(t.titleHint, { title: payload.title })} />
        <div className="space-y-1.5">
          <p className="text-sm font-semibold text-fg">{t.look}</p>
          <div className="grid gap-2" role="radiogroup" aria-label={t.look}>
            {FOG_LOOKS.map((name) => (
              <OptionCard key={name} title={t[name]} checked={look === name} onSelect={() => setLook(name)}>
                <span className="realm-fog-look" data-look={name} />
              </OptionCard>
            ))}
          </div>
        </div>
        {!isOn && handle.visibility !== 'gm' && <Alert tone="warning">{t.seenBefore}</Alert>}
        {problem && <Alert tone="danger">{problem}</Alert>}
      </div>
    </Dialog>
  );
}
