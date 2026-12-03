import MeterRow from '../../base/MeterRow';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { formatBytes, type StorageLimits, type StorageUsage } from '../../../lib/storage/quota';
import type { CampaignWizardText } from './types';

export interface CampaignStorageInfo {
  usage: StorageUsage;
  limits: StorageLimits;
}

interface StepStorageProps {
  storage: CampaignStorageInfo;
  lang: string;
  t: CampaignWizardText;
}

/** Read-only overview of the campaign quota (plan section 8.6) */
export default function StepStorage({ storage, lang, t }: StepStorageProps) {
  const s = t.storage;
  const value = (used: number, limit: number) =>
    s.value.replace('{used}', formatBytes(used, lang)).replace('{limit}', formatBytes(limit, lang));

  return (
    <div className="space-y-6">
      <WizardStepHeader title={s.title} description={s.description} />
      <div className="space-y-4">
        <MeterRow
          icon="scroll-text"
          label={s.text}
          current={storage.usage.textBytes}
          total={storage.limits.textBytes}
          valueLabel={value(storage.usage.textBytes, storage.limits.textBytes)}
        />
        <MeterRow
          icon="image"
          label={s.media}
          tone="gold"
          current={storage.usage.mediaBytes}
          total={storage.limits.mediaBytes}
          valueLabel={value(storage.usage.mediaBytes, storage.limits.mediaBytes)}
        />
      </div>
      <p className="text-xs text-fg-muted">{s.note}</p>
    </div>
  );
}
