/** Who sees a map (plan 09, building plan 7): everyone, parties and characters, or DM roles only */
import { useEffect, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import SegmentedControl from '../base/SegmentedControl';
import AudiencePicker, { type AudienceOptions } from '../codex/AudiencePicker';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/codex';
import '../../i18n/parts/maps';
import { characterNames } from '../../lib/campaign/characterCards';
import { loadParties } from '../../lib/campaign/parties';
import { ContentRequestError } from '../../lib/campaignContent/client';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { audienceOf, saveMapAudience } from '../../lib/maps/audience';
import { localize } from '../../lib/srd/content';
import { compareLabels } from '../../lib/ui/collate';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { DM_ONLY } from '../../lib/wiki/audience';
import type { WholeMapItem } from './MapsApp';
import type { MapAccess } from './OpenMapPage';

interface MapAudienceDialogProps {
  lang: Locale;
  access: MapAccess;
  records: readonly CampaignCharacterRecord[];
  item: WholeMapItem;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export default function MapAudienceDialog({ lang, access, records, item, onClose, onSaved }: MapAudienceDialogProps) {
  const dictionary = getTranslations(lang);
  const { audience: t, open, seen } = dictionary.maps;
  const { campaignId, keys, identity } = access;
  const [before] = useState(() => audienceOf(item.open));
  const [shownTo, setShownTo] = useState(before.shownTo);
  const [audience, setAudience] = useState(before.shownTo === 'selected' ? before.audience : DM_ONLY);
  const [options, setOptions] = useState<AudienceOptions | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const byName = (a: { name: string }, b: { name: string }) => compareLabels(a.name, b.name, lang);
    Promise.all([loadParties(campaignId, keys, identity, (text) => localize(text, lang, ['en'])), characterNames(campaignId, records, identity)])
      .then(([parties, names]) => {
        if (!active) return;
        setOptions({ parties: parties.map((party) => ({ id: party.id, name: localize(party.name, lang, ['en']) })).sort(byName), characters: [...names].map(([id, name]) => ({ id, name })).sort(byName) });
      })
      .catch((err: unknown) => {
        console.error('[maps] Loading parties and characters failed:', err instanceof Error ? err.name : 'unknown');
        if (active) setOptions({ parties: [], characters: [] });
      });
    return () => {
      active = false;
    };
  }, [campaignId, keys, identity, records, lang]);

  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await saveMapAudience(campaignId, item.open, shownTo === 'selected' ? { shownTo, audience } : { shownTo }, keys, identity);
      await onSaved();
      showToast(formatMessage(t.saved, { title: item.title }), 'success');
    } catch (err) {
      console.error('[maps] Choosing who sees a map failed:', err instanceof Error ? err.name : 'unknown');
      setProblem(err instanceof ContentRequestError && err.status === 409 ? open.conflict : open.changeFailed);
      setBusy(false);
    }
  };

  const same = shownTo === before.shownTo && (before.shownTo !== 'selected' || audience === before.audience);
  const narrower = before.shownTo !== 'gm' && !same && shownTo !== 'party';
  return (
    <Dialog
      open
      size="lg"
      title={t.title}
      description={item.title}
      closeLabel={t.cancel}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button variant="primary" busy={busy} disabled={same || (shownTo === 'selected' && audience === DM_ONLY)} onClick={() => void save()}>
            {t.save}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <SegmentedControl
          label={t.choice}
          value={shownTo}
          onChange={setShownTo}
          options={[
            { value: 'party', label: seen.party },
            { value: 'selected', label: seen.selected },
            { value: 'gm', label: seen.gm },
          ]}
        />
        {shownTo === 'selected' && options && <AudiencePicker value={audience} onChange={setAudience} options={options} t={dictionary.codex.audience} />}
        {shownTo !== 'gm' && <p className="text-sm text-fg-secondary">{t.whole}</p>}
        {narrower && <Alert tone="warning">{t.takeBack}</Alert>}
        {before.shownTo === 'selected' && item.open.map.handle.visibility === 'gm' && <Alert tone="info">{t.noKeys}</Alert>}
        {problem && <Alert tone="danger">{problem}</Alert>}
      </div>
    </Dialog>
  );
}
