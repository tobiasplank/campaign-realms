/** Copying a catalog entry into another campaign (plan section 7.3, phase 11c), with the campaign content it needs */
import { useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import SelectField from '../base/SelectField';
import '../../i18n/parts/base';
import '../../i18n/parts/library';
import { copyIntoCampaign } from '../../lib/catalog/copy';
import type { CatalogCampaign } from '../../lib/catalog/sync';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { failureText, useLibraries, versionLabel, type ReuseProps } from './reuse';

interface CopyDialogProps extends ReuseProps {
  locale: string;
  /** Campaigns that may get the entry and don't have it */
  targets: readonly CatalogCampaign[];
}

export default function CopyDialog({ locale, dictionary, identity, name, sources, own, campaignTitles, targets, onChanged, onClose }: CopyDialogProps) {
  const t = dictionary.catalog.reuse;
  const library = useLibraries(sources, identity);
  const [sourceId, setSourceId] = useState(own[0].contentId);
  const [targetId, setTargetId] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'danger' | 'warning'; text: string } | null>(null);
  const target = targets.some((campaign) => campaign.id === targetId) ? targetId : (targets[0]?.id ?? '');

  const copy = async () => {
    const member = own.find((candidate) => candidate.contentId === sourceId) ?? own[0];
    const campaign = campaignTitles.get(target) ?? '';
    setBusy(true);
    setMessage(null);
    let done = 0;
    let total = 0;
    try {
      const [from, to] = await Promise.all([library(member.campaignId), library(target)]);
      const keys = sources.get(target)?.keys;
      if (!keys) throw new Error('campaign keys missing');
      const result = await copyIntoCampaign({
        contentId: member.contentId,
        from: { library: from, records: sources.get(member.campaignId)?.records ?? [] },
        to: { campaignId: target, library: to, keys },
        identity,
        onStored: (stored, of) => {
          done = stored;
          total = of;
        },
      });
      const list = new Intl.ListFormat(locale, { type: 'conjunction' });
      if (!result.ok) {
        const text = result.reason === 'foreign-dependency' ? formatMessage(t.copyForeign, { names: list.format(result.names) }) : result.reason === 'already-there' ? t.copyAlready : t.copyMissing;
        setMessage({ tone: 'warning', text });
        return;
      }
      total = result.total;
      showToast(result.total === 1 ? formatMessage(t.copiedOne, { campaign }) : formatMessage(t.copied, { campaign, count: total }));
      onChanged();
      if (result.unruled.length === 0) return onClose();
      const items = list.format(result.unruled.map((item) => formatMessage(t.quoted, { name: item })));
      setMessage({ tone: 'warning', text: formatMessage(result.unruled.length === 1 ? t.fitsAll.one : t.fitsAll.several, { items, campaign }) });
    } catch (err) {
      console.error('[catalog] Copying failed:', err);
      const reason = failureText(err, campaign, dictionary);
      setMessage({ tone: 'danger', text: total > 0 ? formatMessage(t.copyStopped, { done, total, reason }) : reason });
      if (done > 0) onChanged();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      size="sm"
      title={t.copyHeading}
      description={name}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        targets.length > 0 && (
          <>
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              {dictionary.ui.cancel}
            </Button>
            <Button variant="primary" busy={busy} disabled={busy} onClick={() => void copy()}>
              {t.copyButton}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-5">
        <p className="text-xs text-fg-secondary">{t.copyIntro}</p>
        <SelectField label={t.copySource} value={sourceId} onChange={setSourceId} options={own.map((member) => ({ value: member.contentId, label: versionLabel(member, campaignTitles, dictionary) }))} />
        {targets.length > 0 && <SelectField label={t.copyTarget} value={target} onChange={setTargetId} options={targets.map((campaign) => ({ value: campaign.id, label: campaign.title }))} />}
        {message && <Alert tone={message.tone}>{message.text}</Alert>}
        {targets.length === 0 && !message && <p className="text-sm">{t.noTargets}</p>}
      </div>
    </Dialog>
  );
}
